//! Auction-funded, per-egg custody. Jupiter exact-input routes and classic SPL and metadata-only Token-2022 mints.
use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::invoke_signed,
};
use anchor_spl::token::{self, Mint, SyncNative, Token, TokenAccount};
use anchor_spl::token_interface::{self as tokens, CloseAccount, TokenInterface, TransferChecked};
use komodo_auction::{program::KomodoAuction, Bid, Season, NATIVE_MINT};
use tokens::spl_token_2022::{
    extension::{BaseStateWithExtensions, ExtensionType, StateWithExtensions},
    state::Mint as ExtendedMint,
};

declare_id!("8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS");
pub const DEVNET_USDC: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const JUPITER: Pubkey = pubkey!("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
const EVENT: Pubkey = pubkey!("D8cy77BBepLMngZx6ZukaTff5hCt1HrWyKk3Hnd9oitf");
const ORCA: Pubkey = pubkey!("9W959DqEETiGZocYWCQPaJ6sBmUzgfxXfqGeTEdp3aQP");
const WHIRLPOOL: Pubkey = pubkey!("whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc");
const MEMO: Pubkey = pubkey!("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const MAX_MINTS: usize = 30;

// The only extensions admitted here describe metadata. The same policy
// is applied by discovery. Unknown TLVs and new transfer semantics fail closed.
fn check_mint(info: &AccountInfo) -> Result<()> {
    if info.owner == &token::ID {
        return Ok(());
    }
    require_keys_eq!(*info.owner, tokens::ID, VaultError::Selection);
    let data = info.try_borrow_data()?;
    let mint = StateWithExtensions::<ExtendedMint>::unpack(&data)?;
    require!(
        mint.get_extension_types()?.iter().all(|t| matches!(
            t,
            ExtensionType::MetadataPointer | ExtensionType::TokenMetadata
        )),
        VaultError::Selection
    );
    Ok(())
}

#[program]
pub mod komodo_vault {
    use super::*;

    // A sponsor may pay rent. Only the auction decides owner, amount, lot and timing.
    pub fn activate(ctx: Context<Activate>) -> Result<()> {
        let a = ctx.accounts;
        require!(!a.season.rules.paper(), VaultError::Funding);
        let amount = a.bid.bankroll_lamports()?;
        let bid = a.bid.key();
        let seat = &mut a.seat;
        seat.owner = a.bid.owner;
        seat.bid = bid;
        seat.season = a.season.key();
        seat.lot = a.bid.lot;
        seat.bump = ctx.bumps.seat;
        seat.close = a.season.close;
        seat.start = a.season.start;
        seat.end = a.season.end;
        seat.initial = amount;
        seat.positions = vec![
            Position {
                mint: NATIVE_MINT,
                units: amount,
            },
            Position {
                mint: DEVNET_USDC,
                units: 0,
            },
        ];
        deposit(
            &a.bid,
            seat.to_account_info(),
            seat.bump,
            &mut a.native_vault,
            &a.auction_program,
            &a.token_program,
        )
    }

    // Separate account type so simulated assets can never authorize a token swap.
    pub fn activate_paper(ctx: Context<ActivatePaper>) -> Result<()> {
        let a = ctx.accounts;
        require!(a.season.rules.paper(), VaultError::Funding);
        let seat = &mut a.seat;
        seat.owner = a.bid.owner;
        seat.bid = a.bid.key();
        seat.season = a.season.key();
        seat.lot = a.bid.lot;
        seat.bump = ctx.bumps.seat;
        seat.close = a.season.close;
        seat.start = a.season.start;
        seat.end = a.season.end;
        seat.initial = a.bid.bankroll_lamports()?;
        seat.catalog_hash = a.season.rules.catalog_hash;
        seat.catalog_size = a.season.rules.catalog_size;
        seat.allocation = vec![
            Allocation {
                index: 0,
                weight: 3334,
            },
            Allocation {
                index: 1,
                weight: 3333,
            },
            Allocation {
                index: 2,
                weight: 3333,
            },
        ];
        deposit(
            &a.bid,
            seat.to_account_info(),
            seat.bump,
            &mut a.native_vault,
            &a.auction_program,
            &a.token_program,
        )
    }

    pub fn allocate_paper(
        ctx: Context<PaperControl>,
        catalog_hash: [u8; 32],
        allocation: Vec<Allocation>,
    ) -> Result<()> {
        let seat = &mut ctx.accounts.seat;
        let now = Clock::get()?.unix_timestamp;
        require!(now >= seat.close && now < seat.start, VaultError::Window);
        require!(
            catalog_hash == seat.catalog_hash && (2..=MAX_MINTS).contains(&allocation.len()),
            VaultError::Selection
        );
        let mut used = [false; 256];
        let mut total = 0u32;
        for item in &allocation {
            let index = usize::from(item.index);
            require!(
                item.index < seat.catalog_size && !used[index] && item.weight >= 100,
                VaultError::Selection
            );
            used[index] = true;
            total = total
                .checked_add(u32::from(item.weight))
                .ok_or(VaultError::Selection)?;
        }
        require!(used[0] && used[1] && total == 10_000, VaultError::Selection);
        seat.allocation = allocation;
        Ok(())
    }

    // Return the actual wrapped SOL plus rent. Paper P&L never enters custody.
    pub fn release_paper(ctx: Context<ReleasePaper>) -> Result<()> {
        let a = ctx.accounts;
        let seat = &a.seat;
        require!(Clock::get()?.unix_timestamp >= seat.end, VaultError::Window);
        token::close_account(CpiContext::new_with_signer(
            a.token_program.key(),
            token::CloseAccount {
                account: a.native_vault.to_account_info(),
                destination: a.owner.to_account_info(),
                authority: seat.to_account_info(),
            },
            &[&[b"seat", seat.bid.as_ref(), &[seat.bump]]],
        ))
    }

    // All seats use the auction's clock, even if activated late or never traded.
    pub fn select_asset(ctx: Context<SelectAsset>) -> Result<()> {
        let seat = &mut ctx.accounts.seat;
        seat.check_selection()?;
        check_mint(&ctx.accounts.mint.to_account_info())?;
        let mint = ctx.accounts.mint.key();
        require!(
            !seat.locked
                && seat.positions.len() < MAX_MINTS
                && !seat.positions.iter().any(|p| p.mint == mint),
            VaultError::Selection
        );
        seat.positions.push(Position { mint, units: 0 });
        seat.weights.clear();
        Ok(())
    }

    pub fn remove_asset(ctx: Context<SelectAsset>) -> Result<()> {
        let seat = &mut ctx.accounts.seat;
        seat.check_selection()?;
        let index = seat.index(ctx.accounts.mint.key())?;
        require!(
            index >= 2 && seat.positions[index].units == 0,
            VaultError::Selection
        );
        // Return rent on empty accounts. An unsolicited deposit should
        // never let another user prevent the owner from changing the list.
        if ctx.accounts.asset.amount == 0 {
            let bump = [seat.bump];
            tokens::close_account(CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                CloseAccount {
                    account: ctx.accounts.asset.to_account_info(),
                    destination: ctx.accounts.owner.to_account_info(),
                    authority: seat.to_account_info(),
                },
                &[&[b"seat", seat.bid.as_ref(), &bump]],
            ))?;
        }
        seat.positions.remove(index);
        seat.weights.clear();
        Ok(())
    }

    pub fn set_weights(ctx: Context<Control>, weights: Vec<u16>) -> Result<()> {
        let seat = &mut ctx.accounts.seat;
        seat.check_selection()?;
        require!(
            weights.len() == seat.positions.len()
                && weights.iter().all(|w| *w >= 100)
                && weights.iter().map(|w| u32::from(*w)).sum::<u32>() == 10_000,
            VaultError::Selection
        );
        seat.weights = weights;
        Ok(())
    }

    pub fn authorize(ctx: Context<Control>, policy: Policy) -> Result<()> {
        let seat = &mut ctx.accounts.seat;
        let now = seat.check_window()?;
        seat.index(policy.input)?;
        seat.index(policy.output)?;
        require!(
            policy.input != policy.output
                && policy.executor != Pubkey::default()
                && policy.executor != seat.owner
                && policy.amount > 0
                && policy.minimum > 0
                && policy.trades > 0
                && policy.trades <= 100
                && policy
                    .amount
                    .checked_mul(u64::from(policy.trades))
                    .is_some()
                && (60..=86400).contains(&policy.interval)
                && policy.expiry > now
                && policy.expiry <= seat.end
                && matches!(policy.venue, ORCA | WHIRLPOOL)
                && policy.pool != Pubkey::default(),
            VaultError::Policy
        );
        seat.generation = seat.generation.checked_add(1).ok_or(VaultError::Policy)?;
        seat.locked = true;
        seat.next = now;
        seat.policy = Some(policy);
        Ok(())
    }

    pub fn revoke(ctx: Context<Control>) -> Result<()> {
        ctx.accounts.seat.policy = None;
        Ok(())
    }

    // Generation zero denotes a direct owner trade. A scheduled trade must
    // match every bound of the current, owner-signed authorization.
    pub fn swap<'info>(
        ctx: Context<'info, Swap<'info>>,
        amount: u64,
        minimum: u64,
        generation: u64,
        route: DirectRoute,
    ) -> Result<()> {
        let a = ctx.accounts;
        let seat = &mut a.seat;
        let now = seat.check_window()?;
        let input = a.input_vault.mint;
        let output = a.output_vault.mint;
        let i = seat.index(input)?;
        let j = seat.index(output)?;
        require!(
            i != j && amount > 0 && minimum > 0 && seat.positions[i].units >= amount,
            VaultError::Balance
        );
        if generation == 0 {
            require_keys_eq!(a.signer.key(), seat.owner, VaultError::Authority);
        } else {
            require!(
                generation == seat.generation && now >= seat.next,
                VaultError::Policy
            );
            let mut policy = seat.policy.take().ok_or(VaultError::Policy)?;
            require!(
                a.signer.key() == policy.executor
                    && a.pool.key() == policy.pool
                    && a.venue.key() == policy.venue
                    && policy.input == input
                    && policy.output == output
                    && amount == policy.amount
                    && minimum >= policy.minimum
                    && now < policy.expiry,
                VaultError::Policy
            );
            seat.next = now.checked_add(policy.interval).ok_or(VaultError::Window)?;
            policy.trades = policy.trades.checked_sub(1).ok_or(VaultError::Policy)?;
            if policy.trades > 0 {
                seat.policy = Some(policy);
            }
        }
        seat.locked = true;
        let before_in = a.input_vault.amount;
        let before_out = a.output_vault.amount;
        // Construct the entire CPI here. Neither the HTTP response nor an
        // executor supplies arbitrary instructions, signers or fee accounts.
        let token = a.token_program.to_account_info();
        let auth = seat.to_account_info();
        let src = a.input_vault.to_account_info();
        let dst = a.output_vault.to_account_info();
        let router = a.jupiter.to_account_info();
        let event = a.event.to_account_info();
        let from = a.input_mint.to_account_info();
        let to = a.output_mint.to_account_info();
        check_mint(&from)?;
        check_mint(&to)?;
        require!(
            from.owner == src.owner && to.owner == dst.owner,
            VaultError::Selection
        );
        let mut extra = ctx.remaining_accounts;
        // Keep the legacy account layout for classic-only swaps. A mixed
        // Whirlpool V2 route appends the executable Token-2022 program.
        let extended = from.owner == &tokens::ID || to.owner == &tokens::ID;
        let token22 = if extended {
            require!(route.kind == 47, VaultError::Selection);
            let (program, remaining) = extra.split_last().ok_or(VaultError::Selection)?;
            require!(
                program.executable && program.key() == tokens::ID,
                VaultError::Selection
            );
            extra = remaining;
            program
        } else {
            &router
        };
        let input_program = if from.owner == &tokens::ID {
            token22
        } else {
            &token
        };
        let output_program = if to.owner == &tokens::ID {
            token22
        } else {
            &token
        };
        let mut infos = if route.v2 {
            vec![
                auth.clone(),
                src.clone(),
                dst.clone(),
                from.clone(),
                to.clone(),
                input_program.clone(),
                output_program.clone(),
                router.clone(),
                event,
                router.clone(),
            ]
        } else {
            vec![
                token.clone(),
                auth.clone(),
                src.clone(),
                dst.clone(),
                router.clone(),
                to.clone(),
                token22.clone(),
                event,
                router.clone(),
            ]
        };
        let mut accounts: Vec<_> = infos
            .iter()
            .map(|info| {
                if info.key() == src.key() || info.key() == dst.key() {
                    AccountMeta::new(info.key(), false)
                } else {
                    AccountMeta::new_readonly(info.key(), info.key() == auth.key())
                }
            })
            .collect();
        let venue = a.venue.to_account_info();
        let pool = a.pool.to_account_info();
        let (left, right, mint_a, mint_b) = if route.a_to_b {
            (&src, &dst, &from, &to)
        } else {
            (&dst, &src, &to, &from)
        };
        // Only the pool, reserve/LP accounts, tick arrays and oracle vary.
        // All other roles are fixed to the two selected positions.
        let mut push = |acc: &AccountInfo<'info>, writable: bool| {
            accounts.push(if writable {
                AccountMeta::new(acc.key(), false)
            } else {
                AccountMeta::new_readonly(acc.key(), false)
            });
            infos.push(acc.clone());
        };
        push(&venue, false);
        match route.kind {
            3 => {
                require!(
                    venue.key() == ORCA && extra.len() == 5 && !route.a_to_b,
                    VaultError::Selection
                );
                push(&token, false);
                push(&pool, false);
                push(&extra[0], false);
                push(&auth, false);
                push(&src, true);
                push(&extra[1], true);
                push(&extra[2], true);
                push(&dst, true);
                push(&extra[3], true);
                push(&extra[4], true);
            }
            17 | 47 => {
                let modern = route.kind == 47;
                require!(
                    venue.key() == WHIRLPOOL && extra.len() == 6 + usize::from(modern),
                    VaultError::Selection
                );
                let (program_a, program_b) = if route.a_to_b {
                    (input_program, output_program)
                } else {
                    (output_program, input_program)
                };
                push(program_a, false);
                if modern {
                    require_keys_eq!(extra[6].key(), MEMO, VaultError::Selection);
                    push(program_b, false);
                    push(&extra[6], false);
                }
                push(&auth, false);
                push(&pool, true);
                if modern {
                    push(mint_a, false);
                    push(mint_b, false);
                }
                push(left, true);
                push(&extra[0], true);
                push(right, true);
                push(&extra[1], true);
                for tick in &extra[2..5] {
                    push(tick, true);
                }
                push(&extra[5], modern);
            }
            _ => return err!(VaultError::Selection),
        }
        for info in extra {
            require!(
                !info.is_signer
                    && info.key() != auth.key()
                    && info.key() != src.key()
                    && info.key() != dst.key()
                    && info.key() != a.signer.key()
                    && info.key() != crate::ID
                    && info.key() != JUPITER,
                VaultError::Selection
            );
            if (info.owner == &token::ID || info.owner == &tokens::ID)
                && info.data_len() >= TokenAccount::LEN
            {
                let data = info.try_borrow_data()?;
                let account = tokens::TokenAccount::try_deserialize(&mut &data[..])?;
                require!(account.owner != auth.key(), VaultError::Selection);
            }
        }
        invoke_signed(
            &Instruction {
                program_id: JUPITER,
                accounts,
                data: route.encode(amount, minimum),
            },
            &infos,
            &[&[b"seat", seat.bid.as_ref(), &[seat.bump]]],
        )?;
        a.input_vault.reload()?;
        a.output_vault.reload()?;
        let received = a
            .output_vault
            .amount
            .checked_sub(before_out)
            .ok_or(VaultError::Balance)?;
        // SPL Token Swap may round the source debit down to the nearest
        // executable unit. Never charge the seat for unspent input.
        let spent = before_in
            .checked_sub(a.input_vault.amount)
            .ok_or(VaultError::Balance)?;
        let dust = amount.checked_sub(spent).ok_or(VaultError::Balance)?;
        require!(
            spent > 0
                && dust <= 10
                && dust <= amount / 10000
                && received >= minimum
                && a.input_vault.owner == seat.key()
                && a.output_vault.owner == seat.key()
                && a.input_vault.delegate.is_none()
                && a.output_vault.delegate.is_none()
                && a.input_vault.close_authority.is_none()
                && a.output_vault.close_authority.is_none(),
            VaultError::Balance
        );
        seat.positions[i].units = seat.positions[i]
            .units
            .checked_sub(spent)
            .ok_or(VaultError::Balance)?;
        seat.positions[j].units = seat.positions[j]
            .units
            .checked_add(received)
            .ok_or(VaultError::Balance)?;
        Ok(())
    }

    // The frozen position record survives withdrawal for later ranking.
    // Unsolicited transfers are returned, but never credited as performance.
    pub fn release(ctx: Context<Release>) -> Result<()> {
        let a = ctx.accounts;
        let seat = &a.seat;
        require!(Clock::get()?.unix_timestamp >= seat.end, VaultError::Window);
        let index = seat.index(a.mint.key())?;
        require!(
            a.asset.amount >= seat.positions[index].units,
            VaultError::Balance
        );
        let bump = [seat.bump];
        let signer: &[&[&[u8]]] = &[&[b"seat", seat.bid.as_ref(), &bump]];
        if a.mint.key() != NATIVE_MINT && a.asset.amount > 0 {
            let to = a.destination.as_ref().ok_or(VaultError::Authority)?;
            require_keys_eq!(
                *to.to_account_info().owner,
                a.token_program.key(),
                VaultError::Selection
            );
            require_keys_eq!(to.owner, seat.owner, VaultError::Authority);
            require_keys_eq!(to.mint, a.mint.key(), VaultError::Selection);
            tokens::transfer_checked(
                CpiContext::new_with_signer(
                    a.token_program.key(),
                    TransferChecked {
                        from: a.asset.to_account_info(),
                        to: to.to_account_info(),
                        mint: a.mint.to_account_info(),
                        authority: seat.to_account_info(),
                    },
                    signer,
                ),
                a.asset.amount,
                a.mint.decimals,
            )?;
        }
        tokens::close_account(CpiContext::new_with_signer(
            a.token_program.key(),
            CloseAccount {
                account: a.asset.to_account_info(),
                destination: a.owner.to_account_info(),
                authority: seat.to_account_info(),
            },
            signer,
        ))
    }
}

