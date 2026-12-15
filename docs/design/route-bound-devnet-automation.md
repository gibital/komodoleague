# Trading from a winning egg

The [vault](../../programs/komodo-vault/src/lib.rs) has one authority model. A seat is derived from a winning bid, which already identifies the owner, season and egg. A signer paying for activation has no control over the seat. The original wallet can trade directly or authorize one executor per seat. A new grant supersedes the old one and increments a generation number. Revocation clears the policy.

The grant fixes the executor, Raydium program, pool, input and output mints, exact amount per execution, minimum output, maximum execution count, interval and expiry. The maximum spend is the amount times the execution count. A separate process must submit scheduled transactions. The web rehearsal exposes manual swaps. The test suite exercises delegation directly.

The same swap instruction verifies both kinds of trade. The input and output accounts must belong to this exact seat. The program checks the actual balance changes after calling Raydium. It tracks only the initial auction proceeds and subsequent swap deltas. Direct token donations do not increase the accounted balance or trading budget.

At the competition deadline the program freezes trading and allows the owner to release each asset. Closing wrapped SOL returns native SOL. Other assets require a destination token account belonging to the owner. The final position record remains available for valuation.

## Before any live deployment

The current allowlist covers two devnet CPMM program IDs. A program identity alone does not ensure a pool is liquid or a trade is fairly priced. Review token eligibility, route permissions, pool liquidity, execution limits, mutable programs, rent sponsorship, final price sources and recovery for missing external services. Multi-hop routing needs an explicit rule for intermediate assets. The current contract has no Jupiter adapter. Keep direct swap tests when evaluating one.
