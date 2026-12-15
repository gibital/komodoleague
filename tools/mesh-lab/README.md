# Komodo League evolution checkpoint

## Interactive review

The review tries WebGL 2 for each visible row. If graphics initialization or rendering fails, the row displays the browser diagnostic when available. **Retry WebGL 2** creates a new canvas. **Use CPU renderer** explicitly switches that row to a textured software renderer on Canvas 2D. The failure and CPU mode remain visible. Both paths share the growth controls, camera and skeletons. CPU rendering uses simpler lighting, omits cast shadows and caps the drawing width at 960 pixels.

With Node 24, ImageMagick 7 and the two dependency sets below installed, run
`npm --prefix auction run review` from the repository root. Open the
[3D previews](http://127.0.0.1:4198/review/index.html#rigs). The first run prepares any missing local rigs and maps. Later runs reuse them. The generated files live in the ignored `auction/review/build/` directory. Run `node tools/mesh-lab/review-build.mjs` to repack changed meshes and `node --test tools/mesh-lab/review-growth.test.mjs` to check the packed results.

The slider isolates development from trading signals and earned ornaments. The 132.5% endpoint is the asymptote of the growth model. Only the reviewer can set it directly. **Still** shows the registered surface for inspection. **Idle** and **Walk** play the rigs’ baked skeletal clips. The browser applies morph targets before skinning and blends the two rendered surfaces in between ages. Moving contours may differ slightly from the offline reel, which also interpolates the two skeletons’ displacements.

The first 20 entries, from Pumice through Amber, each have separate hatchling, juvenile and adult rigs. The 60 source files live in `rigs/`. [Dewdrop](http://127.0.0.1:4198/review/index.html#row-5) starts the second batch. The review keeps the two most recently viewed offscreen previews loaded. Returning to an older row reloads the meshes and restores the camera, growth, motion and renderer choice. The art catalog’s `rigged` flag enables a preview in the build, local server and tests. Everything in `artifacts/trio/` stays local. See the [growth rules and limitations](../../docs/design/creature-evolution.md).

### Shared skin pilot

[Compare the four pilots](http://127.0.0.1:4198/review/index.html#surfaces). Both modes preserve the current camera and age up to 132.5%. After 100% they use the same adult extrapolation. This experiment runs only in the reviewer and the comparison reel.

After building the review, run these offline checks from the repository root.

```sh
node tools/mesh-lab/anatomy.mjs
node --test tools/mesh-lab/surface.test.mjs
node tools/mesh-lab/surface-reel.mjs skitter | ffmpeg -f rawvideo -s 1640x640 -pix_fmt rgb24 -framerate 24 -i - -c:v libx264 -crf 15 -pix_fmt yuv420p artifacts/trio/Skitter-comparison.mp4
```

Open `artifacts/trio/Anatomy.html` for front and side projections, flags and thresholds. Raw measurements are in `artifacts/trio/anatomy.json`. These diagnostics sample each playable source rig. Flags are prompts for review. A misaligned origin, curved spine and staggered pose have separate measurements. Geometric sole sampling assumes an upright quadruped with separated limbs.

The catalog’s `surface` flag adds a shared mesh to the bundle. Each adult supplies the triangle layout, UVs, skin weights and material throughout growth. Fit the two earlier shapes to their own scans, using the spine, limbs, soles, face and tail. A narrow strip along the body's center measures the actual belly and back even if a skeleton places the hip below the belly. Welded neighbors smooth the displacement. Local edge constraints reduce stretching.

If a rear joint is unusually low and behind the hip-to-ankle line, the solver estimates the knee from the leading edge of the upper leg. When the juvenile bend opposes both other ages, the viewer interpolates that limb's motion between the two compatible clips. The juvenile still supplies its shape and stance. Skitter's regression test tracks skin around both knees at 21 growth points and 24 stride phases.

The adult's spots, stripes and iris detail stay on the same vertices. The earlier textures contribute smooth regional color changes. Early shapes and markings can differ from their original rigs, especially around the digits, eyes and curved tails. The color adjustment and ground correction fade out by 100%, where position, normals, motion and material follow the original adult. The viewer and replays apply one size curve to the normalized rig after posing it. The displayed length is a design target based on the nominal 1.9-unit span. Tail curvature, stance and the extra adult deformation can change the measured span. The 40 cm bar shows scale at the camera target. The camera pulls back smoothly to keep the hatchling visible.

| Development | Approximate length | Scale from hatch |
| --- | ---: | ---: |
| Hatchling at 0% | 0.40 m | 1× |
| Juvenile at 50% | 1.40 m | 3.5× |
| Adult at 100% | 2.40 m | 6× |
| Fictional limit at 132.5% | 3.60 m | 9× |

Pass `--size` after the animal name in the reel command to compare the shared skin at a fixed distance with the moving camera through 132.5%. The standard reel compares the original and shared skins through 100%. The separate shape grid keeps all ages at the same scale for inspecting anatomy.

### How original ages line up

Registration measures each pair in both directions. Bone lengths and directions guide the spine, tail and limbs. For curved tails, the solver measures distance along the connected mesh and aligns cross sections near the tip. The surface fit also uses normals and connected neighbors. For the skull, `stage-face.mjs` samples each side of the textured mesh, checks the curvature of candidate pupils, compares both sides of the skull and traces a continuous lip crease within the jaw silhouette. If dark spots lead the trace on a large detour, a second pass favors a smoother crease. Depth at those points guides the 3D displacements. The viewer blends corresponding bone movements relative to each bind pose while both surfaces are visible. At the exact age markers only the original rig draws.

This assumes the normalized scale, forward orientation and joint names from `trio-rig.mjs`, exposed eyes and a closed mouth. Inspect new rigs from both sides, especially if their markings, pose or anatomy differ. The tests track eyes and lip points through the actual packed meshes, but a confident detection can still select the wrong marking. Individual toes and scale patterns do not have universal matches.

## Rebuild from a fresh checkout

Use Node 24, ImageMagick 7, FFmpeg, a C++17 compiler and the macOS fonts referenced in `film-type.mjs`. From the repository root, install both locked dependency sets.

```sh
npm ci --prefix mobile
npm ci --prefix tools/mesh-lab
```

The following steps run offline. They do not load credentials or spend Meshy credits.

```sh
node tools/mesh-lab/review-build.mjs --missing
node --test tools/mesh-lab/stage.test.mjs tools/mesh-lab/review-growth.test.mjs
bash tools/mesh-lab/stage-reel.sh pebble
```

To prepare just Pebble, use `node tools/mesh-lab/review-build.mjs --name=pebble`. This builds the three playable GLBs with Idle and Walk, maps the surfaces and packs the review. The reel command produces `artifacts/trio/Pebble-growth.mp4` with 720 hourly observations comparing a losing strategy, a flat control and a winning strategy. The original `stage-grid.sh` comparison and `trio.sh` scripts cover Pumice, Fresco and Mosaic. The Expo preview remains a separate single-body experiment.

The acquisition script `meshy.mjs` is for new paid work only. It limits submissions to 18 per batch and checks the cumulative 3,000-credit cap. At the end of the first 20 entrants the recorded spend was 2,940. Keep the local job ledger with the downloaded originals. A fresh checkout has no local job ledger. Running acquisition on it can incur duplicate charges.
