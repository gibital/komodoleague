# Komodo League creature design record

The [Arena painting](../../mobile/assets/komodo-arena-concept.png) sets the visual standard. Keep the alert amber eye, shaded brow, high shoulders and tapered waist. Broad and lean animals should both look capable of carrying their own weight. The strongest of the old 30 renders, number 29, still scored only 3.5/10 with the project owner. It is a useful warning about posture, limb separation and silhouette.

## Records to preserve

- The [design scorecard](traits.md) records the 25 original facial controls, the 25 finalists from 100 proposals, their suggested causes and the rejected alternatives. The scores estimate design potential. Grade the actual renders again against the painting at phone size. Beauty carries 50%, readability 20%, anatomical fit 20% and expression of a decision 10%. Require both beauty and weighted score to reach 8/10.
- The [first growth model](../komodo-development.md) records the original six achievements and 25 continuous controls. Keep its historic rules separate from the eight League triggers below.
- The [two sets of journals](../../fixtures/strategies/README.md) and [random draw](../../fixtures/league/README.md) preserve strategies, outcomes and unlock times. The [hatchling references](hatchlings/README.md) preserve the distinct viewpoints and habitats of Pumice, Fresco and Mosaic.
- The [hourly replay test](../../mobile/src/leagueSkin.test.mjs) verifies the 720 observations and the effect of taking over at hour 72. [Sentinel](../mesh-research.md) is the rigged model under evaluation.

## What changes at each hour

Keep three influences separate. Identity determines inherited proportions, markings, pose and habitat. Elapsed time matures even a flat portfolio. Decisions and outcomes affect the build, posture and earned features. Compare several identities on one journal, then one identity on several journals, to check each influence independently.

Replay hours 0 through 719 in order. Retain the signals at each observation so scrubbing and replaying the same history reproduce the same animal. Keep breathing, walking and tail motion independent of trading time. Never fill an observation gap with a fabricated win or a completed streak.

The [League form calculation](../../mobile/src/leagueFormHistory.ts) remembers net reallocation activity with a six-day decay. Its portrait stance follows sustained size across eight observations with hysteresis. Preserve this separation of fast and slow changes. An exceptional hour can affect a visible detail immediately while a sustained run reshapes the frame.

## Earned features

The [rules and intensity functions](../../mobile/src/decisionTraits.ts) use actual changes in allocation measured at a common price. Opening allocations and passive price drift cannot count as a rotation. Record the first eligible hour permanently. Each subsequent observation closes 24% of the distance to the new intensity target, or 85% for Dawn mask. An unearned feature stays absent.

| Feature | Qualifying event | What should remain visible | Runs out of 10,000 |
|---|---|---|---:|
| Jade mantle | Recover a peak after a drawdown of at least 45% | Overlapping chest and shoulder plates that follow the scales | 217 |
| Obsidian talons | Shift at least 70 percentage points into cash while at least 42% below peak | Strong roots, curved tips, dark horn and a warm edge | 217 |
| Ember fan | After 72 hours without reallocating, shift at least 90 points out of cash | Overlapping throat folds opening from the neck | 280 |
| Ash rings | Lose at least 30% in 24 hours and finish at least 45% below peak | Broken, irregular pigment bands along the tapered tail | 223 |
| Sun sail | Hold at least 3× opening value for 24 full hours | Shoulder ridge with smaller flanking rows and a low rear taper | 168 |
| Split lightning | Rotate at least 95 points between non-cash tokens in one hour | Curved fork emerging from behind the lip | 200 |
| Solar crown | Reach 12× opening value | Swept scutes following the skull and brow | 1 |
| Dawn mask | Recover a peak after a drawdown of at least 53% | Irregular facial contrast around a readable eye | 1 |

The [saved sweep](../../fixtures/league/population.json) used one synthetic market and 10,000 strategies. Of 1,057 portfolios earning at least one feature, 571 finished down. These are observed frequencies per run. Recheck on other markets before treating the 1–3% range and one-in-10,000 outcomes as reliable. A deep recovery can earn both the mask and mantle.

