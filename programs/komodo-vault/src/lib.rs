//! Auction-funded, per-egg custody. Devnet CPMM and classic SPL tokens only.
use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::invoke_signed,
};
use anchor_spl::token::{
    self, CloseAccount, Mint, SyncNative, Token, TokenAccount, TransferChecked,
};
use komodo_auction::{program::KomodoAuction, Bid, Season, NATIVE_MINT, SEASON_SECONDS};

declare_id!("8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS");
pub const DEVNET_USDC: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const LEGACY_CPMM: Pubkey = pubkey!("CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW");
const CURRENT_CPMM: Pubkey = pubkey!("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb");
const MAX_MINTS: usize = 100;

#[program]
pub mod komodo_vault {
    use super::*;

    // A sponsor may pay rent. Only the auction decides owner, amount, lot and timing.
    pub fn activate(ctx: Context<Activate>) -> Result<()> {
        let a = ctx.accounts;
        let amount = a.bid.bankroll_lamports()?;
        let bid = a.bid.key();
        let seat = &mut a.seat;
        seat.owner = a.bid.owner;
        seat.bid = bid;
        seat.season = a.season.key();
        seat.lot = a.bid.lot;
        seat.bump = ctx.bumps.seat;
        seat.start = a.season.close;
        seat.end = seat
            .start
            .checked_add(SEASON_SECONDS)
            .ok_or(VaultError::Window)?;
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
        let before = a.native_vault.amount;
        komodo_auction::cpi::fund_seat(CpiContext::new_with_signer(
            a.auction_program.key(),
            komodo_auction::cpi::accounts::FundSeat {
                bid: a.bid.to_account_info(),
                seat: seat.to_account_info(),
                native_vault: a.native_vault.to_account_info(),
            },
            &[&[b"seat", bid.as_ref(), &[seat.bump]]],
        ))?;
        token::sync_native(CpiContext::new(
            a.token_program.key(),
            SyncNative {
                account: a.native_vault.to_account_info(),
            },
        ))?;
        a.native_vault.reload()?;
        require!(
            a.native_vault.amount.checked_sub(before) == Some(amount),
            VaultError::Balance
        );
        Ok(())
    }

