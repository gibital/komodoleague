use anchor_lang::prelude::*;
use anchor_spl::token::{self, CloseAccount, Mint, Token, TokenAccount, TransferChecked};

declare_id!("8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS");
// Circle's devnet USDC mint. This prototype cannot custody mainnet USDC.
pub const DEVNET_USDC: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
// Temporary devnet operator; replace and review the authority model before deployment.
pub const DEVNET_OPERATOR: Pubkey = pubkey!("AEdMc3oyj4KzqZBdisr1DMkqM1xqj1pzjJbsdxvyK1uf");
const DAY: i64 = 86_400;

#[program]
pub mod komodo_vault {
    use super::*;

    pub fn create_tournament(ctx: Context<CreateTournament>, tournament_id: u64, starts_at: i64, ends_at: i64, bracket_usdc: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(valid_entry(now, starts_at, ends_at, bracket_usdc), VaultError::InvalidEntry);
        let tournament = &mut ctx.accounts.tournament;
        tournament.tournament_id = tournament_id;
        tournament.starts_at = starts_at;
        tournament.ends_at = ends_at;
        tournament.bracket_usdc = bracket_usdc;
        tournament.bump = ctx.bumps.tournament;
        Ok(())
    }

    pub fn create_draft(ctx: Context<CreateDraft>, tournament_id: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let tournament = &ctx.accounts.tournament;
        require!(now < tournament.starts_at, VaultError::RegistrationClosed);
        let entry = &mut ctx.accounts.entry;
        entry.owner = ctx.accounts.owner.key();
        entry.tournament_id = tournament_id;
        entry.starts_at = tournament.starts_at;
        entry.ends_at = tournament.ends_at;
        entry.bracket_usdc = tournament.bracket_usdc;
        entry.bump = ctx.bumps.entry;
        entry.funded = false;
        entry.allocations = Vec::new();
        Ok(())
    }

    pub fn append_allocations(ctx: Context<EditDraft>, additions: Vec<AssetAllocation>) -> Result<()> {
        let entry = &mut ctx.accounts.entry;
        require!(!entry.funded && Clock::get()?.unix_timestamp < entry.starts_at, VaultError::RegistrationClosed);
        require!(!additions.is_empty() && additions.len() <= 20 && entry.allocations.len() + additions.len() <= 100, VaultError::InvalidAllocation);
        let mut combined = entry.allocations.clone();
        combined.extend(additions);
        require!(valid_partial_allocations(entry.bracket_usdc, &combined), VaultError::InvalidAllocation);
        entry.allocations = combined;
        Ok(())
    }

    pub fn cancel_draft(ctx: Context<CancelDraft>) -> Result<()> {
        require!(!ctx.accounts.entry.funded, VaultError::AlreadyFunded);
        Ok(())
    }

    pub fn deposit(ctx: Context<Deposit>) -> Result<()> {
        let entry = &mut ctx.accounts.entry;
        require!(!entry.funded && Clock::get()?.unix_timestamp < entry.starts_at, VaultError::RegistrationClosed);
        require!(valid_allocations(entry.bracket_usdc, &entry.allocations), VaultError::InvalidAllocation);
        require!(ctx.accounts.mint.decimals == 6, VaultError::InvalidMint);
        let amount = entry.bracket_usdc.checked_mul(1_000_000).ok_or(VaultError::InvalidEntry)?;
        entry.funded = true;
        token::transfer_checked(CpiContext::new(ctx.accounts.token_program.key(), TransferChecked {
            from: ctx.accounts.source.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.vault.to_account_info(),
            authority: ctx.accounts.owner.to_account_info(),
        }), amount, ctx.accounts.mint.decimals)?;
        Ok(())
    }

    pub fn withdraw(ctx: Context<Withdraw>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(ctx.accounts.entry.funded, VaultError::NotFunded);
        require!(can_withdraw(now, ctx.accounts.entry.starts_at, ctx.accounts.entry.ends_at), VaultError::Locked);
        let owner = ctx.accounts.owner.key();
        let tournament = ctx.accounts.entry.tournament_id.to_le_bytes();
        let bump = [ctx.accounts.entry.bump];
        let seeds: &[&[u8]] = &[b"entry", owner.as_ref(), &tournament, &bump];
        let signer = &[seeds];
        let amount = ctx.accounts.vault.amount;
        if amount > 0 {
            token::transfer_checked(CpiContext::new_with_signer(ctx.accounts.token_program.key(), TransferChecked {
                from: ctx.accounts.vault.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.destination.to_account_info(),
                authority: ctx.accounts.entry.to_account_info(),
            }, signer), amount, ctx.accounts.mint.decimals)?;
        }
        token::close_account(CpiContext::new_with_signer(ctx.accounts.token_program.key(), CloseAccount {
            account: ctx.accounts.vault.to_account_info(),
            destination: ctx.accounts.owner.to_account_info(),
            authority: ctx.accounts.entry.to_account_info(),
        }, signer))?;
        Ok(())
    }
}