fn deposit<'info>(
    bid: &Account<'info, Bid>,
    seat: AccountInfo<'info>,
    bump: u8,
    native: &mut Account<'info, TokenAccount>,
    auction: &Program<'info, KomodoAuction>,
    token_program: &Program<'info, Token>,
) -> Result<()> {
    let before = native.amount;
    let key = bid.key();
    komodo_auction::cpi::fund_seat(CpiContext::new_with_signer(
        auction.key(),
        komodo_auction::cpi::accounts::FundSeat {
            bid: bid.to_account_info(),
            seat,
            native_vault: native.to_account_info(),
        },
        &[&[b"seat", key.as_ref(), &[bump]]],
    ))?;
    token::sync_native(CpiContext::new(
        token_program.key(),
        SyncNative {
            account: native.to_account_info(),
        },
    ))?;
    native.reload()?;
    require!(
        native.amount.checked_sub(before) == Some(bid.bankroll_lamports()?),
        VaultError::Balance
    );
    Ok(())
}

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone)]
pub struct Allocation {
    pub index: u8,
    pub weight: u16,
}

#[account]
#[derive(InitSpace)]
pub struct PaperSeat {
    pub owner: Pubkey,
    pub bid: Pubkey,
    pub season: Pubkey,
    pub lot: u8,
    pub bump: u8,
    pub close: i64,
    pub start: i64,
    pub end: i64,
    pub initial: u64,
    pub catalog_hash: [u8; 32],
    pub catalog_size: u8,
    #[max_len(30)]
    pub allocation: Vec<Allocation>,
}