    // A selection becomes immutable at the first trade or automation grant.
    pub fn select_asset(ctx: Context<SelectAsset>) -> Result<()> {
        let seat = &mut ctx.accounts.seat;
        seat.check_window()?;
        let mint = ctx.accounts.mint.key();
        require!(
            !seat.locked
                && seat.positions.len() < MAX_MINTS
                && !seat.positions.iter().any(|p| p.mint == mint),
            VaultError::Selection
        );
        seat.positions.push(Position { mint, units: 0 });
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
                && allowed(policy.program)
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
    pub fn swap(ctx: Context<Swap>, amount: u64, minimum: u64, generation: u64) -> Result<()> {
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
                    && a.raydium_program.key() == policy.program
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
        let mut data = vec![143, 190, 90, 218, 196, 30, 51, 222]; // Raydium swap_base_input
        data.extend_from_slice(&amount.to_le_bytes());
        data.extend_from_slice(&minimum.to_le_bytes());
        let infos = [
            seat.to_account_info(),
            a.raydium_authority.to_account_info(),
            a.amm_config.to_account_info(),
            a.pool.to_account_info(),
            a.input_vault.to_account_info(),
            a.output_vault.to_account_info(),
            a.pool_input_vault.to_account_info(),
            a.pool_output_vault.to_account_info(),
            a.token_program.to_account_info(),
            a.token_program.to_account_info(),
            a.input_mint.to_account_info(),
            a.output_mint.to_account_info(),
            a.observation.to_account_info(),
        ];
        let accounts = infos
            .iter()
            .enumerate()
            .map(|(k, info)| match k {
                3..=7 | 12 => AccountMeta::new(info.key(), false),
                _ => AccountMeta::new_readonly(info.key(), k == 0),
            })
            .collect();
        invoke_signed(
            &Instruction {
                program_id: a.raydium_program.key(),
                accounts,
                data,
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
        require!(
            before_in.checked_sub(a.input_vault.amount) == Some(amount) && received >= minimum,
            VaultError::Balance
        );
        seat.positions[i].units = seat.positions[i]
            .units
            .checked_sub(amount)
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
            require_keys_eq!(to.owner, seat.owner, VaultError::Authority);
            require_keys_eq!(to.mint, a.mint.key(), VaultError::Selection);
            token::transfer_checked(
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
        token::close_account(CpiContext::new_with_signer(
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

fn allowed(key: Pubkey) -> bool {
    key == LEGACY_CPMM || key == CURRENT_CPMM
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
    #[max_len(100)]
    pub positions: Vec<Position>,
    pub generation: u64,
    pub next: i64,
    pub policy: Option<Policy>,
}
impl Seat {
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
    pub program: Pubkey,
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
    pub bid: Account<'info, Bid>,
    #[account(init,payer=payer,space=8+Seat::INIT_SPACE,seeds=[b"seat",bid.key().as_ref()],bump)]
    pub seat: Box<Account<'info, Seat>>,
    #[account(address=NATIVE_MINT)]
    pub native_mint: Account<'info, Mint>,
    #[account(address=DEVNET_USDC)]
    pub usdc_mint: Account<'info, Mint>,
    #[account(init,payer=payer,seeds=[b"asset",seat.key().as_ref(),NATIVE_MINT.as_ref()],bump,token::mint=native_mint,token::authority=seat)]
    pub native_vault: Account<'info, TokenAccount>,
    #[account(init,payer=payer,seeds=[b"asset",seat.key().as_ref(),DEVNET_USDC.as_ref()],bump,token::mint=usdc_mint,token::authority=seat)]
    pub usdc_vault: Account<'info, TokenAccount>,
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
    pub mint: Account<'info, Mint>,
    #[account(init,payer=owner,seeds=[b"asset",seat.key().as_ref(),mint.key().as_ref()],bump,token::mint=mint,token::authority=seat)]
    pub asset: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct Swap<'info> {
    pub signer: Signer<'info>,
    #[account(mut,seeds=[b"seat",seat.bid.as_ref()],bump=seat.bump)]
    pub seat: Box<Account<'info, Seat>>,
    pub input_mint: Account<'info, Mint>,
    pub output_mint: Account<'info, Mint>,
    #[account(mut,seeds=[b"asset",seat.key().as_ref(),input_mint.key().as_ref()],bump,token::mint=input_mint,token::authority=seat)]
    pub input_vault: Account<'info, TokenAccount>,
    #[account(mut,seeds=[b"asset",seat.key().as_ref(),output_mint.key().as_ref()],bump,token::mint=output_mint,token::authority=seat)]
    pub output_vault: Account<'info, TokenAccount>,
    /// CHECK: devnet allowlist only.
    #[account(executable,constraint=allowed(raydium_program.key()) @ VaultError::Selection)]
    pub raydium_program: UncheckedAccount<'info>,
    /// CHECK: checked by the allowlisted Raydium program.
    pub raydium_authority: UncheckedAccount<'info>,
    /// CHECK: checked by the allowlisted Raydium program.
    pub amm_config: UncheckedAccount<'info>,
    /// CHECK: checked by the allowlisted Raydium program.
    #[account(mut,owner=raydium_program.key())]
    pub pool: UncheckedAccount<'info>,
    #[account(mut,token::mint=input_mint)]
    pub pool_input_vault: Account<'info, TokenAccount>,
    #[account(mut,token::mint=output_mint)]
    pub pool_output_vault: Account<'info, TokenAccount>,
    /// CHECK: checked by the allowlisted Raydium program.
    #[account(mut,owner=raydium_program.key())]
    pub observation: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}
#[derive(Accounts)]
pub struct Release<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(has_one=owner,seeds=[b"seat",seat.bid.as_ref()],bump=seat.bump)]
    pub seat: Box<Account<'info, Seat>>,
    pub mint: Account<'info, Mint>,
    #[account(mut,seeds=[b"asset",seat.key().as_ref(),mint.key().as_ref()],bump,token::mint=mint,token::authority=seat)]
    pub asset: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    #[account(mut)]
    pub destination: Option<Account<'info, TokenAccount>>,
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