fn valid_entry(now: i64, start: i64, end: i64, bracket: u64) -> bool {
    let duration = end.checked_sub(start);
    let lead = start.checked_sub(now);
    matches!(bracket, 50 | 100 | 250 | 500 | 1000 | 2500 | 5000 | 10000)
        && matches!(duration, Some(d) if (28 * DAY..=31 * DAY).contains(&d))
        && matches!(lead, Some(d) if d > 0 && d <= 62 * DAY)
}
fn can_withdraw(now: i64, start: i64, end: i64) -> bool { now < start || now >= end }
fn valid_partial_allocations(bracket: u64, allocations: &[AssetAllocation]) -> bool {
    if !matches!(bracket, 50 | 100 | 250 | 500 | 1000 | 2500 | 5000 | 10000) || allocations.is_empty() || allocations.len() > 100 { return false; }
    let mut total = 0_u32;
    let mut previous: Option<Pubkey> = None;
    for allocation in allocations {
        if allocation.mint == Pubkey::default() || previous.is_some_and(|mint| mint >= allocation.mint)
            || allocation.basis_points == 0 || allocation.basis_points > 10_000
            || bracket * u64::from(allocation.basis_points) < bracket.max(100) * 100 { return false; }
        previous = Some(allocation.mint);
        total += u32::from(allocation.basis_points);
    }
    total <= 10_000
}
fn valid_allocations(bracket: u64, allocations: &[AssetAllocation]) -> bool {
    valid_partial_allocations(bracket, allocations)
        && allocations.iter().any(|a| a.mint == DEVNET_USDC)
        && allocations.iter().map(|a| u32::from(a.basis_points)).sum::<u32>() == 10_000
}

#[derive(Accounts)]
#[instruction(tournament_id: u64)]
pub struct CreateTournament<'info> {
    #[account(mut, address = DEVNET_OPERATOR)] pub operator: Signer<'info>,
    #[account(init, payer = operator, space = 8 + Tournament::INIT_SPACE, seeds = [b"tournament".as_ref(), tournament_id.to_le_bytes().as_ref()], bump)]
    pub tournament: Account<'info, Tournament>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(tournament_id: u64)]
pub struct CreateDraft<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(seeds = [b"tournament".as_ref(), tournament_id.to_le_bytes().as_ref()], bump = tournament.bump, constraint = tournament.tournament_id == tournament_id)]
    pub tournament: Account<'info, Tournament>,
    #[account(init, payer = owner, space = 8 + Entry::INIT_SPACE, seeds = [b"entry", owner.key().as_ref(), &tournament_id.to_le_bytes()], bump)]
    pub entry: Account<'info, Entry>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct EditDraft<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner, seeds = [b"entry", owner.key().as_ref(), &entry.tournament_id.to_le_bytes()], bump = entry.bump)] pub entry: Account<'info, Entry>,
}

#[derive(Accounts)]
pub struct CancelDraft<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(mut, close = owner, has_one = owner, seeds = [b"entry", owner.key().as_ref(), &entry.tournament_id.to_le_bytes()], bump = entry.bump)] pub entry: Account<'info, Entry>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(address = DEVNET_USDC)] pub mint: Account<'info, Mint>,
    #[account(mut, token::mint = mint, token::authority = owner)] pub source: Account<'info, TokenAccount>,
    #[account(mut, has_one = owner, seeds = [b"entry", owner.key().as_ref(), &entry.tournament_id.to_le_bytes()], bump = entry.bump)] pub entry: Account<'info, Entry>,
    #[account(init, payer = owner, seeds = [b"vault", entry.key().as_ref()], bump, token::mint = mint, token::authority = entry)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(mut)] pub owner: Signer<'info>,
    #[account(address = DEVNET_USDC)] pub mint: Account<'info, Mint>,
    #[account(mut, close = owner, has_one = owner, seeds = [b"entry", owner.key().as_ref(), &entry.tournament_id.to_le_bytes()], bump = entry.bump)]
    pub entry: Account<'info, Entry>,
    #[account(mut, seeds = [b"vault", entry.key().as_ref()], bump, token::mint = mint, token::authority = entry)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::authority = owner)] pub destination: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[account]
#[derive(InitSpace)]
pub struct Tournament { pub tournament_id: u64, pub starts_at: i64, pub ends_at: i64, pub bracket_usdc: u64, pub bump: u8 }
#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]
pub struct AssetAllocation { pub mint: Pubkey, pub basis_points: u16 }
#[account]
#[derive(InitSpace)]
pub struct Entry { pub owner: Pubkey, pub tournament_id: u64, pub starts_at: i64, pub ends_at: i64, pub bracket_usdc: u64, pub bump: u8, pub funded: bool, #[max_len(100)] pub allocations: Vec<AssetAllocation> }
#[error_code]
pub enum VaultError { #[msg("Invalid bracket or tournament timing")] InvalidEntry, #[msg("Unexpected USDC mint")] InvalidMint, #[msg("The challenge is active and funds are locked")] Locked, #[msg("Registration has closed")] RegistrationClosed, #[msg("Invalid token selection or allocation")] InvalidAllocation, #[msg("Draft is already funded")] AlreadyFunded, #[msg("Entry is not funded")] NotFunded }

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn entry_window_and_brackets() {
        assert!(valid_entry(100, 200, 200 + 30 * DAY, 50));
        assert!(!valid_entry(200, 200, 200 + 30 * DAY, 50));
        assert!(!valid_entry(100, 200, 200 + 27 * DAY, 50));
        assert!(!valid_entry(100, 200, 200 + 30 * DAY, 51));
    }
    #[test] fn withdrawal_boundaries() {
        assert!(can_withdraw(99, 100, 200));
        assert!(!can_withdraw(100, 100, 200));
        assert!(!can_withdraw(199, 100, 200));
        assert!(can_withdraw(200, 100, 200));
    }
    #[test] fn allocation_rules() {
        let one = AssetAllocation { mint: DEVNET_USDC, basis_points: 10000 };
        assert!(valid_allocations(50, &[one.clone()]));
        assert!(!valid_allocations(50, &[]));
        assert!(!valid_allocations(50, &[one.clone(), one]));
        assert!(!valid_allocations(50, &[AssetAllocation { mint: DEVNET_USDC, basis_points: 100 }]));
    }
}