#[derive(Accounts)]
pub struct ActivatePaper<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub season: Box<Account<'info, Season>>,
    #[account(mut,has_one=season,constraint=bid.settled && bid.bankroll>0 && !bid.vault_funded @ VaultError::Funding)]
    pub bid: Box<Account<'info, Bid>>,
    #[account(init,payer=payer,space=8+PaperSeat::INIT_SPACE,seeds=[b"seat",bid.key().as_ref()],bump)]
    pub seat: Account<'info, PaperSeat>,
    #[account(address=NATIVE_MINT)]
    pub native_mint: Account<'info, Mint>,
    #[account(init,payer=payer,seeds=[b"asset",seat.key().as_ref(),NATIVE_MINT.as_ref()],bump,token::mint=native_mint,token::authority=seat)]
    pub native_vault: Account<'info, TokenAccount>,
    pub auction_program: Program<'info, KomodoAuction>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct PaperControl<'info> {
    pub owner: Signer<'info>,
    #[account(mut,has_one=owner,seeds=[b"seat",seat.bid.as_ref()],bump=seat.bump)]
    pub seat: Account<'info, PaperSeat>,
}

#[derive(Accounts)]
pub struct ReleasePaper<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut,has_one=owner,seeds=[b"seat",seat.bid.as_ref()],bump=seat.bump,close=owner)]
    pub seat: Account<'info, PaperSeat>,
    #[account(mut,seeds=[b"asset",seat.key().as_ref(),NATIVE_MINT.as_ref()],bump,token::authority=seat,constraint=native_vault.mint==NATIVE_MINT)]
    pub native_vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