## What to carry into 3D

| Area | Keep | Check on the moving model |
|---|---|---|
| Growth | Larger head relative to the body at hatch, then longer neck, spine and tail. A winner lifts the front more than the hips. | Compare at fixed camera distance and again at matched body length. Strong animals need longer supporting limbs, a clear waist and space under the chest. |
| Anatomy | Four independent feet and a tail with a distinct root. Preserve shoulder, wrist and haunch strength as size changes. | Inspect side, underside and three-quarter turns during a full stride. Reject fused tail and leg silhouettes, sliding feet or pinched joints. |
| Identity | Consistent eye, muzzle profile and scale pattern from hatch to adult. Vary pose, markings and habitat across entrants. | Keep the same camera and ground reference during growth. A change in zoom, a stretched cutout or a crossfade can conceal a failure to mature. |
| Surface | Follow skin weights and underlying scale direction. Keep the normal map. Use subtle inherited variation in hue, relief and pattern. | Check the crown, chest and sail at zero, partial and full strength. Reject floating rows, visible grids, spikes crossing tissue boundaries or uniform painted rings. |
| Face | Shaded brow, legible iris, tapered muzzle and natural jawline. | Check the mouth closed and open. Drop sticker-like teeth, lip outlines and jaw studs. Keep tongue and fan motion attached to the correct tissue. |
| World | Jungle, volcanic horizon, foreground rock, contact shadow and stable landmarks for scale. | Compare the same animal against a quiet background and the intended habitat in portrait framing. Keep toes, tail and crown in frame. |

The [mesh controller](../../mobile/src/monitorBuild.ts) and [ornaments](../../mobile/src/monitorOrnaments.ts) implement part of this direction. Sentinel has chest, crown and sail geometry, changes to claw length and localized pigmentation. The fan and forked tongue still need 3D geometry. The remaining design proposals require visual review.

Use one repeatable process across all entrants. Separate age meshes need compatible topology or a tested correspondence and rig transfer before they can interpolate. A successful still or a correction made for one animal does not validate the process. Review the same workflow on Pumice, Fresco and Mosaic with flat, losing, recovering and exceptional histories. Include the observation before and after each unlock, the final hour and a moving close-up.

## Three-rig evolution

Start with `artifacts/trio/Mosaic-growth.mp4`. The same animal follows strategy 1077, a flat control and strategy 177. The control has no trading effects. `Three-rigs.jpg` shows the three source meshes and the two halfway positions for each animal at equal scale. Separate playable GLBs include an idle and a walk per source age. The three-rig renderer runs offline. Expo's local review still uses one model.

[Stage progress](../../mobile/src/stageProgress.ts) advances for every observation after the opening one. The prototype uses the log of portfolio value relative to opening value. A 24-hour exponential smoothing period and a smaller immediate term adjust the rate. The scale marks the hatchling at 0%, juvenile at 50% and adult at 100%. A flat month reaches 100% on observation 719. Losses slow growth. Gains beyond adulthood continue toward a soft limit of 132.5%. This measures development, not physical length or investment return. The old single-body age deformation is off during this replay. Posture, strength and achievement effects remain active.

[Surface registration](../../tools/mesh-lab/stage-map.mjs) uses matching joint names, skin weights, local position, surface normals and mesh connectivity. It computes directed shifts in both directions for each neighboring age pair. The [motion solver](../../tools/mesh-lab/stage-motion.mjs) combines these shifts with motion from both skeletons. After maturity it extends the adult displacement away from the juvenile, attenuating the extrapolation near the ground. The renderer interpolates shading from both deformed surfaces and estimates intermediate contours where they disagree. This is approximate. Watch for soft eyes and drifting toe outlines, especially on Pumice. The method does not yet produce one continuously animated export or enforce collision-free feet.

