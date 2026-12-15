# Komodo League egg auction

## Run the rehearsal

Use Node 24, Rust with the WASI target, and the Solana SBF tools. From the repository root run

```sh
npm ci --prefix tests/vault
npm ci --prefix auction
rustup target add wasm32-wasip1
npm --prefix auction run build
npm --prefix auction run fixtures
npm --prefix auction test
KOMODO_AUCTION_PORT=4207 npm --prefix auction start
```

Open [the auction](http://127.0.0.1:4207). The site uses disposable players in LiteSVM. Optionally select **Connect wallet** before your first bid to prove your Solana identity by signing a login message. Signing sends no transaction. Without a connected wallet, practice seats remain tied to this browser session. The first rehearsal samples a fresh set of rivals. Choose **New auction** and **Players only** for an empty room. Share that room URL between browser profiles on this Mac. The catalogue contains eggs only. The [art approval page](review/index.html) remains separate.

1. Pick an egg. A 3.5 SOL bid reserves 3.5 SOL and charges a 0.1 SOL submission fee. Raising to 4 SOL costs another 0.5 SOL plus a second 0.1 SOL fee. Each egg is a separate seat. All amounts in the rehearsal are simulated.
2. The total starts pending. Each minute simulates a day. Updates require at least three different bidder wallets to have participated since the last update. Your own bids appear under **My bids**. The practice wallet starts with 2,500 simulated SOL shared across all eggs.
3. Select **Close bidding now** in solo mode or wait 15 minutes in a shared room. The first request after closing settles the room, even if a bidder has left. Closing early is disabled once a second profile joins. Room state is lost on server restart. Browser storage must survive to make further bids.
4. Check the winner's receipt for the runner-up price. Equal bids favor the earliest to reach the final boosted amount. In SOL the seat fee is `min(runner_up + 0.1, max(0, winner - 1))` using both effective bids. A solo winner uses zero for the runner-up. Winning 3.5 versus 1.0 leaves 2.4 SOL to trade. Winning 1.1 versus 1.0 leaves 1.0 SOL. Losing bidders recover their own maximum. Submission fees remain charged.

## After settlement

Visitors and wallets without seats see all awarded Komodos at **#standings**. Select a card for the auction result. Each winner has an individual page at **#vault-0**, **#vault-1** and so on. The URL selects a seat only after the server verifies access. A linked winner can reconnect in another browser with the same auction URL and signed wallet. Select **Disconnect** to return to the public standings. Practice bidders use their original browser. See the [anatomy review](review/claws.md) for the art check. Portraits show hatchlings at hours 0–239, juveniles at 240–479 and adults at 480–720. They are placeholders for the evolution renderer.

Each seat starts at 150 simulated USDC per SOL. Rankings compare the current marked value of actual practice SOL and USDC holdings to each seat’s opening value. Equal percentage returns share a rank. The synthetic hourly price in `standings.cjs` is common to everyone and separate from execution prices. When fixtures are installed, each simulated rival attempts one opening SOL sale of 0–90% based on its egg number. Human accounts retain full control. The public table is illustrative. The separate payout example uses its own supplied results.

## Trading rehearsal

Both programs build with the command above. The auction program records the net winning amount and releases it once to the winning bid's canonical vault. The local client includes settlement and vault activation in one transaction. The payer sponsors account rent separately. A delayed activation can be submitted by any payer without changing ownership or the season deadline. Closing the bid receipt cannot release unactivated winning funds.

Each seat starts with its full bankroll in wrapped SOL and an empty devnet USDC token account. The test server keeps simulated signing keys in memory. The fixtures command downloads [Jupiter’s public test programs](https://github.com/jup-ag/jupiter-amm-implementation/tree/cc068c9d1df0060c62f9a8a4fc37ea13ea7b9b39/jupiter-core/tests/fixtures) and checks both SHA-256 hashes. A missing pair disables swap previews and skips execution tests. A partial or modified pair fails to load. The binaries stay outside Git.

Choose **New auction → Players only**, bid 3.5 SOL on two eggs, close bidding and choose **Use practice wallet**. A connected winner opens directly on a full vault page. Switch between your Komodos above the trade form. Preview 0.01 SOL and then 1 SOL. On a fresh market the first selects Lagoon and the second Ocean. Confirm one swap and check the other seat. One minute represents a day, so trading is available for 30 minutes after close. Quotes expire after 30 real seconds.

Both synthetic Orca pools start at 150 practice USDC per SOL. Lagoon holds 100 SOL and charges 0.05%. Ocean holds 10,000 SOL and charges 0.30%. The local client simulates both through Jupiter v6 and picks the highest eligible output. It rejects quotes losing more than 2% against the pool’s pre-swap reserve ratio including fees. The vault enforces the quoted minimum with a further 1% slippage allowance. These are rehearsal parameters.

Run `npm --prefix auction run jupiter:check` to check the public devnet router account and request a read-only 0.01 SOL quote for devnet USDC using a disposable address. This diagnostic exits nonzero when a prerequisite is missing. It never submits transactions. The rehearsal runs offline after fixture setup. It does not call the hosted Jupiter service.

The program supports additional classic SPL mints up to 100 positions. The selection freezes at the first swap or automation grant. Starting target weights, a shared selection deadline, more trading pairs, strategy editing and withdrawal controls still need integration in the UI. The contract permits owner recovery after the 30-day window. The host still supplies the final standings. See [execution rules](../docs/design/route-bound-devnet-automation.md).

## Random rivals

Run `npm --prefix auction run rivals` to start a server with a completed randomized auction at the printed URL. The root URL starts a fresh auction. Select **Next day** in a solo rehearsal to advance to the next snapshot boundary, or **Close bidding now** to process all remaining rival actions and settle the auction. An immediate close can take around 15 seconds. Players-only rooms remain available.

The simulator samples the entire schedule privately before the first player joins. It catches up as the page polls or a player acts, preserving the order of bids and snapshot times. It never looks at human bids to decide what to bid. The actual wallet and referral counts appear only after settlement. The results separate distinct referred wallets from the number of paid submissions they made.

- Draw 36–54 rival wallets uniformly. Each gets at least one egg. For each egg, draw 2–4 distinct rivals with 65% probability, 5–7 with 30%, or 8–12 with 5%. Draw uniformly within the selected range. Shuffle egg order, assign every wallet once, then reuse wallets across eggs without duplicating the same wallet on one egg.
- Draw each final maximum independently in 0.1 SOL increments. The bands are 0.1–2 SOL (60%), 2.1–6 SOL (30%), 6.1–15 SOL (9%) and 15.1–30 SOL (1%). Within a band all ticks are equally likely. Referral boosts are added separately.
- Place each opening bid uniformly in the first 90% of the auction. If the final maximum exceeds 0.1 SOL, there is a 25% chance of one raise. In that case draw the opening amount uniformly below the final maximum, then choose a later second uniformly before close for the raise.
- The first rival joins directly. Each later rival has a 35% chance of joining via a uniformly selected earlier rival and one of that rival's already active eggs, also chosen uniformly. All that newcomer's submissions support the selected egg. Human referrals continue to use explicit links.
- Each rival prefunds its planned maxima plus all submission fees in LiteSVM. No funds leave the simulation. The rehearsal figures are synthetic assumptions and can be changed in `rivals.cjs`.

## Referral links and prizes

Run `KOMODO_AUCTION_PORT=4207 npm --prefix auction run example` instead of the start command for a completed example with eight submissions. It prints the sample URL. The four players, tournament standings and clock advance are simulated. The same server also supports new rooms.

Each bid confirmation and each previously bid egg has a **Copy referral link** button. Open the link in another browser profile on the same Mac. Attribution is fixed at first join to that room. All accepted bids and raises by that newcomer add 0.025 SOL to the inviter’s selected egg, even if the newcomer bids elsewhere. A raise keeps the original link. Duplicate requests, invalid bids and signups alone generate no credits.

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

Bids use tenths of SOL. Ranking uses 0.025 SOL units. The contract splits the fee in lamports so even a 0.0125 SOL share is exact. Daily snapshots show the submission contributions. Settlement adds the seat contributions and losing credits to the final prize.

After 30 days the host can attest the top three distinct winning wallets once. The contract enforces eligibility and a 70% / 25% / 5% split in integer lamports. The example uses a disposable developer wallet and simulated standings. The live standings service is not wired in. With fewer than three distinct winning wallets the prize stays held. Define that contingency, integrate the competition results and review custody before deployment.

## Results and optional X profile

After settlement each awarded card shows the winning wallet and its starting SOL balance after the seat fee. Open the card to copy the full address. Everyone in the room sees the same winners. Only the bidder sees their own receipt. A winner can draft a post on X without linking their account. The draft includes the egg name and simulated starting balance, and omits the address and bid.

The first bid confirmation offers an optional X connection. The same control stays above the eggs until close. Connecting opts into public attribution for every egg won in that room. Disconnect before close to withdraw consent. Losing profiles stay private. The rehearsal keeps the handle in memory and discards the access token after fetching the profile.

To enable live sign-in, configure an [X OAuth 2.0 Web App](https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token) for read access. Register exactly `http://127.0.0.1:4207/auth/x/callback` and use the same host and port for the auction. Put `X_CLIENT_ID` and `X_CLIENT_SECRET` in the repository root's ignored `.env`, then restart the server. The [profile endpoint](https://docs.x.com/fundamentals/authentication/guides/v2-authentication-mapping) uses `tweet.read` and `users.read`. No posting or refresh permission is requested. Without credentials the prompt explains that sign-in is unavailable and bidding continues normally.

## Devnet verification

```sh
npm --prefix auction run devnet
npm --prefix auction run preflight
```

The first command builds fresh synthetic proofs and runs unsigned simulations against the native proof verifier on Solana devnet. It includes the aggregate from a local three-wallet auction and a tampered negative control. The configured payer is a placeholder for signature-disabled simulation. The second command checks the proposed auction address, project operator balance, and estimated deployment reserve. Override the public fee payer with the KOMODO_AUCTION_PAYER environment variable. The reserve estimate assumes [loader v3 buffer reuse](https://github.com/anza-xyz/agave/blob/master/programs/bpf_loader/src/lib.rs#L318-L324) and no program growth allowance. Neither command signs or broadcasts.

The auction binary has been built and tested locally. The web service still uses LiteSVM. Deployment, wallet transaction signing, a persistent reader and a devnet settlement service remain separate work. Keep test funds on devnet. See [privacy and custody](PRIVACY.md) before any network testing.