// Jupiter v6 IDL. One 100% exact-in step. Quote the approved minimum
// with zero further slippage, no platform fee and no surplus sharing.
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct DirectRoute {
    pub v2: bool,
    pub kind: u8,
    pub a_to_b: bool,
}
impl DirectRoute {
    fn encode(&self, amount: u64, minimum: u64) -> Vec<u8> {
        let mut data = if self.v2 {
            vec![187, 100, 250, 204, 49, 196, 175, 20]
        } else {
            vec![229, 23, 203, 151, 122, 227, 173, 42]
        };
        if self.v2 {
            data.extend(amount.to_le_bytes());
            data.extend(minimum.to_le_bytes());
            data.extend([0; 6]);
        }
        data.extend(1u32.to_le_bytes());
        data.push(self.kind);
        if self.kind != 3 {
            data.push(self.a_to_b.into());
        }
        if self.kind == 47 {
            data.push(0);
        } // No extra transfer-hook accounts.
        if self.v2 {
            data.extend(10000u16.to_le_bytes());
        } else {
            data.push(100);
        }
        data.extend([0, 1]);
        if !self.v2 {
            data.extend(amount.to_le_bytes());
            data.extend(minimum.to_le_bytes());
            data.extend([0; 3]);
        }
        data
    }
}

