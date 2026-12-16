//! Devnet experiment. Native SOL is prefunded separately. Each lock is
//! encrypted to the season reader, who is trusted for timing and availability.
//! Public balances, bidder identities and lot numbers remain observable.
use anchor_lang::prelude::*;
use anchor_lang::system_program::{self, Transfer};
use solana_curve25519::{
    ristretto::{
        add_ristretto, multiply_ristretto, subtract_ristretto, validate_ristretto,
        PodRistrettoPoint as Point,
    },
    scalar::PodScalar,
};

declare_id!("CfXbf8MSHd2NwUsfgEfvX3nvDdCVQZimF2yBP6kdfmZj");
// The proof and second-price calculation use whole ticks. Only custody
// converts ticks and referral quarters to lamports, using the season rate.
const LOTS: usize = 30;
const DAY: i64 = 86400;

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy)]
pub struct Rules {
    pub tick: u64,
    pub selection_seconds: i64,
    pub trading_seconds: i64,
    pub snapshot_seconds: i64,
    // Zero means the SPL/Jupiter route. A nonzero hash commits to the
    // ordered paper market catalog, with SOL, USDC and SKR first.
    pub catalog_hash: [u8; 32],
    pub catalog_size: u8,
}

impl Rules {
    pub fn paper(&self) -> bool {
        self.catalog_size != 0
    }

    fn validate(&self) -> Result<()> {
        require!(
            matches!(self.tick, 1_000_000 | 100_000_000),
            Problem::Amount
        );
        require!(
            (60..=30 * DAY).contains(&self.selection_seconds)
                && (60..=365 * DAY).contains(&self.trading_seconds)
                && (60..=DAY).contains(&self.snapshot_seconds),
            Problem::Window
        );
        require!(
            (self.catalog_size == 0 && self.catalog_hash == [0; 32])
                || (self.catalog_size >= 3 && self.catalog_hash != [0; 32]),
            Problem::Lot
        );
        Ok(())
    }
}
const VAULT_PROGRAM: Pubkey = pubkey!("8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS");
pub const NATIVE_MINT: Pubkey = pubkey!("So11111111111111111111111111111111111111112");
const VERIFIER: Pubkey = pubkey!("ZkE1Gama1Proof11111111111111111111111111111");
type Bytes = [u8; 32];
// Solana ZK SDK Pedersen blinding generator.
const H: Bytes =
    hex_literal::hex!("8c9240b456a9e6dc65c377a1048d745f94a08cdb7f44cbcd7b46f34048871134");
const G: Bytes =
    hex_literal::hex!("e2f2ae0a6abc4e71a884a961c500515f58e30b6aa582dd8db6a65945e08d2d76");

