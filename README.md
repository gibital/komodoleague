# Komodo League

**[Play a guided season](https://komodoleague.com/demo)** · **[Watch the demo on YouTube](https://www.youtube.com/watch?v=aHQxVxbM1OQ)** · [How to play](#your-first-season) · [Challenge rules](#challenge-rules) · [Setup](#local-setup)

Win one of 30 eggs at a blind auction. Choose a portfolio, hatch your Komodo and compete for the highest **percentage return over 30 trading days**. Your Komodo grows every hour, and your portfolio’s performance changes how fast it matures.

**No signup, wallet connection or deposit required.** All SOL in the demo is simulated. The demo supplies a practice wallet and simulated rivals. You control the clock, so you can play a season in minutes.

To use your own public address, choose **Connect wallet** before your first bid. The demo asks you to sign a login message only. If you win, your address appears in the results. You can reconnect from the same browser to manage your seats.

| Pick an egg in the clearing | Meet Pumice in his habitat |
| :---: | :---: |
| [![Pumice selected in the jungle auction with a 50 SOL practice bid](docs/gameplay/auction.jpg)](https://komodoleague.com/demo) | [![Pumice at 70% growth on the Black Headland coast](docs/gameplay/pumice.jpg)](docs/gameplay/pumice.jpg) |

## Your first season

Follow the guide at the top of the page. The clock pauses between moves.

1. **Win an egg.** Pick any egg in the clearing or select **Surprise me** to preview a random one. You can shuffle again before bidding. Keep the suggested **50 SOL**. Select **Review bid** → **Seal 50.0 SOL bid**, then **Close bidding** → **Close and settle**. Settlement can take about a minute. If you bid less and lost, select **Play again**.

2. **Choose your coins.** Check your starting balance. In the single-egg demo the **Starter** mix allocates 50% to SOL, 30% to USDC and 20% to SKR. Try **9 coins** or **Full set** for a 30-coin mix if your balance allows it. Select an empty slot to pick a market, or a coin name to see its CoinGecko data. Use **Detailed market table** to star coins for your watchlist. To open **Allocation**, select a filled slot or tap a coin in the list beneath the Halo on mobile. Use **Lock** to keep a percentage fixed across edits and presets. Keep two coins unlocked to rebalance.

3. **Vote and hatch.** Choose **Review & hatch**. Check your mix and move the slider to vote on the league’s leverage limit, or leave the vote unchecked to abstain. **Lock mix & hatch** saves your allocation, reveals the result and opens your habitat. With multiple winning eggs, save each edited portfolio separately before revealing the vote and hatching together. Your coin list is now fixed for 30 trading days.

   On a WebGL device, **First Breath** shows your egg breaking open in its habitat. Skip or replay it at any time from the habitat. Save the **Birth record** PNG before the season expires to keep your hatchling, starting balance and original allocation.

4. **Set a strategy.** Select **Choose strategy** → **Build SOL daily** → **Activate rule**. This buys SOL with 10% of your available USDC once a day for up to seven purchases. You can also trade manually under **Trade** → **Spot**.

5. **Watch the race.** Select **Advance 7 days**. Check **Trade** → **Activity** for purchases and **My habitat** for growth. Advance another week, then open **3D clearing** to explore Riverbend. Drag or use the arrow keys to fly over the valley. On touchscreens, swipe with two fingers to fly and pinch to zoom. Scrolling moves the page. Use **+** and **−** for zoom or **View all** to see the entire field. Tap a Komodo to pin its rank, return and growth. Choose **Follow** to track it along the bank and **Back** to return to your camera position. **Names** helps you find another competitor. **Inspect in 3D** opens its habitat, current vault holdings and five most recent trades. Komodos roam on their own. Holdings and executed trades become visible at hatch. Trading rules stay private.

6. **Settle the competition.** Select **Finish season** → **Finish simulation**. This runs every remaining hour, closes open perpetual positions and ends trading. On the podium, open **View NFT portrait & receipt** for each winner. Choose **Save portrait** to download the artwork. Your result below the podium shows your best seat’s rank and return. Select **View my rank** to jump to it in the standings.

[![The 3D clearing showing all 30 competitors and the selected Komodo’s rank, return and growth](docs/gameplay/clearing.jpg)](docs/gameplay/clearing.jpg)

**Try a second run.** Select **Play again** to face fresh rival portfolios and strategies. The guided auction keeps the suggested 50 SOL bid reliable. Each season independently draws a 30-day market window when the history archive is available. Dates and winners can repeat.

> **Save your portraits.** Practice seasons expire after two hours and can disappear on a server restart.

## Challenge rules

### What does a seat cost?

Each egg is a separate trading seat. Bids start at 0.1 SOL and rise in 0.1 SOL steps. Other players cannot see your maximum or your rank while bidding is open. You can raise a sealed bid, but you cannot reduce or withdraw it. The highest bid wins after adding any referral credits. A tie goes to whoever reached that amount first.

The seat fee is the runner-up’s bid plus 0.1 SOL, or 0.1 SOL if nobody else bid. Your winning bid minus the seat fee becomes your trading balance. **A less contested egg can leave you more to trade.**

| Your winning bid | Runner-up | Seat fee | You start with |
| ---: | ---: | ---: | ---: |
| 10 SOL | 6 SOL | 6.1 SOL | **3.9 SOL** |
| 10 SOL | 2 SOL | 2.1 SOL | **7.9 SOL** |
| 1.1 SOL | 1 SOL | 0.1 SOL | **1 SOL** |

The seat fee is capped so you keep at least 1 SOL to trade, or your whole bid if it is smaller. Each submission, including a raise, costs an extra **0.1 SOL**. If you lose, you get your bid back and pay only the submission fees. [How referral credits work](auction/README.md#referral-links-and-prizes)

### What can you change during the season?

- **Coins.** All winners share a three-day selection window. Choose up to 30 coins, including SOL and USDC. Each needs at least 1% of the portfolio and at least one simulated dollar. After hatching you can trade within that list.
- **Leverage.** Each winning egg gets one vote during the first two days. Choose **Spot only** (0) to disable perpetuals or any whole number from 1× to 100× to cap them. The middle vote sets the cap, using the lower middle for an even count. Abstentions are excluded. The default is 10× if everyone abstains. The cap applies to simulated SOL perpetuals under **Trade** → **Perpetuals**.
- **Trading strategy.** Add or cancel automated spot rules during trading. Use **+1h**, **+1 day** or **+7 days** to see what happens. Fast-forward evaluates every intervening hour.

### How do growth and scoring differ?

If your portfolio stays flat, your Komodo reaches the juvenile stage on day 15 and adulthood on day 30. Sustained gains speed growth and can take a Komodo beyond its adult size. Losses slow growth without reversing it.

The leaderboard ranks **percentage return** at hour 720. A portfolio that grows from 100 to 120 USDC (+20%) beats one that grows from 1,000 to 1,100 USDC (+10%). If a wallet wins several eggs, only its best seat qualifies for a prize. The lower egg number breaks an exact tie for awards.

The prize pool receives 0.05 SOL per submission, half of each seat fee and any referral credits on losing bids. The top three distinct wallets split the pool with **70% for first place, 25% for second and 5% for third**. Each winner also receives a Metaplex Core NFT of their Komodo’s final form. All payouts and NFTs stay inside the simulation and have no cash value.

## How CoinGecko API is used

The [market screener](auction/coins.cjs) matches Solana mint addresses from `/coins/list` with prices, market caps and seven-day price histories from `/coins/markets`. It checks token reserves and 24-hour volume through `/onchain/networks/solana/tokens/multi/{addresses}`. Tokens must also pass [two-way Jupiter route checks](auction/check-coins.cjs).

Open **Markets** and select a coin to inspect its chart. The [historical replay](auction/history.cjs) draws a common 720-hour period from CoinGecko’s [historical chart endpoint](https://docs.coingecko.com/reference/coins-id-market-chart-range). Research shows the week leading up to the opening. Eligible coins come from the current route screen. All players get the same hourly prices in USDC. Fills, fees, liquidity and perpetuals are simulated. The replay date appears alongside the SOL rate. Offline seasons without history use labeled simulated prices.

Market research powered by [CoinGecko API](https://www.coingecko.com/en/api/).

## How Solana is used

Two Anchor programs run inside LiteSVM, a local Solana simulator. The [auction program](programs/komodo-auction/src/lib.rs) checks encrypted bids with Solana’s native proof verifier, holds escrow and splits the prizes. The [vault program](programs/komodo-vault/src/lib.rs) restricts spot swaps to the coins picked for each seat. The [season coordinator](auction/standings.cjs) calculates returns and the [trophy service](auction/trophies.cjs) mints and verifies Metaplex Core assets in the same simulation.

The public game still runs in simulation. No real funds move and no public-chain NFT is issued. The [privacy notes](auction/PRIVACY.md) explain the operator’s role, the separate Arcium prototype and the proposed use of Helius Privacy Rings.

Both programs are also deployed on **Solana devnet** for separate integration tests. View the [auction](https://explorer.solana.com/address/CfXbf8MSHd2NwUsfgEfvX3nvDdCVQZimF2yBP6kdfmZj?cluster=devnet) and [vault](https://explorer.solana.com/address/8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS?cluster=devnet) or follow the [read-only verification steps](auction/README.md#devnet-verification).

## What we built from 1 December 2026 onward

The [first commit](https://github.com/gibital/komodoleague/commit/5105e96d1955d85e4fb4b87b7efab53e5d5bb9cd) on 2 December covered an Expo paper-trading prototype. During the hackathon we built the browser competition, including the sealed auction, market screener, per-egg vaults, automated trading, simulated perpetuals and final awards. We also built 30 individual 3D Komodos, each with three age models blended using an [hourly growth curve](mobile/src/stageProgress.ts), and a shared spectator clearing.

## Local setup

[Play the hosted demo](https://komodoleague.com/demo) without installing anything. To run your own copy on macOS or Linux, install Git, Node.js 24 with npm, Python 3.12–3.14 with venv, ImageMagick 7, Rust with rustup and the Solana CLI with `cargo build-sbf`. The initial setup needs internet access to download dependencies and verified program fixtures.

```sh
git clone https://github.com/gibital/komodoleague.git
cd komodoleague
cp -n .env.example .env
npm ci --prefix tests/vault
npm ci --prefix auction
npm ci --prefix mobile
npm ci --prefix tools/mesh-lab
npm ci --prefix tools/winner-render
rustup target add wasm32-wasip1
npm --prefix auction run build
npm --prefix auction run mpc:setup
npm --prefix auction run fixtures
npm --prefix auction start
```

Open [the local guided season](http://127.0.0.1:4207/demo) once the server starts. The first launch builds the 3D models from the included rigs. Run `npm --prefix auction test` to check the auction and season logic.

**Optional market refresh.** The local game starts with a practice list if no snapshot exists. To populate the market charts, set `COINGECKO_API_KEY` and `COINGECKO_API_TIER` (`demo` or `pro`) in the ignored root `.env` using [the example](.env.example). From the repository root run `npm --prefix auction run coins`, then `npm --prefix auction run history`. To include an earlier 89 days, also run `npm --prefix auction run history -- --extend`. Optionally run `npm --prefix auction run equities` last to include six Solana xStocks in simulated historical seasons. Restart the server and start a new season. This uses API credits and checks Jupiter routes. Keep credentials on the server.

[Detailed setup and tests](auction/README.md) · [Earlier Expo prototype notes](https://github.com/gibital/komodoleague/blob/3d54eb0382c6292b47c8a37e17d7ed6f5bf1e534/README.md#earlier-mobile-prototype)
