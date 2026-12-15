# Komodo League evolution checkpoint

## Interactive review

The review tries WebGL 2 for each visible row. If graphics initialization or rendering fails, the row displays the browser diagnostic when available. **Retry WebGL 2** creates a new canvas. **Use CPU renderer** explicitly switches that row to a textured software renderer on Canvas 2D. The failure and CPU mode remain visible. Both paths share the growth controls, camera and skeletons. CPU rendering uses simpler lighting, omits cast shadows and caps the drawing width at 960 pixels.

With Node 24, ImageMagick 7 and the two dependency sets below installed, run
`npm --prefix auction run review` from the repository root. Open the
[3D previews](http://127.0.0.1:4198/review/index.html#rigs). The first run prepares any missing local rigs and maps. Later runs reuse them. The generated files live in the ignored `auction/review/build/` directory. Run `node tools/mesh-lab/review-build.mjs` to repack changed meshes and `node --test tools/mesh-lab/review-growth.test.mjs` to check the packed results.

The slider isolates development from trading signals and earned ornaments. The 132.5% endpoint is the asymptote of the growth model. Only the reviewer can set it directly. **Still** shows the registered surface for inspection. **Idle** and **Walk** play the rigs’ baked skeletal clips. The browser applies morph targets before skinning and blends the two rendered surfaces in between ages. Moving contours may differ slightly from the offline reel, which also interpolates the two skeletons’ displacements.

The first 20 entries, from Pumice through Amber, each have separate hatchling, juvenile and adult rigs. The 60 source files live in `rigs/`. [Dewdrop](http://127.0.0.1:4198/review/index.html#row-5) starts the second batch. The review keeps the two most recently viewed offscreen previews loaded. Returning to an older row reloads the meshes and restores the camera, growth, motion and renderer choice. The art catalog’s `rigged` flag enables a preview in the build, local server and tests. Everything in `artifacts/trio/` stays local. See the [growth rules and limitations](../../docs/design/creature-evolution.md).

### How ages line up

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