#[account]
#[derive(InitSpace)]
pub struct Seat {
    pub owner: Pubkey,
    pub bid: Pubkey,
    pub season: Pubkey,
    pub lot: u8,
    pub bump: u8,
    pub start: i64,
    pub end: i64,
    pub initial: u64,
    pub locked: bool,
    #[max_len(30)]
    pub positions: Vec<Position>,
    pub generation: u64,
    pub next: i64,
    pub policy: Option<Policy>,
    #[max_len(30)]
    pub weights: Vec<u16>,
    pub close: i64,
}
impl Seat {
    fn check_selection(&self) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(
            now >= self.close && now < self.start && !self.locked,
            VaultError::Window
        );
        Ok(())
    }
    fn check_window(&self) -> Result<i64> {
        let now = Clock::get()?.unix_timestamp;
        require!(now >= self.start && now < self.end, VaultError::Window);
        Ok(now)
    }
    fn index(&self, mint: Pubkey) -> Result<usize> {
        self.positions
            .iter()
            .position(|p| p.mint == mint)
            .ok_or_else(|| error!(VaultError::Selection))
    }
}
#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]
pub struct Position {
    pub mint: Pubkey,
    pub units: u64,
}
#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]
pub struct Policy {
    pub executor: Pubkey,
    pub venue: Pubkey,
    pub pool: Pubkey,
    pub input: Pubkey,
    pub output: Pubkey,
    pub amount: u64,
    pub minimum: u64,
    pub trades: u16,
    pub interval: i64,
    pub expiry: i64,
}

