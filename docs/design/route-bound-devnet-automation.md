# Trading from a winning egg

The [vault](../../programs/komodo-vault/src/lib.rs) has one authority model. A seat is derived from a winning bid, which already identifies the owner, season and egg. A signer paying for activation has no control over the seat. The original wallet can trade directly or authorize one executor per seat. A new grant supersedes the old one and increments a generation number. Revocation clears the policy.

The grant fixes the executor, underlying venue, pool, input and output mints, exact amount per execution, minimum output, maximum execution count, interval and expiry. The maximum spend is the amount times the execution count. A separate process must submit scheduled transactions. The web rehearsal exposes manual swaps. The test suite exercises delegation directly.

The same swap instruction verifies both kinds of trade. The input and output accounts must belong to this exact seat. The program checks the actual balance changes after invoking Jupiter. It tracks only the initial auction proceeds and subsequent swap deltas. Direct token donations do not increase the accounted balance or trading budget.

At the competition deadline the program freezes trading and allows the owner to release each asset. Closing wrapped SOL returns native SOL. Other assets require a destination token account belonging to the owner. The final position record remains available for valuation.

## Before any live deployment

The router is fixed to Jupiter v6. The [Swap v2 build adapter](../../auction/jupiter.cjs) accepts direct exact-input Token Swap or Whirlpool layouts with classic SPL accounts. It verifies terms, venue, source, destination and account roles and discards external setup and cleanup instructions. The vault reconstructs a single 100% step, signs only for the seat, and sets zero further slippage on the approved minimum. Shared accounts, arbitrary instructions, extra hops, split routes, fee accounts and transfer hooks are excluded. A delegation pins one venue and pool. Changing that pool requires a new grant.

An SPL Token Swap fill may leave at most ten input base units and at most one basis point unspent. Only the observed debit counts. The test suite executes the original Jupiter route layout against the pinned program and synthetic Orca pools. The newer route layout and Whirlpool still require execution tests with compatible binaries. The hosted build adapter is separate from local route selection.

On 15 December 2026 the public devnet Jupiter v6 address was non-executable at confirmed slot 533165817. The build service returned no route for the devnet USDC test. Recheck before deployment. A program address or API response alone cannot establish executable liquidity on the correct cluster. Validate program upgrades, pool liquidity, minimum output, transaction size and rental costs. The preview impact cap is a client safeguard. Independent pricing, a full security review and final valuation remain outstanding.
