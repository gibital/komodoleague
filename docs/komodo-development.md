# How a Komodo develops

[Round two](../fixtures/league/README.md) documents the current practice rules, arena posture and measured rarity. The original review below describes the first version.

[Original 30 portfolio journals](../fixtures/strategies/README.md)

A creature has a stable identity, a changing body and a memory of its achievements. Hour zero shows the same hatchling. Each saved observation updates the next appearance from the history available at that point. In practice a trade at hour 12 first affects the observation at hour 13. The 30-day practice game saves hours 0 through 719. A tournament can also have a separate closing valuation.

## What moves the body

| Input | Calculation | Visible effect |
|---|---|---|
| Age | Elapsed fraction of the round | Maturation, emergence of inherited traits, increasing influence of portfolio and market signals |
| Total return | Portfolio value relative to its opening value, including fees | Body depth, limb mass, pigment, crest, posture and size |
| Sustained performance | Each observation moves the long-term response 1/24 of the way toward a bounded return signal | Bulk, upper limbs, shoulder width, head carriage and the size of the animal in the game world |
| Exceptional gains | A second, slowly changing signal begins above three times the opening value | Further growth beyond the ordinary fourfold range. The camera pulls back, so on-screen length understates the difference |
| Last hour | Change between consecutive observations | Neck pitch, counterbalancing tail, short-term size response and ornament intensity |
| Last six hours | Value change over six uninterrupted intervals | Height and fullness around the hips |
| Last day | Return, gains and losses within 24 uninterrupted intervals | Chest and tongue development |
| Volatility | Average absolute percentage change per observed interval | Shoulder-to-hip proportions, scale relief, tail length and dorsal growth |
| Maximum drawdown | Deepest decline from an earlier portfolio peak | Skin texture and rosette markings |
| Current drawdown and recovery | Path down from a peak and back to it | Throat folds and flush |
| Consecutive gains | Number of positive hourly changes in succession | Foreclaw growth |
| Holdings | Two value-weighted signatures for body and hide, recalculated from held assets | Jaw depth, frame, tail length and curl, dorsal and flank pigment, hue and skin pattern |
| Market breadth | Share of tracked non-cash tokens above their opening price | Leg mass, stance, throat, hue, sheen and several earned traits |
| Dispersion | Spread of tracked token returns around their mean | Dorsal ridge, banding and claw intensity |
| Relative standing | Percentile among entries in a paper bracket with peers | Head shape, proportions, tail, hue and sheen. Offline practice supplies no peer rank |
| Identity | Stable per-entry values, revealed as the creature matures | Pattern placement, iris, scale color, face, frame, snout and inherited proportions |

Practice tracks Ember and Tide. The paper service uses selected non-USDC tokens when it has adequate data. Neither is a measure of the entire Solana market. An optional network buy-share signal exists in the underlying formula but is absent from this review. No direct score is given for the number of trades. Trades matter through balances, fees, holdings and subsequent returns.

## Six features with a memory

An unlock remains in the history even if performance reverses. The strength moves toward a new target at each valid observation. A gap interrupts qualifying streaks. The percentages in the last column describe how much of the remaining distance to the target is covered in one update.

| Feature | First qualifying event | Subsequent intensity |
|---|---|---|
| Amber chest scales | Gain **more than 10%** over 24 consecutive hours | Age, daily gain, hourly momentum and breadth, 25% |
| Foreclaws | 12 strictly positive hours in a row | Age, streak, hourly move and dispersion, 22% |
| Throat fan | Recover to the prior peak after a drawdown of at least 10% | Age, recovery, latest move and breadth, 24% with a minimum strength |
| Tail bands | Over six hours, never fall below the starting value of that window while breadth stays at or below 25% | Age, narrow market and momentum, 25% |
| Dorsal sail | Stay at or above twice the opening value for 48 continuous hours | Age, overall performance and momentum, 18% |
| Forked tongue | Gain **more than 2%** in 24 hours with at least four gains of 0.5% or more and four losses of 0.5% or more | Age, hourly momentum and daily gain, 20% |

For example, a single 24-hour gain of 11% can start chest growth. A later loss fades the scales without erasing the achievement. The normal dorsal ridge and the earned sail are separate.

## 25 additional continuous traits in the practice preview

The following are visual responses, grouped by anatomy. Several share a driver, so they can appear together. They do not add 25 separate achievements. Their effects are easiest to see in the larger replays. The current practice renderer adds these to the shared illustration. Previously saved tournament renderer versions retain their original appearance.

| Region | Five changes | Main influences |
|---|---|---|
| Crown | Leading point height, rear fan height, backward sweep, gold tint, surface fluting | Sustained size, earned sail and chest signals, crest, inherited marks, pigment and scale relief |
| Face | Snout extension, nasal bridge height, chin depth, cheek fullness, brow ridge | Gains, build, pigment, claws, chest scales and identity |
| Eyes and temples | Socket shadow, iris brightness, brow edging, temple streak, tear stripe | Losses deepen shadows, gains strengthen iris color, identity and markings set accents |
| Muzzle and teeth | Nasal blaze, nostril shading, lip edge, exposed tooth row, canine length | Pigment, growth, foreclaws, tongue and relief |
| Scales | Jaw studs, neck collar, neck bars, cheek flecks, weathering | Chest and throat growth, skin pattern, gains and losses |

The crest grows from the outline of the head. Its main signal combines 69% of a size response that rises between 1× and 4×, 20% of the earned sail strength and 11% of the chest strength. The points can recede if performance deteriorates. The appearance controls are bounded, so exceptional winners can converge visually. Breathing, interpolation, playback speed and camera zoom are display effects.

[Practice accounting](../mobile/src/offlinePaperGame.ts) · [Performance and size](../mobile/src/archivedPresentation/earnedV1/portfolioStature.ts) · [Earned features](../mobile/src/archivedPresentation/earnedV1/portfolioFormHistory.ts) · [Facial controls](../mobile/src/royalFace.ts)

### League Arena preview in paper rounds

The optional Arena preview reads an owner’s verified consecutive hourly balances. It values both sets of holdings at the second snapshot’s prices and rounds weights to basis points. A rotation requires increases and decreases in both quantity and weight among non-USDC tokens. Cash movement uses the change in USDC weight when its quantity changed. An opening allocation earns nothing. A later trade can count at hour one.

The preview uses these changes for Split lightning (95 points rotated), Obsidian talons (70 points into cash after a 42% drawdown) and Ember fan (90 points out of cash after 72 unchanged hours). An unavailable price for a sold asset interrupts the hold. A missing observation interrupts consecutive streaks. The preview cannot distinguish trades that cancel out between snapshots, or movements too small to change rounded weights. Older services omit the decision series and hide the three traits. The archived round appearance, recorded JSON export and standings remain unchanged.
