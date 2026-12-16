# Komodo League

**[Play a guided season](https://komodoleague.com/demo)** · [How to play](#your-first-season) · [Challenge rules](#challenge-rules) · [Run locally](auction/README.md#run-the-rehearsal)

Win one of 30 eggs at a blind auction. Choose a portfolio, hatch your Komodo and compete for the highest **percentage return over 30 trading days**. Your Komodo grows every hour, and your portfolio’s performance changes how fast it matures.

**No signup, wallet connection or deposit required.** All SOL in the demo is simulated. The demo supplies a practice wallet and simulated rivals. You control the clock, so you can play a season in minutes.

| Pick an egg in the clearing | Meet Pumice in his habitat |
| :---: | :---: |
| [![Pumice selected in the jungle auction with a 50 SOL practice bid](docs/gameplay/auction.jpg)](https://komodoleague.com/demo) | [![Pumice at 70% growth on the Black Headland coast](docs/gameplay/pumice.jpg)](docs/gameplay/pumice.jpg) |

## Your first season

Follow the guide at the top of the page. The clock pauses between moves.

1. **Win Pumice.** Choose **Pick Pumice** and keep the suggested **50 SOL**. Select **Review bid** → **Seal 50.0 SOL bid**, then **Close bidding** → **Close and settle**. Settlement can take about a minute. If you bid less and lost, select **New auction**.

2. **Choose your coins.** Check your starting balance. **Save starter mix** allocates 50% to SOL, 30% to USDC and 20% to SKR. To build your own mix, compare liquidity and volatility, adjust the weights to 100% and select **Save portfolio**.

3. **Vote and hatch.** Vote on the league’s leverage limit or abstain. Select **Reveal vote** → **Close voting and reveal**. Check your saved allocation one last time, then select **Hatch Pumice** → **Lock portfolios and hatch**. Your coin list is now fixed for 30 trading days.

4. **Set a strategy.** Select **Choose strategy** → **Build SOL daily** → **Activate rule**. This buys SOL with 10% of your available USDC once a day for up to seven purchases. You can also trade manually under **Trade** → **Spot**.

5. **Watch the race.** Select **Advance 7 days**. Check **Trade** → **Activity** for purchases and **My habitat** for growth. Advance another week, then open **3D clearing** and tap a Komodo to compare its rank and return with yours.

6. **Settle the competition.** Select **Finish season** → **Finish simulation**. This runs every remaining hour, closes open perpetual positions and ends trading. On the podium, open **Inspect NFT & receipt** for each winner. Choose **Save portrait** to download the artwork.

[![The 3D clearing showing all 30 competitors and the selected Komodo’s rank, return and growth](docs/gameplay/clearing.jpg)](docs/gameplay/clearing.jpg)

**Try a second run.** Select **Play again**, keep the same egg and starting mix, and try **Buy a dip** instead of daily purchases. The guided season repeats the same rival field and price path, so you can compare strategies.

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
- **Leverage.** Each winning egg gets one vote during the first two days. The choices are 2×, 5×, 10×, 25× and 50×. The middle vote sets the cap, using the lower middle for an even count. Abstentions are excluded. The default is 10× if everyone abstains. The cap applies to simulated SOL perpetuals under **Trade** → **Perpetuals**.
- **Trading strategy.** Add or cancel automated spot rules during trading. Use **+1h**, **+1 day** or **+7 days** to see what happens. Fast-forward evaluates every intervening hour.

### How do growth and scoring differ?

If your portfolio stays flat, your Komodo reaches the juvenile stage on day 15 and adulthood on day 30. Sustained gains speed growth and can take a Komodo beyond its adult size. Losses slow growth without reversing it.

The leaderboard ranks **percentage return** at hour 720. A portfolio that grows from 100 to 120 USDC (+20%) beats one that grows from 1,000 to 1,100 USDC (+10%). If a wallet wins several eggs, only its best seat qualifies for a prize. The lower egg number breaks an exact tie for awards.

The prize pool receives 0.05 SOL per submission, half of each seat fee and any referral credits on losing bids. The top three distinct wallets split the pool with **70% for first place, 25% for second and 5% for third**. Each winner also receives a Metaplex Core NFT of their Komodo’s final form. All payouts and NFTs stay inside the simulation and have no cash value.

## How the demo works

- **CoinGecko** supplies the market snapshot for coin selection. We screen Solana tokens for liquidity, volume and price history, then check Jupiter routes. The accelerated competition uses simulated hourly prices.
- **Solana** powers the auction and trading vaults through two Anchor programs running in LiteSVM, a Solana simulator. Native zero-knowledge proofs verify encrypted bids. The [privacy notes](auction/PRIVACY.md) cover the operator’s role and separate research on Arcium and Helius Privacy Rings.
- **3D evolution** blends each Komodo’s hatchling, juvenile and adult models using its [hourly performance history](auction/standings.cjs) and [growth curve](mobile/src/stageProgress.ts).

[Local setup and tests](auction/README.md) · [Auction program](programs/komodo-auction/src/lib.rs) · [Vault program](programs/komodo-vault/src/lib.rs) · [Earlier Expo prototype notes](https://github.com/gibital/komodoleague/blob/3d54eb0382c6292b47c8a37e17d7ed6f5bf1e534/README.md#earlier-mobile-prototype)