The 90 source rig GLBs for all 30 entrants live in [mesh-lab](../../tools/mesh-lab/README.md). The converter prefers a local download when present. From the repository root, use `node tools/mesh-lab/trio-rig.mjs mosaic-juvenile` to normalize a new juvenile. Run `node tools/mesh-lab/stage-register.mjs mosaic` with all three body GLBs present. Use the lowercase catalog name to prepare other entrants. Use `bash tools/mesh-lab/stage-grid.sh` for the controlled comparison or `bash tools/mesh-lab/stage-reel.sh mosaic` for a 720-observation replay. These commands run offline. The compiled registration data in `artifacts/trio/*.morph` is local and can be rebuilt from the GLBs. The tests check the source poses, halfway displacement, convergence, trajectory bounds and ground protection.

## Earlier single-rig review

The local review lives in `artifacts/trio`. Watch `Komodo-Continuous.mp4` and compare `comparison.jpg`. The three strategies were selected to demonstrate a severe loss (1077), a recovery (3084) and exceptional gains (177). Each can run on any animal. The grid holds camera and overall scale constant. The movie changes overall scale during hours 0 through 719. The 24-second replay starts directly at hour zero. The camera then eases into a five-second close-up of the final forms. The earlier Komodo-League.mp4 cut from a different rig and scale at three seconds.

The six rigs share a joint layout. The hatchlings and adults have different vertices and textures. Each replay therefore starts on an adult rig with approximate proportions measured from its paired hatchling. Shoulder and hip height and the head position relative to the shoulders now follow measured juvenile proportions at hour zero. Compare the original hatchlings (top) to the approximate starting bodies (bottom) in `Hatchlings.jpg`. Faces and markings still differ. Crown roots follow the skull towards the nape to keep the eyes clear. The same performance tint and sail silhouette also make the strongest animals converge. Preserve identification through the face, inherited patterns and plate shapes before scaling to 30 eggs. The film uses a desktop renderer. Native frame rate and memory still require device checks.

### Offline review

Run from the repository root with Node 24, the installed mobile and mesh-lab dependencies, ImageMagick, clang++, FFmpeg and the macOS fonts used by `film-type.mjs`.

- `bash tools/mesh-lab/trio.sh models` builds the bodies and twelve animated exports from the nine rig files. The exporter refuses to overwrite existing playable GLBs. Preserve the originals before rebuilding.
- `bash tools/mesh-lab/trio.sh grid` re-renders the equal-scale comparison from the local bodies.
- `bash tools/mesh-lab/trio.sh film` re-renders the film and poster.
- `node tools/mesh-lab/trio-preview.mjs mosaic` stages one adult body and the measured proportions. Replace mosaic with pumice or fresco to review a different body. Start Metro in mobile with `KOMODO_LOCAL_MESH=1 KOMODO_MESH_BODY=mosaic npx expo start --dev-client`. Open the practice replay and select 3D review. Use a trusted network. Omit the body variable for the original candidate. Local meshes stay outside release and web builds.
- `node --test tools/mesh-lab/*.test.mjs mobile/src/meshPreviewPose.test.mjs mobile/tests/metro-playtest-profile.test.cjs` tests the controller, exports and preview routing. Local fixture checks skip when their files are absent.

### Paid acquisition

Only `tools/mesh-lab/meshy.mjs` uses the Meshy API. The initial six models used 294 credits across 18 jobs. Three independent juveniles added 147 credits. Pebble used 147 more, bringing the total to 588 credits across 36 jobs. Dewdrop through Amber added 2,352 credits across 144 jobs. Sedge through Onyx added 1,470 credits across 90 jobs, bringing the cumulative spend to the approved cap of 4,410. Pebble and subsequent entrants use the matching age from the review catalog for each rigging reference. The juvenile also guides markings and tail shape in the other two references. Preserve the ignored `artifacts/trio/jobs.json` ledger with the downloaded files. Losing it can cause repeat charges. To resume an existing batch, use `node --env-file=.env tools/mesh-lab/meshy.mjs plate pumice-young pumice-adult` with the required labels and stage in order (`plate`, `mesh`, `rig`). A missing job can create a paid request if the corresponding source rig is absent. Check ambiguous submissions against Meshy task history before retrying. The local credit guard uses recorded charges and estimated rates, so recheck pricing before any new batch.
