# Komodo League egg auction

## Play a guided season

[Open the demo](https://komodo-league-production.up.railway.app/demo) or visit [the local demo](http://127.0.0.1:4207/demo) after setup. The guide pauses the clock and keeps the auction bids repeatable while varying rival trading strategies. Pick an egg or use **Surprise me** for a random preview. Bid 50 simulated SOL, close bidding, select **Review & hatch**, optionally vote on leverage and select **Lock mix & hatch**. Activate a trading rule, advance twice by seven days, visit the habitat or clearing and finish the season. Guided rooms expire after two hours and the hosted service can lose them on restart. Save portraits before leaving.

## Run the rehearsal

Use macOS or Linux with Node 24, Python 3.12–3.14 with venv, ImageMagick 7, Rust with the WASI target, and the Solana SBF tools. From the repository root run

```sh
npm ci --prefix tests/vault
npm ci --prefix auction
npm ci --prefix mobile
npm ci --prefix tools/mesh-lab
npm ci --prefix tools/winner-render
rustup target add wasm32-wasip1
npm --prefix auction run build
npm --prefix auction run mpc:setup
npm --prefix auction run fixtures
npm --prefix auction test
npm --prefix auction start
```

Open [the auction](http://127.0.0.1:4207). The site uses disposable players in LiteSVM. Optionally select **Connect wallet** before your first bid to prove your Solana identity by signing a login message. Signing sends no transaction. Without a connected wallet, practice seats remain tied to this browser session. The first rehearsal samples a fresh set of rivals. Choose **New auction** to start a fresh 15-minute simulation with a new field of rivals. Choose **Players only** for an empty room. Each has its own URL, so Back returns to the previous room while it remains on the server. Share that room URL between browser profiles on this Mac. The catalogue contains eggs only. The [art approval page](review/index.html) remains separate.

1. Select an egg to open its profile beside the catalogue or below its row on a narrow screen. Enter a maximum, choose **Review bid** and confirm to seal it. Switching eggs preserves unsent amounts in this tab until you reload, change users or reach settlement. A 3.5 SOL bid reserves 3.5 SOL and charges a 0.1 SOL submission fee. Raising to 4 SOL costs another 0.5 SOL plus a second 0.1 SOL fee. Each egg is a separate seat. All amounts in the rehearsal are simulated.
2. Each minute simulates a day. The prize updates daily even with one bidder. The website omits the combined value of all bids during bidding and after settlement. Your own bids appear under **My bids**. The practice wallet starts with 2,500 simulated SOL shared across all eggs.
3. Select **Close bidding now** in solo mode or wait 15 minutes in a shared room. The first request after closing settles the room, even if a bidder has left. Closing early is disabled once a second profile joins. Bookmark the room URL to resume after restarting the server. Keep browser storage to make further bids. Sign in again and request a fresh quote after a restart.
4. Check the winner's receipt for the runner-up price. Equal bids favor the earliest to reach the final boosted amount. In SOL the seat fee is `min(runner_up + 0.1, max(0, winner - 1))` using both effective bids. A solo winner uses zero for the runner-up. Winning 3.5 versus 1.0 leaves 2.4 SOL to trade. Winning 1.1 versus 1.0 leaves 1.0 SOL. Losing bidders recover their own maximum. Submission fees remain charged.

## Deploy the guided demo

After the local build, game asset generation and historical market refresh below, run `npm --prefix auction run package:demo`. Inspect the generated directory and upload **only that directory** using `railway up <package-directory> --path-as-root --no-gitignore --project <project-id> --environment production --service komodo-league`. The package contains required models, WebAssembly and simulation programs under Git-ignored build directories. Never run this command on the repository root. Verify that `/health` returns `{"ready":true}` and that `/build/clearing.mjs` and `/prover.wasm` load after deployment.

## Concurrent seasons

Start a [one-hour sprint](http://127.0.0.1:4207/?format=sprint), seal a bid, then choose **My seasons → Beta rehearsal**. Use **My seasons** again to return to your sprint. The list is private to your local browser session. Each start link creates a new season. Bookmark the resulting `?season=` URL to return to that specific competition. The hosted guided demo stays separate.

| Local format | Bidding | Coin selection | Trading | Prize update during bidding |
| --- | --- | --- | --- | --- |
| One-hour sprint | 15 min | 5 min | 40 min | Every 5 min |
| [Beta rehearsal](http://127.0.0.1:4207/?format=beta) | 24 h | 6 h | 72 h | Every 6 h |

Both formats compress 720 trading hours. **Players only** removes the simulated rivals. If fewer than three distinct wallets win seats, the season cancels and all deposits and fees are returned. Your 4.5 simulated SOL per season represents 0.045 test SOL in the local ledger. Each 0.1 SOL bid step or submission fee uses 0.001 test SOL. A 3.5 SOL win over 1 SOL leaves 2.4 simulated SOL to trade against 0.024 test SOL of collateral. The prize pool displays test SOL. No network funds are used.

The auction program derives a separate address from the operator and a unique 16-byte season ID. Each season has independent escrow, bids, snapshot intervals, coin catalog commitment, deadlines and prize pool. Each winning bid controls a separate vault. The same wallet can win the same egg in overlapping seasons. The web rehearsal uses one local ledger per season. Run `node --test auction/seasons.test.cjs` after setup to check two concurrent seasons on **one** ledger, including early withdrawals, cross-season proof rejection, cancellation, restart and payout.

The vault checks the owner's starting allocations and holds the wrapped collateral until the season ends. The coordinator simulates trading at synthetic prices, charges 0.2% for subsequent spot trades and supplies the final standings. Paper gains affect ranking only. The wallet sprint offers a signed collateral claim after trading. The operator controls bid opening and prize distribution. A missing operator can prevent prize payment.

## Wallet sprint and automatic settlement

[Start a local wallet sprint](http://127.0.0.1:4207/?format=sprint&wallet=sign) with rivals, or [start with players only](http://127.0.0.1:4207/?format=sprint&wallet=sign&players=only). Share the resulting season URL with other profiles on this computer. Each profile needs a different test wallet. The hosted demo and ordinary practice rooms still use disposable players.

1. Choose **Connect wallet** and select a detected wallet. The picker remembers your most recent provider on this device. Use a Wallet Standard provider with Solana devnet, message signing and version 0 transaction signing enabled. Approve the connection and sign the login message. Select your abbreviated address to copy it, switch wallets or disconnect. Your first sealed bid locks the bidding wallet until the auction closes.
2. Choose an egg, review the bid and seal it. After local simulation, check the displayed wallet, destination, fee and balance change. **Review in wallet** requests a transaction signature. The first signed bid includes a 0.045 test SOL deposit. The 0.001 test SOL submission fee comes out of escrow. Account rent and transaction fees use additional simulated funds.
3. Approve each raise separately. Keep this browser's site data for the private opening and balance. If you cancel or a 90-second review expires, prepare a new review. After an interrupted submission, refresh and check **My bids** before trying again.
4. At settlement, return with the same wallet to claim unused escrow. Each winning seat can sign its own starting allocation. Orders after hatching use the simulated trading engine. When trading ends, claim collateral separately for each seat. The local trophy and prize receipt appear automatically.

In the guided demo, wallet sign-in is optional and only requests a login message. The demo owner can reconnect in the original browser. All trading and bids remain simulated. If your provider is missing, choose **Set up** in the picker. Only **Download** opens the provider’s site. The bundled Solflare, Backpack and Phantom icons come from the respective [Solana wallet adapter packages](https://github.com/anza-xyz/wallet-adapter). Other compatible providers appear automatically.

The web server runs one operator loop over timed seasons while it is running. It processes snapshots, voting deadlines, settlement, scheduled trades, awards and restarts without requiring a browser visit. Keep one server process per local state directory. Signed seasons use the contract's opening cutoff, one minute after sprint bidding closes or one hour after beta bidding closes. Missing that cutoff with unopened bids cancels the auction and restores all deposits and fees for owner withdrawal. Stops during trading catch up from the last saved state. The operator checks the season and bid accounts before repeating any opening, settlement or activation.

**Local signatures only.** The wallet uses the devnet signing interface with a synthetic transaction lifetime bound to the local action. The transaction executes in LiteSVM. No RPC submission takes place. Extensions that require a public simulation may decline the request. Never bypass an extension warning. Automated tests use disposable mock providers.

After installing and building as above, use these checks from the project root.

```sh
node tools/mesh-lab/review-build.mjs --ui
node --test auction/wallet.test.cjs
npm --prefix auction test
npm --prefix auction run operator:check
```

The last command reads devnet and reports how many openings, settlements and activations are pending per operator season. It has no signing or sending capability.

## 3D clearing preview

Open [the clearing](http://127.0.0.1:4207/clearing) or choose **3D clearing** in the catalogue. Each rehearsal generates one shared clearing from its season ID. Egg positions are unrelated to bids. The 30 shells share an elliptical clearing with sculpted ferns, folded leaves, ginger flowers and volcanic rocks. The same geometry is used in both renderers. Select a shell directly or jump to it by name. The camera stays fixed while the selected shell lights up. Inspect the original artwork in the bid panel. Use the left and right arrows to browse and **Overview** to clear the selection. **My bids** narrows selection to your sealed eggs. **Catalogue** returns to the card view without starting another auction.

The existing prestart step bundles the renderer into `auction/public/build/clearing.mjs`. To rebuild only the interfaces run `node tools/mesh-lab/review-build.mjs --ui` from the project root. Over the fixed panorama, small banks of mist and cloud drift downwind with a billowing volcanic plume. WebGL 2 adds backlit foliage, floating particles and moving shadows across the clearing. Reduced motion stops these effects. On graphics failure, select **Use CPU renderer** to draw the same meshes with simpler lighting or return to **Catalogue**. The [environment texture prompts](../docs/design/clearing-art.md) document the artwork. The horizon is a panoramic backdrop. Shells project the original markings across both sides.

## Local state

The game uses one local server at `http://127.0.0.1:4207`. The root opens a fresh room. A URL containing `?season=` rejoins the same season. Older `?room=` bookmarks still work. Each room is one independent simulated season from bidding through final standings. Rehearsals continue on the clock when the process is stopped. The local server keeps up to 32 rooms. When full, starting a season can remove a rehearsal more than one hour past the end of trading or a guided demo older than two hours.

Snapshots in `artifacts/auction-rooms/` contain the local blockchain, reader key, all three local MPC keys, encrypted shares, disposable signers, invitations, player bindings, optional X handles, auction state and trading history needed to reconstruct growth. Treat these files as private, trusted local data. Never share them, import snapshots from other people or serve the directory. Login challenges, wallet authorizations and temporary quotes are discarded on restart. The browser retains its own bid records. See [privacy and custody](PRIVACY.md).

## After settlement

Every seat has the same three-day selection window, measured from the scheduled close. One simulated day takes one minute. The public board shows winning eggs. Use **Connect wallet** or **Use practice wallet** to choose coins separately for each seat. Save a 100% allocation before the countdown ends. Revisions replace earlier saves. A player who never saves gets an equal split of SOL, USDC and SKR. SOL and USDC stay selected. Each target must be at least 1% and worth at least one simulated dollar at the opening mark. This can reduce the 30-coin limit for small seats.

### Leverage referendum

Each winning egg can cast, change or withdraw a private ballot during the first 48 hours after bidding closes. Choose 0 for spot only or a whole-number perpetual cap from 1× to 100×. A spot-only vote counts toward the result. Withdrawing removes a vote. The server orders the latest non-abstaining votes and takes the lower median. If none are cast the cap is 10×. Simulated winners independently draw uniformly among 2×, 5×, 10×, 25×, 50× and abstention. The public result includes turnout and the cap. Individual receipts disappear at reveal. Portfolio selection remains open for the final 24 hours.

In the local rehearsal these phases take two minutes and one minute. In a non-guided solo rehearsal use **Reveal vote now** to advance to the final day, then **Hatch all eggs** to hatch. Shared rooms follow the clock. A room already settled before this feature keeps its original schedule. The cap limits simulated SOL, BTC and ETH perpetuals in the rehearsal coordinator. The on-chain vault handles spot swaps. See [ballot privacy](PRIVACY.md#leverage-ballots).

### Coin discovery and hatching

Run `npm --prefix auction run coins` with `COINGECKO_API_KEY` in the root `.env` to refresh the optional discovery snapshot for new rooms. Set `COINGECKO_API_TIER=demo` for a Demo key. The picker cross-checks up to 750 Solana ecosystem market records against Solana mint metadata, then checks unique assets for at least $100,000 of Solana token-side reserves, $50,000 of 24-hour Solana volume and a reported 30-day price comparison. A comparison price is only a proxy for history. The command then runs the route checks below. Categories use the top 250 market records in each selected group and may be incomplete. Refreshing has no effect on existing seasons. Seasons created under the previous 100-coin vault keep their original limits.

Run `npm --prefix auction run routes` to repeat just the route checks on the latest discovery data. This uses public Solana mainnet mint data and Jupiter Swap v2 builds with a disposable taker and an optional `JUPITER_API_KEY`. No user addresses, orders or signatures leave the rehearsal. Allow several minutes for rate limits. Mints must be initialized. Token-2022 requires direct Whirlpool SwapV2 routes both ways and either no mint extensions or only MetadataPointer and TokenMetadata. Transfer fees, hooks, permanent delegates, scaled balances and unknown extensions are excluded. The three defaults use the original Token Program. Each asset must pass the vault adapter in both directions through SOL or USDC on a single Orca V2 or Whirlpool step. The probe uses about $1,000, limits impact to 1% each way and requires at least 98% back. A failed probe can reflect the route, size or timing. A successful build cannot guarantee a future fill. The picker uses the last published snapshot until a refresh passes all required assets.

Use **Filters** to include or exclude stablecoins and set a range for the standard deviation of hourly log returns over seven days. Coins missing volatility data drop out when either bound is set. Use the sortable market table to inspect an asset, star it on this browser or add it to the current egg. The editor keeps weights at 100% and rounds dollar inputs to basis points. Pins apply to the current draft. Reset and copying a saved portfolio clear pins. Save each egg individually before hatching. The mobile portfolio drawer opens from the bottom of the page.

Without a published snapshot the offline list uses 12 previously checked pairs. Each save rehearses opening buys and exits on a disposable copy of the local vault. For Token-2022 the server also rehearses a post-season withdrawal to the owner in a separate copy. These local checks use practice mints and pools, not mainnet liquidity. Failed plans leave the old selection intact. New seasons allow only the screened pairs and route USDC-based opening buys through the SOL/USDC bridge. Each additional coin has a local practice mint.

When the common deadline arrives, all eggs hatch together. Visitors and wallets without seats see all awarded Komodos at **#standings**. Select a card for the auction result. Each winner has an individual page at **#vault-0**, **#vault-1** and so on. The URL selects a seat only after the server verifies access. A linked winner can reconnect in another browser with the same auction URL and signed wallet. Select **Disconnect** to return to the public standings. Practice bidders use their original browser. See the [anatomy review](review/claws.md) for the art check. The standings grid uses lightweight portraits. Select a card and choose **View in 3D** to load one model. Vaults show their own 3D Komodo automatically. The shared skin follows hourly growth from the simulated portfolio. A flat portfolio reaches juvenile at hour 360 and adult at hour 720. The first start builds any missing models offline. The separate art reviewer on port 4198 also rebuilds outdated model packs after changes to the fitting code.

### Historical market replay

Run `npm --prefix auction run history` after screening coins. This requests 89 days of hourly USD prices, market caps and global volume per coin. Each optional `npm --prefix auction run history -- --extend` adds the preceding 89 days. Both commands use one CoinGecko range request per eligible coin and store the result in the ignored server archive at `artifacts/auction-history.json`. Restart the local server after refreshing. The demo packager checks for a usable window and includes the archive without any keys.

For the optional **Equities** filter, run `npm --prefix auction run equities` after your last history refresh. This matches the issuer’s Solana mints to CoinGecko, then fetches hourly prices for AAPLx, NVDAx, TSLAx, MSFTx, SPYx and QQQx. The generated archive must span the same period as the crypto archive. Restart the server and create a new season. Trades use simulated units of the listed token at its historical price. They never buy shares, custody tokens or route equity swaps through Jupiter.

New guided and standard rival seasons sample a UTC midnight uniformly from complete windows. They require seven days of prior history, an opening mark and 720 hours of trading. All core assets and enough markets for the full preset must have prices. The game drops incomplete optional assets for that window. Coin eligibility uses today's screened universe, so this replay has survivorship bias. The picker uses historical USD observations. Accounting uses each coin's hourly USD price divided by USDC's USD price. Fees and price impact come from simulated pools. Historical perpetuals use SOL only. Saved seasons retain their original data. Players-only, timed wallet rehearsals and offline games without usable history retain synthetic prices starting at 150 USDC per SOL.

Each rival picks one to three additional coins without replacement when affordable. The game normalizes random weights while respecting opening minimums. Five strategies have equal draw probabilities. Rivals hold, accumulate on a schedule, buy a rise, buy a dip or trim above a moving average. Active strategies check every 24, 48 or 72 hours, spend 5–25% of the available input and stop after 4–12 fills. Conditional triggers use a 24-hour lookback and thresholds of 1.5–6%. A condition may never fire. The price series, starting weights and rule progress persist across reloads. Rankings compare the marked value of every position with the seat’s opening value. Equal percentage returns share a rank.

## Trading rehearsal

Both programs build with the command above. The auction program records the net winning amount and releases it once to the winning bid's canonical vault. The local client includes settlement and vault activation in one transaction. The payer sponsors account rent separately. A delayed activation can be submitted by any payer without changing ownership or the season deadline. Closing the bid receipt cannot release unactivated winning funds.

Each seat starts with its full bankroll in wrapped SOL and an empty devnet USDC token account. The local test server saves its disposable signing keys in the private room snapshot. The fixtures command downloads [Jupiter’s public test programs](https://github.com/jup-ag/jupiter-amm-implementation/tree/cc068c9d1df0060c62f9a8a4fc37ea13ea7b9b39/jupiter-core/tests/fixtures) and the devnet Orca Whirlpool program. All three SHA-256 hashes are pinned. Without Whirlpool, new seasons exclude Token-2022. A missing pair disables swap previews and skips execution tests. A partial or modified pair fails to load. The binaries stay outside Git.

Choose **Players only**, bid 3.5 SOL on two eggs, close bidding and choose **Use practice wallet**. Add a fourth coin on one egg and save. Switch seats to check the other list. Wait three minutes or use **Reveal vote now** and then **Hatch all eggs** in a solo rehearsal. After hatching, each seat can swap only within its final list. Trading lasts 30 minutes, a full 720 simulated hours. Quotes expire after 30 real seconds.

On the first request at or after hatch, the local coordinator runs opening buys with disposable signers at hour zero. Each seat gets the same starting reserves and zero opening fees. Targets can differ slightly from actual holdings due to price impact and rounding. Trading uses a synthetic Orca pool per pair through Jupiter v6, with 0.20% fees. The pools reprice hourly. The client rejects impact above 2% including fees. The vault enforces a minimum output with 1% slippage allowance.

Run `npm --prefix auction run jupiter:check` to check the public devnet Swap, Perps and Whirlpool programs and request a read-only 0.01 SOL quote for devnet USDC using a disposable address. This diagnostic exits nonzero when a prerequisite is missing. It never submits transactions. Local spot trading and offline SOL contracts work without a network after fixture setup. Previewing a Jupiter perpetual requires internet access.

The vault program enforces the common selection deadline, membership, at most 30 supported spot mints and a 1% minimum on submitted weights totaling 100%. The local coordinator enforces catalog eligibility, the dollar minimum, defaults and opening execution. A live deployment still needs independent price verification and a way to authorize and enforce opening fills. The Jupiter practice UI has no withdrawal controls. The contract permits owner recovery after the 30-day window. The host still supplies the final standings. See [execution rules](../docs/design/route-bound-devnet-automation.md).

### Strategies and the demo clock

In **Strategies**, add up to six rules per seat. Choose a screened pair, a percentage of spendable input, a check interval and a maximum number of fills. Choose a schedule, a price change or a deviation from a trailing simple moving average. Each condition checks the input token against USDC, or the output token when spending USDC. A lookback of 24 needs 24 elapsed hours. Rules evaluate at the chosen interval while the condition holds. Each successful fill uses the remaining free balance in creation order. Skips cost no fills. **Activity** shows the last 20 rule and position events.

Choose perpetual markets separately from spot allocations during coin selection. SOL is selected by default. BTC and ETH are optional in the non-guided synthetic rehearsal. Historical replay uses SOL only. Save from Markets or Allocation. A single-seat guided review saves the mix at hatch. Under **Perpetuals**, pick a market and direction, set at least 1 USDC of margin and 1× to the voted cap, then preview and confirm. One isolated position may be open per seat.

A Jupiter preview sends order terms with a fresh disposable address to the [Jupiter Perps API](https://perps-api.jup.ag/v1/docs). The server discards transaction data. A preview lasts up to 30 seconds and is bound to the seat, session and exact terms. Confirmation is local. Entry, exposure, opening costs, hourly borrowing rate and liquidation reference come from the preview. Hourly returns follow the simulated market path relative to entry. The rate and liquidation reference stay fixed and the closing fee is estimated using the opening rate. A failed quote never switches automatically to offline pricing.

**Offline practice** uses the simulated SOL mark, charges 6 basis points per side plus 1 basis point hourly and liquidates at 90% loss. Both modes check stops and targets hourly using net return on margin, after liquidation checks. Gaps can cross stops. Losses are bounded by margin. Profit and loss count in standings and growth. Realized gains can fund another position. Spot orders can only spend available practice tokens. The local coordinator maintains this accounting. No live derivatives order, collateral transfer or profit withdrawal occurs.

During solo trading, **Fast forward** advances one hour, a day, a week or the rest of the season. It invalidates quotes, replays each skipped hour and closes remaining positions at hour 720. Shared seasons follow the clock.

After hatching, **My habitat** shows the connected winner's full rig against the volcanic valley. **3D clearing** shows every awarded Komodo. Hover, focus or tap a name or animal for rank, return, marked value and growth. Select **Inspect in 3D** for the full rig. The shared scene uses simplified meshes with age and idle shapes derived from each fitted surface. Startup builds missing GLBs with ImageMagick and meshoptimizer. WebGL animates idle motion. The labelled CPU renderer redraws bodies when the board changes.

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

At hour 720 the rehearsal closes outstanding positions and freezes returns. The host submits each distinct winning wallet’s best seat, breaking exact ties by lower egg number. The auction program checks eligibility and pays 70%, 25% and 5% in integer lamports. Timed paper seasons cancel at settlement if fewer than three distinct wallets win. In ordinary practice, the prize stays held in that case.

The server mints three Metaplex Core assets in the same LiteSVM instance and verifies ownership, name and metadata URI. If minting fails, retrying the mint preserves the completed payments. The local receipts and final portraits are available from the podium. A production launch still needs independently verified results and durable asset hosting.

## Results and optional X profile

After settlement each awarded card shows the winning wallet and its starting SOL balance after the seat fee. Open the card to copy the full address. Everyone in the room sees the same winners. Only the bidder sees their own receipt. A winner can draft a post on X without linking their account. The draft includes the egg name and simulated starting balance, and omits the address and bid.

The first bid confirmation offers an optional X connection. The same control stays above the eggs until close. Connecting opts into public attribution for every egg won in that room. Disconnect before close to withdraw consent. Losing profiles stay private. The rehearsal stores the handle with the room and discards the access token after fetching the profile.

To enable live sign-in, configure an [X OAuth 2.0 Web App](https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token) for read access. Register exactly `http://127.0.0.1:4207/auth/x/callback` and use the same host and port for the auction. Put `X_CLIENT_ID` and `X_CLIENT_SECRET` in the repository root's ignored `.env`, then restart the server. The [profile endpoint](https://docs.x.com/fundamentals/authentication/guides/v2-authentication-mapping) uses `tweet.read` and `users.read`. No posting or refresh permission is requested. Without credentials the prompt explains that sign-in is unavailable and bidding continues normally.

## Devnet verification

Both Anchor programs were deployed to devnet on 17 December 2026 with the operator as upgrade authority. The build uses [sBPF v3](https://solana.com/upgrades) and locked Rust dependencies. The program loader and the sBPF build target are separate version choices.

| Program | Devnet address |
| --- | --- |
| Auction | [CfXbf8MSHd2NwUsfgEfvX3nvDdCVQZimF2yBP6kdfmZj](https://explorer.solana.com/address/CfXbf8MSHd2NwUsfgEfvX3nvDdCVQZimF2yBP6kdfmZj?cluster=devnet) |
| Vault | [8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS](https://explorer.solana.com/address/8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS?cluster=devnet) |

After building locally, run the checks below. They require no signing keys and never broadcast transactions. The server-side scripts read the root `.env`. An explicit private HTTPS `SOLANA_RPC_URL` takes priority. With the public default, setting `HELIUS_API_KEY` selects Helius devnet. These settings do not configure the Solana CLI.

```sh
npm --prefix auction run preflight
npm --prefix auction run devnet
npm --prefix auction run devnet:season
npm --prefix auction run operator:check
npm --prefix auction run oracle:check
```

- **preflight** checks program ownership, executable status, program data addresses, deployed bytes and upgrade authority. A different local toolchain can produce a different binary. For missing programs it estimates rent before fees, assuming no growth allowance or existing buffer.
- **devnet** simulates the native proof verifier with fresh synthetic inputs, an aggregate and a corrupted proof.
- **devnet:season** uses the browser prover to simulate a season, a 45-tick deposit at 0.001 devnet SOL per tick, a sealed bid and a raise. It checks the returned account data, fees and temporary rent, rejects a proof reused on another egg and checks the final encrypted amount with a disposable reader. Override the public simulation payer with `KOMODO_AUCTION_PAYER`.
- **operator:check** reports outstanding work on existing devnet seasons without reading secrets.
- **oracle:check** inspects Pyth SOL, USDC and SKR push accounts on devnet. It exits nonzero for missing, unverified, stale or low-confidence prices. It never supplies prices to historical replay or authorizes settlement.

The simulation discards all writes. To test the handoff, the same command copies its returned season, wallet and bid into an isolated LiteSVM instance. It adds three rival bids, advances the clock and verifies settlement, vault activation, portfolio allocation, the 70/25/5 prize split and collateral release. This continuation uses a fixed test ranking and skips signature checks in the scratch VM. It cannot confirm live signatures or network settlement.

[The devnet bid adapter](devnet-submit.mjs) requires an authenticated season and a wallet that explicitly supports Solana transaction v1. A single transaction funds the first bid, verifies both proofs, seals the bid and recovers the temporary account rent. The user must cover that rent during execution. The adapter checks the simulated debit and verifies the wallet signature against the exact message. If the RPC response is interrupted, query the original signature before considering a new bid. The send and confirmation path has been tested with a mock RPC only.

The website still runs LiteSVM. The devnet adapter has no public HTTP routes. Network play needs a dedicated wallet flow, durable receipt and signature recovery, protected operator signing and reader services, a settlement worker and reliable oracle updates. The host currently attests standings. See [privacy and custody](PRIVACY.md) before any network testing.

### Automated three-player devnet rehearsal

Run `node auction/devnet-competition.mjs` from the repository root for a read-only preview. This mode creates three temporary identities in memory and simulates the initial funding transaction. It exits without reading the operator key or broadcasting. Run `node --test auction/competition.test.cjs` to exercise the trading, settlement and refund checks locally.

For an authorized devnet exercise, use `node auction/devnet-competition.mjs --review`. Review the public recipients, operator, cluster, season ID, reserve and fee before approving that one run. The operator is pinned to the existing local devnet identity. No key material belongs in the deployment package. Keep the process running until reconciliation finishes. The three signers and reader are ephemeral. A crash can strand devnet balances. A journal in `artifacts/devnet-competition/` records public transaction signatures before broadcast. Check those signatures before retrying a failed run.

The exercise uses a 120-second auction, 150 seconds for opening and allocation, then 60 seconds for trading. All three wallets deposit 0.045 devnet SOL each. One wallet raises, and a second bids on two lots. The four bids have five submission fees. The operator opens the bids after close and activates three paper seats. Each winner signs their allocation and withdraws excess escrow. The coordinator runs the latest complete 720-hour CoinGecko window in the local archive, executing five scheduled trades per seat. The operator submits the rankings. The auction pays 70/25/5 and the players reclaim collateral, close their bid accounts and return residual test balances. The season record remains on devnet.

This test does not verify wallet extension support, decentralized ranking, NFT minting or live DEX execution. Paper trading gains affect the standings only.
