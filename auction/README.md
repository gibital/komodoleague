# Komodo League egg auction

## Run the rehearsal

Use macOS or Linux with Node 24, Python 3.12–3.14 with venv, ImageMagick 7, Rust with the WASI target, and the Solana SBF tools. From the repository root run

```sh
npm ci --prefix tests/vault
npm ci --prefix auction
npm ci --prefix mobile
npm ci --prefix tools/mesh-lab
rustup target add wasm32-wasip1
npm --prefix auction run build
npm --prefix auction run mpc:setup
npm --prefix auction run fixtures
npm --prefix auction test
npm --prefix auction start
```

Open [the auction](http://127.0.0.1:4207). The site uses disposable players in LiteSVM. Optionally select **Connect wallet** before your first bid to prove your Solana identity by signing a login message. Signing sends no transaction. Without a connected wallet, practice seats remain tied to this browser session. The first rehearsal samples a fresh set of rivals. Choose **New auction** to start a fresh 15-minute simulation with a new field of rivals. Choose **Players only** for an empty room. Each has its own URL, so Back returns to the previous room while it remains on the server. Share that room URL between browser profiles on this Mac. The catalogue contains eggs only. The [art approval page](review/index.html) remains separate.

1. Select an egg to open its profile beside the catalogue or below its row on a narrow screen. Enter a maximum, choose **Review bid** and confirm to seal it. Switching eggs preserves unsent amounts in this tab until you reload, change users or reach settlement. A 3.5 SOL bid reserves 3.5 SOL and charges a 0.1 SOL submission fee. Raising to 4 SOL costs another 0.5 SOL plus a second 0.1 SOL fee. Each egg is a separate seat. All amounts in the rehearsal are simulated.
2. Each minute simulates a day. The prize updates daily even with one bidder. The separate escrow total stays pending or retains its previous timestamp until three different wallets have bid or raised since its last publication. Your own bids appear under **My bids**. The practice wallet starts with 2,500 simulated SOL shared across all eggs.
3. Select **Close bidding now** in solo mode or wait 15 minutes in a shared room. The first request after closing settles the room, even if a bidder has left. Closing early is disabled once a second profile joins. Bookmark the room URL to resume after restarting the server. Keep browser storage to make further bids. Sign in again and request a fresh quote after a restart.
4. Check the winner's receipt for the runner-up price. Equal bids favor the earliest to reach the final boosted amount. In SOL the seat fee is `min(runner_up + 0.1, max(0, winner - 1))` using both effective bids. A solo winner uses zero for the runner-up. Winning 3.5 versus 1.0 leaves 2.4 SOL to trade. Winning 1.1 versus 1.0 leaves 1.0 SOL. Losing bidders recover their own maximum. Submission fees remain charged.

## 3D clearing preview

Open [the clearing](http://127.0.0.1:4207/clearing) or choose **3D clearing** in the catalogue. Each rehearsal generates one shared clearing from its season ID. Egg positions are unrelated to bids. The 30 shells share an elliptical clearing with sculpted ferns, folded leaves, ginger flowers and volcanic rocks. The same geometry is used in both renderers. Select a shell directly or jump to it by name. The camera stays fixed while the selected shell lights up. Inspect the original artwork in the bid panel. Use the left and right arrows to browse and **Overview** to clear the selection. **My bids** narrows selection to your sealed eggs. **Catalogue** returns to the card view without starting another auction.

The existing prestart step bundles the renderer into `auction/public/build/clearing.mjs`. To rebuild only the interfaces run `node tools/mesh-lab/review-build.mjs --ui` from the project root. Over the fixed panorama, small banks of mist and cloud drift downwind with a billowing volcanic plume. WebGL 2 adds backlit foliage, floating particles and moving shadows across the clearing. Reduced motion stops these effects. On graphics failure, select **Use CPU renderer** to draw the same meshes with simpler lighting or return to **Catalogue**. The [environment texture prompts](../docs/design/clearing-art.md) document the artwork. The horizon is a panoramic backdrop. Shells project the original markings across both sides.

## Local state

The game uses one local server at `http://127.0.0.1:4207`. The root opens a fresh room. A URL containing `?season=` rejoins the same season. Older `?room=` bookmarks still work. Each room is one independent simulated season from bidding through final standings. Rehearsals continue on the clock when the process is stopped. Starting a new room clears rooms more than one hour past the end of trading. Up to 32 rooms are kept.

Snapshots in `artifacts/auction-rooms/` contain the local blockchain, reader key, all three local MPC keys, encrypted shares, disposable signers, invitations, player bindings, optional X handles, auction state and trading history needed to reconstruct growth. Treat these files as private, trusted local data. Never share them, import snapshots from other people or serve the directory. Login challenges, wallet authorizations and temporary quotes are discarded on restart. The browser retains its own bid records. See [privacy and custody](PRIVACY.md).

## After settlement

Every seat has the same three-day selection window, measured from the scheduled close. One simulated day takes one minute. The public board shows winning eggs. Use **Connect wallet** or **Use practice wallet** to choose coins separately for each seat. Save a 100% allocation before the countdown ends. Revisions replace earlier saves. A player who never saves gets an equal split of SOL, USDC and SKR. SOL and USDC stay selected. Each target must be at least 1% and worth at least one simulated dollar at the opening mark. This can reduce the 30-coin limit for small seats.

### Leverage referendum

Each winning egg can cast, change or withdraw a private ballot during the first 48 hours after bidding closes. Choose 2×, 5×, 10×, 25× or 50×. The server orders the latest non-abstaining votes and takes the lower median. If none are cast the cap is 10×. Simulated winners independently draw uniformly among the five choices and abstention. The public result includes turnout and the cap. Individual receipts disappear at reveal. Portfolio selection remains open for the final 24 hours.

In the local rehearsal these phases take two minutes and one minute. In solo mode use **Reveal vote now** to advance to the final day, then **Start trading now** to hatch. Shared rooms follow the clock. A room already settled before this feature keeps its original schedule. The cap determines the result banner and records the season rule. The vault supports spot swaps only. Perpetual positions and market-specific enforcement still need a separate integration. See [ballot privacy](PRIVACY.md#leverage-ballots).

### Coin discovery and hatching

Run `npm --prefix auction run coins` with `COINGECKO_API_KEY` in the root `.env` to refresh the optional discovery snapshot for new rooms. Set `COINGECKO_API_TIER=demo` for a Demo key. The picker cross-checks up to 750 Solana ecosystem market records against Solana mint metadata, then checks unique assets for at least $100,000 of Solana token-side reserves, $50,000 of 24-hour Solana volume and a reported 30-day price comparison. A comparison price is only a proxy for history. The command then runs the route checks below. Categories use the top 250 market records in each selected group and may be incomplete. Refreshing has no effect on existing seasons. Seasons created under the previous 100-coin vault keep their original limits.

Run `npm --prefix auction run routes` to repeat just the route checks on the latest discovery data. This uses public Solana mainnet mint data and Jupiter Swap v2 builds with a disposable taker and an optional `JUPITER_API_KEY`. No user addresses, orders or signatures leave the rehearsal. Allow several minutes for rate limits. Only initialized original SPL Token mints qualify. Token-2022 needs separate account handling and extension checks in the vault. Each asset must pass the vault adapter in both directions through SOL or USDC on a single Orca V2 or Whirlpool step. The probe uses about $1,000, limits impact to 1% each way and requires at least 98% back. A failed probe can reflect the route, size or timing. A successful build cannot guarantee a future fill. The picker uses the last published snapshot until a refresh passes all required assets.

Use **Filters** to include or exclude stablecoins and set a range for the standard deviation of hourly log returns over seven days. Coins missing volatility data drop out when either bound is set. Use the sortable market table to inspect an asset, star it on this browser or add it to the current egg. The editor keeps weights at 100% and rounds dollar inputs to basis points. Pins apply to the current draft. Reset and copying a saved portfolio clear pins. Save each egg individually before hatching. The mobile portfolio drawer opens from the bottom of the page.

Without a published snapshot the offline list uses 12 previously checked pairs. Each save rehearses opening buys and exits on a disposable copy of the local vault. Failed plans leave the old selection intact. New seasons allow only the screened pairs and route USDC-based opening buys through the SOL/USDC bridge. Each additional coin has a local practice mint and a synthetic hourly price.

When the common deadline arrives, all eggs hatch together. Visitors and wallets without seats see all awarded Komodos at **#standings**. Select a card for the auction result. Each winner has an individual page at **#vault-0**, **#vault-1** and so on. The URL selects a seat only after the server verifies access. A linked winner can reconnect in another browser with the same auction URL and signed wallet. Select **Disconnect** to return to the public standings. Practice bidders use their original browser. See the [anatomy review](review/claws.md) for the art check. The standings grid uses lightweight portraits. Select a card and choose **View in 3D** to load one model. Vaults show their own 3D Komodo automatically. The shared skin follows hourly growth from the simulated portfolio. A flat portfolio reaches juvenile at hour 360 and adult at hour 720. The first start builds any missing models offline. The separate art reviewer on port 4198 also rebuilds outdated model packs after changes to the fitting code.

Opening balances use 150 simulated USDC per SOL. Rankings compare the marked value of every position with the seat’s opening value. Equal percentage returns share a rank. Rivals add one optional coin and vary their starting weights. The separate payout example uses its own supplied results.

## Trading rehearsal

Both programs build with the command above. The auction program records the net winning amount and releases it once to the winning bid's canonical vault. The local client includes settlement and vault activation in one transaction. The payer sponsors account rent separately. A delayed activation can be submitted by any payer without changing ownership or the season deadline. Closing the bid receipt cannot release unactivated winning funds.

Each seat starts with its full bankroll in wrapped SOL and an empty devnet USDC token account. The local test server saves its disposable signing keys in the private room snapshot. The fixtures command downloads [Jupiter’s public test programs](https://github.com/jup-ag/jupiter-amm-implementation/tree/cc068c9d1df0060c62f9a8a4fc37ea13ea7b9b39/jupiter-core/tests/fixtures) and checks both SHA-256 hashes. A missing pair disables swap previews and skips execution tests. A partial or modified pair fails to load. The binaries stay outside Git.

Choose **Players only**, bid 3.5 SOL on two eggs, close bidding and choose **Use practice wallet**. Add a fourth coin on one egg and save. Switch seats to check the other list. Wait three minutes or use **Reveal vote now** and then **Start trading now** in a solo rehearsal. After hatching, each seat can swap only within its final list. Trading lasts 30 minutes, a full 720 simulated hours. Quotes expire after 30 real seconds.

On the first request at or after hatch, the local coordinator runs opening buys with disposable signers at hour zero. Each seat gets the same starting reserves and zero opening fees. Targets can differ slightly from actual holdings due to price impact and rounding. Trading uses a synthetic Orca pool per pair through Jupiter v6, with 0.20% fees. The pools reprice hourly. The client rejects impact above 2% including fees. The vault enforces a minimum output with 1% slippage allowance.

Run `npm --prefix auction run jupiter:check` to check the public devnet router account and request a read-only 0.01 SOL quote for devnet USDC using a disposable address. This diagnostic exits nonzero when a prerequisite is missing. It never submits transactions. The rehearsal runs offline after fixture setup. It does not call the hosted Jupiter service.

The vault program enforces the common selection deadline, membership, at most 30 classic SPL mints and a 1% minimum on submitted weights totaling 100%. The local coordinator enforces catalog eligibility, the dollar minimum, defaults and opening execution. A live deployment still needs independent price verification and a way to authorize and enforce opening fills. Strategy editing and withdrawal controls remain outside the UI. The contract permits owner recovery after the 30-day window. The host still supplies the final standings. See [execution rules](../docs/design/route-bound-devnet-automation.md).

## Random rivals

The root URL starts a fresh randomized auction on the same server as the standings and vaults. Select **Next day** in a solo rehearsal to advance to the next snapshot boundary, or **Close bidding now** to process all remaining rival actions and settle the auction. An immediate close can take around 15 seconds. Players-only rooms remain available.

The simulator samples the entire schedule privately before the first player joins. It catches up as the page polls or a player acts, preserving the order of bids and snapshot times. It never looks at human bids to decide what to bid. The actual wallet and referral counts appear only after settlement. The results separate distinct referred wallets from the number of paid submissions they made.

- Draw 36–54 rival wallets uniformly. Each gets at least one egg. For each egg, draw 2–4 distinct rivals with 65% probability, 5–7 with 30%, or 8–12 with 5%. Draw uniformly within the selected range. Shuffle egg order, assign every wallet once, then reuse wallets across eggs without duplicating the same wallet on one egg.
- Draw each final maximum independently in 0.1 SOL increments. The bands are 0.1–2 SOL (60%), 2.1–6 SOL (30%), 6.1–15 SOL (9%) and 15.1–30 SOL (1%). Within a band all ticks are equally likely. Referral boosts are added separately.
- Place each opening bid uniformly in the first 90% of the auction. If the final maximum exceeds 0.1 SOL, there is a 25% chance of one raise. In that case draw the opening amount uniformly below the final maximum, then choose a later second uniformly before close for the raise.
- The first rival joins directly. Each later rival has a 35% chance of joining via a uniformly selected earlier rival and one of that rival's already active eggs, also chosen uniformly. All that newcomer's submissions support the selected egg. Human referrals continue to use explicit links.
- Each rival prefunds its planned maxima plus all submission fees in LiteSVM. No funds leave the simulation. The rehearsal figures are synthetic assumptions and can be changed in `rivals.cjs`.

## Referral links and prizes

Run `npm --prefix auction run example` for a terminal-only payout example with eight submissions. It prints the simulated economics and podium without starting another server.

After bidding, the egg panel shows **Copy referral link**, the sealed maximum, the current referral boost and the effective bid. Only the bidder sees their own running boost. A linked bidder must reconnect to view it. Open the link in another browser profile on the same Mac. Attribution is fixed at first join to that room. All accepted bids and raises by that newcomer add 0.025 SOL to the inviter’s selected egg, even if the newcomer bids elsewhere. A raise keeps the original link. Duplicate requests, invalid bids and signups alone generate no credits.

| Per accepted submission | Prize pool | Developer | Inviter's bid |
| --- | ---: | ---: | ---: |
| Direct | 0.05 SOL | 0.05 SOL | 0 |
| Referred | 0.05 SOL | 0.025 SOL | 0.025 SOL |

The contract collects the submission fee in the season account. A canceled round returns it to the payer. Settlement pays the developer address fixed at season creation. Winning boosts fund the seat and trading capital. Losing boosts increase the prize pool.

At close, the host and prize pool each receive half the final capped seat fee. The split happens after calculating trading capital. All amounts in this example are simulated SOL, excluding the separate submission fee.

| Winning bid | Runner-up | Seat fee | Host receives | Prize receives | Starting balance |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 6 | 6.1 | 3.05 | 3.05 | 3.9 |
| 10 | 2 | 2.1 | 1.05 | 1.05 | 7.9 |
| 1.1 | 1 | 0.1 | 0.05 | 0.05 | 1 |
| 0.9 | 0.8 | 0 | 0 | 0 | 0.9 |

Bids use tenths of SOL. Ranking uses 0.025 SOL units. The contract splits the fee in lamports so even a 0.0125 SOL share is exact. The daily prize shows what the pool would be if the auction closed at the snapshot time. It includes 0.05 SOL per accepted submission, 50% of capped seat fees and credits attached to bids that would lose. Only settlement determines the final amount. If the calculation fails, the page marks the outage and retains the last successful figure. Rooms created before the MPC upgrade can settle normally but need a new auction to show private daily prize updates.

The rehearsal uses three MPyC workers on this machine. Run `npm --prefix auction run mpc:setup` once before running the tests or server. The separate Arcium prototype compiles and tests with `npm --prefix auction run mpc:arcis`. See [privacy and custody](PRIVACY.md) for the trust model and remaining deployment work.

After the three-day selection window and 30 trading days the host can attest the top three distinct winning wallets once. The contract enforces eligibility and a 70% / 25% / 5% split in integer lamports. The example uses a disposable developer wallet and simulated standings. The live standings service is not wired in. With fewer than three distinct winning wallets the prize stays held. Define that contingency, integrate the competition results and review custody before deployment.

## Results and optional X profile

After settlement each awarded card shows the winning wallet and its starting SOL balance after the seat fee. Open the card to copy the full address. Everyone in the room sees the same winners. Only the bidder sees their own receipt. A winner can draft a post on X without linking their account. The draft includes the egg name and simulated starting balance, and omits the address and bid.

The first bid confirmation offers an optional X connection. The same control stays above the eggs until close. Connecting opts into public attribution for every egg won in that room. Disconnect before close to withdraw consent. Losing profiles stay private. The rehearsal stores the handle with the room and discards the access token after fetching the profile.

To enable live sign-in, configure an [X OAuth 2.0 Web App](https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token) for read access. Register exactly `http://127.0.0.1:4207/auth/x/callback` and use the same host and port for the auction. Put `X_CLIENT_ID` and `X_CLIENT_SECRET` in the repository root's ignored `.env`, then restart the server. The [profile endpoint](https://docs.x.com/fundamentals/authentication/guides/v2-authentication-mapping) uses `tweet.read` and `users.read`. No posting or refresh permission is requested. Without credentials the prompt explains that sign-in is unavailable and bidding continues normally.

## Devnet verification

```sh
npm --prefix auction run devnet
npm --prefix auction run preflight
```

The first command builds fresh synthetic proofs and runs unsigned simulations against the native proof verifier on Solana devnet. It includes the aggregate from a local three-wallet auction and a tampered negative control. The configured payer is a placeholder for signature-disabled simulation. The second command checks the proposed auction address, project operator balance, and estimated deployment reserve. Override the public fee payer with the KOMODO_AUCTION_PAYER environment variable. The reserve estimate assumes [loader v3 buffer reuse](https://github.com/anza-xyz/agave/blob/master/programs/bpf_loader/src/lib.rs#L318-L324) and no program growth allowance. Neither command signs or broadcasts.

The auction binary has been built and tested locally. The web service still uses LiteSVM. Deployment, wallet transaction signing, a persistent reader and a devnet settlement service remain separate work. Keep test funds on devnet. See [privacy and custody](PRIVACY.md) before any network testing.