#[derive(Accounts)]
pub struct Activate<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub season: Box<Account<'info, Season>>,
    #[account(mut,has_one=season, constraint=bid.settled && bid.bankroll>0 && !bid.vault_funded @ VaultError::Funding)]
    pub bid: Box<Account<'info, Bid>>,
    #[account(init,payer=payer,space=8+Seat::INIT_SPACE,seeds=[b"seat",bid.key().as_ref()],bump)]
    pub seat: Box<Account<'info, Seat>>,
    #[account(address=NATIVE_MINT)]
    pub native_mint: Account<'info, Mint>,
    #[account(address=DEVNET_USDC)]
    pub usdc_mint: Account<'info, Mint>,
    #[account(init,payer=payer,seeds=[b"asset",seat.key().as_ref(),NATIVE_MINT.as_ref()],bump,token::mint=native_mint,token::authority=seat)]
    pub native_vault: Account<'info, TokenAccount>,
    #[account(init,payer=payer,seeds=[b"asset",seat.key().as_ref(),DEVNET_USDC.as_ref()],bump,token::mint=usdc_mint,token::authority=seat)]
    pub usdc_vault: Box<Account<'info, TokenAccount>>,
    pub auction_program: Program<'info, KomodoAuction>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct Control<'info> {
    pub owner: Signer<'info>,
    #[account(mut,has_one=owner,seeds=[b"seat",seat.bid.as_ref()],bump=seat.bump)]
    pub seat: Box<Account<'info, Seat>>,
}
#[derive(Accounts)]
pub struct SelectAsset<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut,has_one=owner,seeds=[b"seat",seat.bid.as_ref()],bump=seat.bump)]
    pub seat: Box<Account<'info, Seat>>,
    #[account(mint::token_program=token_program)]
    pub mint: InterfaceAccount<'info, tokens::Mint>,
    #[account(init_if_needed,payer=owner,seeds=[b"asset",seat.key().as_ref(),mint.key().as_ref()],bump,token::mint=mint,token::authority=seat,token::token_program=token_program)]
    pub asset: InterfaceAccount<'info, tokens::TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct Swap<'info> {
    pub signer: Signer<'info>,
    #[account(mut,seeds=[b"seat",seat.bid.as_ref()],bump=seat.bump)]
    pub seat: Box<Account<'info, Seat>>,
    pub input_mint: InterfaceAccount<'info, tokens::Mint>,
    pub output_mint: InterfaceAccount<'info, tokens::Mint>,
    #[account(mut,seeds=[b"asset",seat.key().as_ref(),input_mint.key().as_ref()],bump,token::mint=input_mint,token::authority=seat)]
    pub input_vault: InterfaceAccount<'info, tokens::TokenAccount>,
    #[account(mut,seeds=[b"asset",seat.key().as_ref(),output_mint.key().as_ref()],bump,token::mint=output_mint,token::authority=seat)]
    pub output_vault: InterfaceAccount<'info, tokens::TokenAccount>,
    /// CHECK: fixed Jupiter v6 program.
    #[account(executable,address=JUPITER)]
    pub jupiter: UncheckedAccount<'info>,
    /// CHECK: fixed Jupiter event authority.
    #[account(address=EVENT)]
    pub event: UncheckedAccount<'info>,
    /// CHECK: allowed venue checked against the selected route variant.
    #[account(executable)]
    pub venue: UncheckedAccount<'info>,
    /// CHECK: owned by the venue and validated during the venue CPI.
    #[account(owner=venue.key())]
    pub pool: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}
#[derive(Accounts)]
pub struct Release<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(has_one=owner,seeds=[b"seat",seat.bid.as_ref()],bump=seat.bump)]
    pub seat: Box<Account<'info, Seat>>,
    #[account(mint::token_program=token_program)]
    pub mint: InterfaceAccount<'info, tokens::Mint>,
    #[account(mut,seeds=[b"asset",seat.key().as_ref(),mint.key().as_ref()],bump,token::mint=mint,token::authority=seat,token::token_program=token_program)]
    pub asset: InterfaceAccount<'info, tokens::TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
    #[account(mut)]
    pub destination: Option<InterfaceAccount<'info, tokens::TokenAccount>>,
}
#[error_code]
pub enum VaultError {
    #[msg("No unclaimed winning bid")]
    Funding,
    #[msg("Outside the competition window")]
    Window,
    #[msg("Invalid token selection or swap route")]
    Selection,
    #[msg("Invalid seat balance or swap output")]
    Balance,
    #[msg("Invalid or expired strategy")]
    Policy,
    #[msg("Only the winning wallet can do this")]
    Authority,
}
