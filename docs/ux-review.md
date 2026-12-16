# Komodo League UX review

I walked through a new guided season from the clearing to the podium in Chromium. I checked 14 screens at 320, 390 and 1440 CSS pixels, including a saved portfolio edit and reset, an automated SOL purchase rule, spectator zoom and inspection. None of the 42 page measurements showed horizontal page overflow. The detailed market table scrolls inside its panel. These checks cover the simulated web flow. Real wallet signing, physical phones and screen readers still need separate testing.

## Changes in this pass

- Header, guide, auction headings, list, league navigation, Halo, account panels, arena readout and medal cards share a 4% viewport gutter bounded between 16 and 80 pixels. The environments and ceremony keep their full width. The egg and winners remain centered within their own compositions.
- The guided action owns vote reveal and hatching. The leverage shortcut disappears after reveal. Unsaved edits return the player to allocation review. The active seat supplies the name on the hatch action.
- Guided timers explain when voting ends and when the clock advances. The redundant footer action to close bidding is gone. The quick finish button steps aside when the guide offers settlement.
- The trading vault opens on trading controls. The full habitat and its repeated balances no longer push the ticket down the page. The habitat keeps its own tab.
- Replay dates, CoinGecko credit, USD research and the historical SOL/USDC rate distinguish replays from offline practice. Returns that round to zero no longer show a minus sign.
- Riverbend finishes blending to a walk before moving the animal. In individual habitats the last fraction of a step slows with the feet and stops as the gait fades.

## Remaining opportunities in priority order

| Priority | Where | Observation and suggested change |
| --- | --- | --- |
| High | Guided header on mobile | After a save or vote the next action can be more than a screen above the player. Move the same primary action into a sticky bottom bar on narrow screens. Keep it above the safe area and out of the way of numeric keyboards. |
| High | Portfolio | The initial equal split differs from the 50/30/20 starter shortcut. Preview the target percentages on the shortcut so a one-click save never surprises the player. |
| High | Allocation and vote | The editor, vote panel and guide occupy different scroll positions. Pin a compact saved or unsaved summary with the selected egg and confirmed cap near the primary action. Mark the vote as optional before reveal. |
| High | Trading | The cream ticket breaks the dark scene and competes with the creature card. Use the Halo panel palette and reserve the brightest color for the active trade action. Put balances under the portrait on desktop to use the empty column below it. |
| High | Trading and time | A player can skip a week before activating a rule. Show “No active rules” or the proposed next order and next check hour beside fast-forward. Keep manual play available. |
| High | Spectator view | A sticky readout can cover the lower river when the page is partly scrolled. Reserve space for it below the frame. Keep the selected animal inside the unobscured area at every zoom. |
| High | Final results | A long leaderboard follows the podium. Surface the player's rank, return and distance from third place beside the awards, with a jump to their card. Make the existence of the NFT portrait clear before expanding its receipt. |
| Medium | Auction | “My bids” appears in the account bar and as a filter. Call the filter “Bid on” and keep “My bids” for receipts. The prize total appears twice on the empty clearing. Use the side panel for egg selection help and the full-width summary for prize details. |
| Medium | Bidding | The sealed-bid panel and the guide both offer a path to settlement. Keep the contextual close action on mobile where the guide is far away. Suppress the duplicate when both are visible. |
| Medium | Halo on small phones | Thirty slots constrain the ticker and hit area. Keep the ring as a selection map and offer full-size targets in a visible selected-coins list. Use a larger touch target for remove, undo and redo. |
| Medium | Market data | Expanded columns are buried under filters and require sideways scrolling. Place a compact/detail switch by the table heading, keep coin and pick visible and label the 24h volume as global. Make the watchlist easier to discover. |
| Medium | Perpetuals | Historical play offers a single SOL contract in a selector. Render it as a label when there is only one choice. Place the cap, liquidation condition and estimated costs beside the confirmation. |
| Medium | Activity | The log uses rule numbers and hours. Add token quantities, execution price, day and an explanation for skipped orders. Separate fills from rule edits. |
| Medium | Habitat | Growth and return appear in multiple panels. Keep one compact performance strip and turn the extra line into the last growth change. Show a preview during the initial model load. |
| Medium | Standings | Thirty large cards make comparison slow on phones. Add a compact rank list and a shortcut to the connected player's seats. Keep the visual grid as a choice. |
| Medium | Navigation | The reset strip moves above or below the league depending on the tab. Put restart in a stable season menu. Keep season day, replay date and the active egg in a consistent order. |
| Lower | Labels and formatting | Standardize “Trade” and “Trading vault”, “Start trading” and “Hatch”, and “New auction” and “Play again” by action. Display compact coin amounts by default with exact quantities on demand. |
| Lower | Secondary information | Rival counts, payout arithmetic, cap results and practice disclosures repeat below several views. Group the detailed breakdown in season information while keeping a short simulation label and prize amount visible. |
| Lower | Accessibility and device checks | Check the ring's keyboard order, focus return after confirmation, screen reader names for locked coins and rank changes, and text zoom. Test Safari safe areas and minimum touch sizes on real devices. |
