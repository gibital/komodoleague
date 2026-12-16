# Komodo League UX review

I walked through a new guided season from the clearing to the podium in Chromium. I checked 14 screens at 320, 390 and 1440 CSS pixels, including a saved portfolio edit and reset, an automated SOL purchase rule, spectator zoom and inspection. None of the 42 page measurements showed horizontal page overflow. The detailed market table scrolls inside its panel. These checks cover the simulated web flow. Real wallet signing, physical phones and screen readers still need separate testing.

## Changes in this pass

- Header, guide, auction headings, list, league navigation, Halo, account panels, arena readout and medal cards share a 4% viewport gutter bounded between 16 and 80 pixels. The environments and ceremony keep their full width. The egg and winners remain centered within their own compositions.
- The guided action owns vote reveal and hatching. The leverage shortcut disappears after reveal. Unsaved edits return the player to allocation review. The active seat supplies the name on the hatch action.
- Guided timers explain when voting ends and when the clock advances. The redundant footer action to close bidding is gone. The quick finish button steps aside when the guide offers settlement.
- The trading vault opens on trading controls. The full habitat and its repeated balances no longer push the ticket down the page. The habitat keeps its own tab.
- Replay dates, CoinGecko credit, USD research and the historical SOL/USDC rate distinguish replays from offline practice. Returns that round to zero no longer show a minus sign.
- Riverbend finishes blending to a walk before moving the animal. In individual habitats the last fraction of a step slows with the feet and stops as the gait fades.

## Follow-up implementation

- **Season and auction.** The season strip keeps the clock, historical date and active egg together. Season info holds restart, practice details, payout math, rival counts and the final vote result. During bidding, Bid on filters the catalogue and My bids opens receipts. One guided action closes bidding.
- **Guided steps.** On phones the next action sits above the bottom safe area. Text entry hides it. The adjacent summary shows the actual starter weights, selected egg, edit state and optional vote or confirmed leverage cap. The guide returns focus after reveal. Hatching takes the player to their habitat.
- **Halo and markets.** Arrow keys traverse the inner ring clockwise and then the outer ring. Home and End jump to the first and last enabled slots. Selected coins have larger targets under the ring on phones. Watchlist and table detail sit above the markets. Coin and Pick stay in view while scrolling. Historical volume is explicitly global.
- **Trading.** Balances appear below the portrait on desktop and after trade controls on mobile. Expand Exact quantities to see full precision. Fast forward shows the next scheduled rule check or manual mode. The single replay contract appears as text. The perpetual preview estimates round-trip and hourly costs. Activity separates the five recent fills from strategy and position events. Spot fills include both quantities and the effective exchange rate.
- **Spectating.** The clearing readout sits below the frame. The habitat uses a stage portrait during loading. Growth change is the difference between the last two hourly observations, including after a week-long jump.
- **Standings and awards.** Compact list mode is the phone default. Players can switch to cards, jump to owned seats and see their best result beside the podium. Bronze comparisons use the third eligible wallet. An NFT portrait link appears on each minted award.

## Verification

The follow-up walkthrough covered the same 42 page measurements and a fresh auction through the podium. The checks included the keyboard path through Halo, editing from the selected coin list, starring and filtering a coin, the first scheduled order, effective fill rates and the jump from the podium to the player's card. A separate Chromium touch simulation at 390 × 810 exercised the guided actions from bidding to activating a rule and advancing one week. The standings also fit at 125% root text size.

## Validation still needed

Check the on-screen keyboard, safe-area handling and text scaling in Safari on a physical iPhone. Test VoiceOver navigation and announcements for rank changes, allocation locks and confirmation dialogs. Test a real wallet connection separately from the simulated walkthrough.