fn plus(a: Bytes, b: Bytes) -> Result<Bytes> {
    Ok(add_ristretto(&Point(a), &Point(b)).ok_or(Problem::Proof)?.0)
}
fn minus(a: Bytes, b: Bytes) -> Result<Bytes> {
    Ok(subtract_ristretto(&Point(a), &Point(b))
        .ok_or(Problem::Proof)?
        .0)
}
fn encode(n: u64) -> Result<Bytes> {
    let mut s = [0; 32];
    s[..8].copy_from_slice(&n.to_le_bytes());
    Ok(multiply_ristretto(&PodScalar(s), &Point(G))
        .ok_or(Problem::Proof)?
        .0)
}
// ProofContextState is initialized by the native verifier. Reject other proof
// types, authorities, layouts, and any nonzero padding in range statements.
fn statement<const N: usize>(
    account: &AccountInfo,
    authority: Pubkey,
    kind: u8,
) -> Result<[u8; N]> {
    require_keys_eq!(*account.owner, VERIFIER, Problem::Proof);
    let data = account.try_borrow_data()?;
    require!(
        data.len() == 33 + N && data[..32] == authority.to_bytes() && data[32] == kind,
        Problem::Proof
    );
    let mut out = [0; N];
    out.copy_from_slice(&data[33..]);
    Ok(out)
}
#[derive(AnchorSerialize, AnchorDeserialize, Copy, Clone, InitSpace, Default)]
pub struct Cipher {
    pub commitment: [u8; 32],
    pub handle: [u8; 32],
}
impl Cipher {
    fn add(&mut self, other: Cipher) -> Result<()> {
        self.commitment = plus(self.commitment, other.commitment)?;
        self.handle = plus(self.handle, other.handle)?;
        Ok(())
    }
    fn check_open(&self, season: &Season, proof: &AccountInfo, ticks: u64) -> Result<()> {
        let z = statement::<96>(proof, season.host, 1)?;
        require!(
            ticks > 0
                && ticks <= season.funded
                && z[..32] == season.reader
                && z[32..64] == minus(self.commitment, encode(ticks)?)?
                && z[64..] == self.handle,
            Problem::Proof
        );
        Ok(())
    }
}
#[program]
pub mod komodo_auction {
    use super::*;
    pub fn create(
        ctx: Context<Create>,
        id: [u8; 16],
        close: i64,
        reveal_end: i64,
        reader: Bytes,
        rules: Rules,
    ) -> Result<()> {
        rules.validate()?;
        let start = close
            .checked_add(rules.selection_seconds)
            .ok_or(Problem::Window)?;
        let end = start
            .checked_add(rules.trading_seconds)
            .ok_or(Problem::Window)?;
        let now = Clock::get()?.unix_timestamp;
        require!(
            now < close
                && close < reveal_end
                && reveal_end < start
                && reveal_end.saturating_sub(close) <= DAY,
            Problem::Window
        );
        require!(
            reader != [0; 32] && validate_ristretto(&Point(reader)),
            Problem::Proof
        );
        let s = &mut ctx.accounts.season;
        s.id = id;
        s.rules = rules;
        s.start = start;
        s.end = end;
        s.host = ctx.accounts.host.key();
        s.close = close;
        s.reveal_end = reveal_end;
        s.reader = reader;
        s.developer = ctx.accounts.developer.key();
        s.last_snapshot = now;
        Ok(())
    }
    pub fn fund(ctx: Context<Fund>, ticks: u64) -> Result<()> {
        let s = &mut ctx.accounts.season;
        require!(Clock::get()?.unix_timestamp < s.close, Problem::Window);
        require!(ticks > 0 && ticks <= u32::MAX as u64, Problem::Amount);
        s.funded = s
            .funded
            .checked_add(ticks)
            .filter(|n| *n <= u32::MAX as u64)
            .ok_or(Problem::Amount)?;
        let a = &mut ctx.accounts.wallet;
        a.season = s.key();
        a.owner = ctx.accounts.owner.key();
        a.funded = ticks;
        a.free = encode(ticks)?;
        if let Some(target) = &ctx.accounts.referral {
            require!(
                target.season == s.key() && target.owner != a.owner && !target.settled,
                Problem::Referral
            );
            a.referral = target.key();
        }
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                Transfer {
                    from: ctx.accounts.owner.to_account_info(),
                    to: a.to_account_info(),
                },
            ),
            ticks.checked_mul(s.rules.tick).ok_or(Problem::Amount)?,
        )
    }
    pub fn commit(ctx: Context<Commit>, lot: u8) -> Result<()> {
        require!(usize::from(lot) < LOTS, Problem::Lot);
        let b = &mut ctx.accounts.bid;
        b.season = ctx.accounts.season.key();
        b.owner = ctx.accounts.owner.key();
        b.lot = lot;
        let s = &mut ctx.accounts.season;
        s.count = s.count.checked_add(1).ok_or(Problem::Amount)?;
        ctx.accounts.wallet.pending = ctx
            .accounts
            .wallet
            .pending
            .checked_add(1)
            .ok_or(Problem::Amount)?;
        s.lock(
            &mut ctx.accounts.wallet,
            b,
            &ctx.accounts.range,
            &ctx.accounts.validity,
            ctx.accounts.referral.as_mut(),
        )?;
        let tick = ctx.accounts.season.rules.tick;
        ctx.accounts.wallet.sub_lamports(tick)?;
        ctx.accounts.season.add_lamports(tick)?;
        Ok(())
    }
    pub fn raise(ctx: Context<Raise>, previous: u64) -> Result<()> {
        require!(previous == ctx.accounts.bid.order, Problem::Stale);
        ctx.accounts.season.lock(
            &mut ctx.accounts.wallet,
            &mut ctx.accounts.bid,
            &ctx.accounts.range,
            &ctx.accounts.validity,
            ctx.accounts.referral.as_mut(),
        )?;
        let tick = ctx.accounts.season.rules.tick;
        ctx.accounts.wallet.sub_lamports(tick)?;
        ctx.accounts.season.add_lamports(tick)?;
        Ok(())
    }
    pub fn snapshot(ctx: Context<Snapshot>, ticks: u64) -> Result<()> {
        let s = &mut ctx.accounts.season;
        let now = Clock::get()?.unix_timestamp;
        require!(
            now < s.close
                && now.saturating_sub(s.last_snapshot) >= s.rules.snapshot_seconds
                && s.contributors >= 3,
            Problem::Window
        );
        s.total.check_open(s, &ctx.accounts.proof, ticks)?;
        s.snapshot = ticks;
        s.last_snapshot = now;
        s.contributors = 0;
        s.batch = s.batch.checked_add(1).ok_or(Problem::Amount)?;
        Ok(())
    }
    pub fn reveal(ctx: Context<Open>, ticks: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let s = &mut ctx.accounts.season;
        let b = &mut ctx.accounts.bid;
        require!(now >= s.close && now < s.reveal_end, Problem::Window);
        require!(b.amount == 0, Problem::Settled);
        b.cipher.check_open(s, &ctx.accounts.proof, ticks)?;
        b.amount = ticks;
        s.opened = s.opened.checked_add(1).ok_or(Problem::Amount)?;
        let effective = ticks
            .checked_mul(4)
            .and_then(|x| x.checked_add(b.credits))
            .ok_or(Problem::Amount)?;
        let top = &mut s.lots[usize::from(b.lot)];
        if effective > top.first || (effective == top.first && b.priority < top.order) {
            top.second = top.first;
            top.first = effective;
            top.order = b.priority;
            top.winner = b.owner;
        } else {
            top.second = top.second.max(effective);
        }
        // Decide once, after every opening and before distributing any fees.
        // Keep solo, non-paper practice seasons playable.
        if s.opened == s.count && s.rules.paper() {
            let mut owners = [Pubkey::default(); 3];
            let mut count = 0;
            for lot in &s.lots {
                if lot.first > 0 && !owners.contains(&lot.winner) {
                    owners[count] = lot.winner;
                    count += 1;
                    if count == 3 {
                        break;
                    }
                }
            }
            s.canceled = count < 3;
        }
        Ok(())
    }
    // A reader withholding even one bid cancels the entire round on timeout.
    // Neither the host nor a bidder can settle selectively against a partial book.
    pub fn settle(ctx: Context<Settle>) -> Result<()> {
        let s = &mut ctx.accounts.season;
        let b = &mut ctx.accounts.bid;
        let a = &mut ctx.accounts.wallet;
        let now = Clock::get()?.unix_timestamp;
        let complete = s.opened == s.count;
        require!(
            now >= s.close && (complete || now >= s.reveal_end),
            Problem::Window
        );
        require!(!b.settled, Problem::Settled);
        b.settled = true;
        a.pending = a.pending.checked_sub(1).ok_or(Problem::Amount)?;
        s.settled_count = s.settled_count.checked_add(1).ok_or(Problem::Amount)?;
        let tick = s.rules.tick;
        let quarter = tick / 4;
        if !complete || s.canceled {
            s.canceled = true;
            // Canceled rounds return every accepted submission fee to its payer.
            let refund = b.submissions.checked_mul(tick).ok_or(Problem::Amount)?;
            s.sub_lamports(refund)?;
            a.add_lamports(refund)?;
            return Ok(());
        }
        let top = s.lots[usize::from(b.lot)];
        let won = top.winner == b.owner;
        // The fee for this bid funded two quarters of prize money and
        // either one or two quarters of developer revenue per submission.
        let dev_units = if a.referral == Pubkey::default() {
            2
        } else {
            1
        };
        let dev = b
            .submissions
            .checked_mul(dev_units * quarter)
            .ok_or(Problem::Amount)?;
        let mut prize = b
            .submissions
            .checked_mul(2 * quarter)
            .ok_or(Problem::Amount)?;
        let credit = b.credits.checked_mul(quarter).ok_or(Problem::Amount)?;
        s.sub_lamports(dev)?;
        ctx.accounts.developer.add_lamports(dev)?;
        if won {
            // Price and bankroll are stored in quarter-ticks; raw bids stay in ticks.
            b.quarter = quarter;
            b.price = top
                .second
                .saturating_add(4)
                .min(top.first.saturating_sub(40));
            b.bankroll = top.first.checked_sub(b.price).ok_or(Problem::Amount)?;
            a.sub_lamports(b.amount.checked_mul(tick).ok_or(Problem::Amount)?)?;
            s.sub_lamports(credit)?;
            // Both rates divide exactly into half-quarters and podium shares.
            let half_fee = b.price.checked_mul(quarter / 2).ok_or(Problem::Amount)?;
            ctx.accounts.host.add_lamports(half_fee)?;
            s.add_lamports(half_fee)?;
            prize = prize.checked_add(half_fee).ok_or(Problem::Amount)?;
            b.add_lamports(b.bankroll.checked_mul(quarter).ok_or(Problem::Amount)?)?;
        } else {
            prize = prize.checked_add(credit).ok_or(Problem::Amount)?;
        }
        s.prize = s.prize.checked_add(prize).ok_or(Problem::Amount)?;
        Ok(())
    }
    // The seat PDA can sign only via the pinned vault program. No caller
    // supplies a balance, a destination wallet, or a new owner.
    pub fn fund_seat(ctx: Context<FundSeat>) -> Result<()> {
        let bid = &mut ctx.accounts.bid;
        require!(
            bid.settled && bid.bankroll > 0 && !bid.vault_funded,
            Problem::Settled
        );
        let amount = bid.bankroll_lamports()?;
        bid.vault_funded = true;
        bid.sub_lamports(amount)?;
        ctx.accounts.native_vault.add_lamports(amount)?;
        Ok(())
    }
    // Until a standings oracle is integrated, the season host attests to
    // final ranks. Only distinct winning wallets can receive the fixed split.
    pub fn payout(ctx: Context<Payout>) -> Result<()> {
        let s = &mut ctx.accounts.season;
        require!(
            !s.canceled
                && Clock::get()?.unix_timestamp >= s.end
                && s.opened == s.count
                && s.settled_count == s.count,
            Problem::Window
        );
        require!(!s.paid && s.prize > 0, Problem::Settled);
        let winners = [
            ctx.accounts.first.key(),
            ctx.accounts.second.key(),
            ctx.accounts.third.key(),
        ];
        for (i, key) in winners.iter().enumerate() {
            require!(
                !winners[..i].contains(key)
                    && s.lots.iter().any(|lot| lot.first > 0 && lot.winner == *key),
                Problem::Podium
            );
        }
        // Every contribution is an exact multiple of twenty lamports.
        require!(s.prize % 20 == 0, Problem::Amount);
        let part = s.prize / 20;
        s.paid = true;
        s.podium = winners;
        s.sub_lamports(s.prize)?;
        ctx.accounts
            .first
            .add_lamports(part.checked_mul(14).ok_or(Problem::Amount)?)?;
        ctx.accounts
            .second
            .add_lamports(part.checked_mul(5).ok_or(Problem::Amount)?)?;
        ctx.accounts.third.add_lamports(part)?;
        Ok(())
    }
    pub fn withdraw(ctx: Context<Withdraw>) -> Result<()> {
        require!(
            Clock::get()?.unix_timestamp >= ctx.accounts.season.close
                && ctx.accounts.wallet.pending == 0,
            Problem::Window
        );
        Ok(())
    }
    pub fn exit(ctx: Context<ExitSeat>) -> Result<()> {
        let bid = &ctx.accounts.bid;
        require!(
            bid.settled && (bid.bankroll == 0 || bid.vault_funded),
            Problem::Window
        );
        Ok(())
    }
}
#[account]
#[derive(InitSpace)]
pub struct Season {
    pub host: Pubkey,
    pub close: i64,
    pub reveal_end: i64,
    pub reader: [u8; 32],
    pub total: Cipher,
    pub serial: u64,
    pub count: u64,
    pub opened: u64,
    pub funded: u64,
    pub last_snapshot: i64,
    pub snapshot: u64,
    pub batch: u64,
    pub contributors: u64,
    pub lots: [Ranking; LOTS],
    pub developer: Pubkey,
    pub credits: u64,
    pub settled_count: u64,
    pub prize: u64,
    pub paid: bool,
    pub podium: [Pubkey; 3],
    pub id: [u8; 16],
    pub rules: Rules,
    pub start: i64,
    pub end: i64,
    pub canceled: bool,
}
impl Season {
    fn lock(
        &mut self,
        a: &mut Wallet,
        b: &mut Bid,
        range: &AccountInfo,
        validity: &AccountInfo,
        referral: Option<&mut Account<Bid>>,
    ) -> Result<()> {
        require!(Clock::get()?.unix_timestamp < self.close, Problem::Window);
        let r = statement::<264>(range, a.owner, 6)?;
        let v = statement::<160>(validity, a.owner, 9)?;
        require!(
            v[..32] == self.reader && v[32..64] == [0; 32] && v[128..] == [0; 32],
            Problem::Proof
        );
        let delta = Cipher {
            commitment: v[64..96].try_into().map_err(|_| Problem::Proof)?,
            handle: v[96..128].try_into().map_err(|_| Problem::Proof)?,
        };
        let change = minus(minus(a.free, delta.commitment)?, G)?;
        // Shift only the blinding factor of the lower-bound proof. A copied
        // statement cannot authorize a different bidder, lot or revision.
        let mut tag = solana_sha256_hasher::hashv(&[
            b"komodo-lock-v1",
            a.season.as_ref(),
            a.owner.as_ref(),
            &[b.lot],
            &b.order.to_le_bytes(),
        ])
        .to_bytes();
        tag[31] = 0;
        let shift = multiply_ristretto(&PodScalar(tag), &Point(H))
            .ok_or(Problem::Proof)?
            .0;
        // delta - 1 and free - delta - fee must both be unsigned 32-bit integers.
        require!(
            r[..32] == plus(minus(delta.commitment, G)?, shift)?
                && r[32..64] == change
                && r[64..256] == [0; 192]
                && r[256..] == [32, 32, 0, 0, 0, 0, 0, 0],
            Problem::Proof
        );
        a.free = change;
        b.cipher.add(delta)?;
        self.total.add(delta)?;
        self.serial = self.serial.checked_add(1).ok_or(Problem::Amount)?;
        b.order = self.serial;
        b.priority = self.serial;
        b.submissions = b.submissions.checked_add(1).ok_or(Problem::Amount)?;
        if let Some(target) = referral {
            require!(
                target.key() == a.referral
                    && target.season == a.season
                    && target.owner != a.owner
                    && !target.settled,
                Problem::Referral
            );
            target.credits = target.credits.checked_add(1).ok_or(Problem::Amount)?;
            target.priority = self.serial;
            self.credits = self.credits.checked_add(1).ok_or(Problem::Amount)?;
        } else {
            require!(a.referral == Pubkey::default(), Problem::Referral);
        }
        if a.last_batch != Some(self.batch) {
            self.contributors = self.contributors.checked_add(1).ok_or(Problem::Amount)?;
            a.last_batch = Some(self.batch);
        }
        Ok(())
    }
}
#[derive(AnchorSerialize, AnchorDeserialize, Copy, Clone, InitSpace, Default)]
pub struct Ranking {
    pub winner: Pubkey,
    pub first: u64,
    pub second: u64,
    pub order: u64,
}
#[account]
#[derive(InitSpace)]
pub struct Wallet {
    pub season: Pubkey,
    pub owner: Pubkey,
    pub funded: u64,
    pub free: [u8; 32],
    pub pending: u8,
    pub last_batch: Option<u64>,
    pub referral: Pubkey,
}
#[account]
#[derive(InitSpace)]
pub struct Bid {
    pub season: Pubkey,
    pub owner: Pubkey,
    pub lot: u8,
    pub cipher: Cipher,
    pub order: u64,
    pub amount: u64,
    pub price: u64,
    pub bankroll: u64,
    pub settled: bool,
    pub submissions: u64,
    pub credits: u64,
    pub priority: u64,
    pub vault_funded: bool,
    pub quarter: u64,
}
impl Bid {
    pub fn bankroll_lamports(&self) -> Result<u64> {
        self.bankroll
            .checked_mul(self.quarter)
            .ok_or_else(|| error!(Problem::Amount))
    }
}
#[derive(Accounts)]
pub struct FundSeat<'info> {
    #[account(mut)]
    pub bid: Account<'info, Bid>,
    #[account(seeds=[b"seat", bid.key().as_ref()], bump, seeds::program=VAULT_PROGRAM)]
    pub seat: Signer<'info>,
    /// CHECK: The vault program initializes this exact wrapped SOL token account.
    #[account(mut, seeds=[b"asset", seat.key().as_ref(), NATIVE_MINT.as_ref()], bump, seeds::program=VAULT_PROGRAM,
        owner=pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"))]
    pub native_vault: UncheckedAccount<'info>,
}
#[derive(Accounts)]
#[instruction(id: [u8;16])]
pub struct Create<'info> {
    #[account(mut)]
    pub host: Signer<'info>,
    pub developer: SystemAccount<'info>,
    #[account(init,payer=host,space=8+Season::INIT_SPACE,seeds=[b"season",host.key().as_ref(),id.as_ref()],bump)]
    pub season: Box<Account<'info, Season>>,
    pub system_program: Program<'info, System>,
}
#[derive(Accounts)]
pub struct Fund<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut)]
    pub season: Box<Account<'info, Season>>,
    #[account(init,payer=owner,space=8+Wallet::INIT_SPACE,seeds=[b"wallet",season.key().as_ref(),owner.key().as_ref()],bump)]
    pub wallet: Account<'info, Wallet>,
    pub system_program: Program<'info, System>,
    pub referral: Option<Account<'info, Bid>>,
}
#[derive(Accounts)]
#[instruction(lot:u8)]
pub struct Commit<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut)]
    pub season: Box<Account<'info, Season>>,
    #[account(mut,has_one=season,has_one=owner)]
    pub wallet: Account<'info, Wallet>,
    #[account(init,payer=owner,space=8+Bid::INIT_SPACE,seeds=[b"bid",season.key().as_ref(),owner.key().as_ref(),&[lot]],bump)]
    pub bid: Account<'info, Bid>,
    /// CHECK: Native proof context, type and authority checked in statement.
    #[account(owner=VERIFIER)]
    pub range: UncheckedAccount<'info>,
    /// CHECK: Native proof context, type and authority checked in statement.
    #[account(owner=VERIFIER)]
    pub validity: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    #[account(mut)]
    pub referral: Option<Account<'info, Bid>>,
}
#[derive(Accounts)]
pub struct Raise<'info> {
    pub owner: Signer<'info>,
    #[account(mut)]
    pub season: Box<Account<'info, Season>>,
    #[account(mut,has_one=season,has_one=owner)]
    pub wallet: Account<'info, Wallet>,
    #[account(mut,has_one=season,has_one=owner)]
    pub bid: Account<'info, Bid>,
    /// CHECK: Native proof context, type and authority checked in statement.
    #[account(owner=VERIFIER)]
    pub range: UncheckedAccount<'info>,
    /// CHECK: Native proof context, type and authority checked in statement.
    #[account(owner=VERIFIER)]
    pub validity: UncheckedAccount<'info>,
    #[account(mut)]
    pub referral: Option<Account<'info, Bid>>,
}
#[derive(Accounts)]
pub struct Snapshot<'info> {
    #[account(mut)]
    pub season: Box<Account<'info, Season>>,
    /// CHECK: Proof binds the exact aggregate to the season key.
    #[account(owner=VERIFIER)]
    pub proof: UncheckedAccount<'info>,
}
#[derive(Accounts)]
pub struct Open<'info> {
    #[account(mut)]
    pub season: Box<Account<'info, Season>>,
    #[account(mut,has_one=season)]
    pub bid: Account<'info, Bid>,
    /// CHECK: Proof binds the opened amount to this exact bid.
    #[account(owner=VERIFIER)]
    pub proof: UncheckedAccount<'info>,
}
#[derive(Accounts)]
pub struct Settle<'info> {
    #[account(mut,has_one=host,has_one=developer)]
    pub season: Box<Account<'info, Season>>,
    #[account(mut,has_one=season,constraint=wallet.owner==bid.owner)]
    pub wallet: Account<'info, Wallet>,
    #[account(mut,has_one=season)]
    pub bid: Account<'info, Bid>,
    #[account(mut)]
    pub host: SystemAccount<'info>,
    #[account(mut)]
    pub developer: SystemAccount<'info>,
}
#[derive(Accounts)]
pub struct Payout<'info> {
    pub host: Signer<'info>,
    #[account(mut,has_one=host)]
    pub season: Box<Account<'info, Season>>,
    #[account(mut)]
    pub first: SystemAccount<'info>,
    #[account(mut)]
    pub second: SystemAccount<'info>,
    #[account(mut)]
    pub third: SystemAccount<'info>,
}
#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    pub season: Box<Account<'info, Season>>,
    #[account(mut,has_one=owner,has_one=season,close=owner)]
    pub wallet: Account<'info, Wallet>,
}
#[derive(Accounts)]
pub struct ExitSeat<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut,has_one=owner,close=owner)]
    pub bid: Account<'info, Bid>,
}
#[error_code]
pub enum Problem {
    Window,
    Lot,
    Amount,
    Proof,
    Settled,
    Stale,
    Referral,
    Podium,
}
