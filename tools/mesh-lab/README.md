# Komodo League evolution checkpoint

## Interactive review

The review tries WebGL 2 for each visible row. If graphics initialization or rendering fails, the row displays the browser diagnostic when available. **Retry WebGL 2** creates a new canvas. **Use CPU renderer** explicitly switches that row to a textured software renderer on Canvas 2D. The failure and CPU mode remain visible. Both paths share the growth controls, camera and skeletons. CPU rendering uses simpler lighting, omits cast shadows and caps the drawing width at 960 pixels.

With Node 24, ImageMagick 7 and the two dependency sets below installed, run
`npm --prefix auction run review` from the repository root. Open the
[3D previews](http://127.0.0.1:4198/review/index.html#rigs). The first run prepares any missing local rigs and maps. Later runs reuse them. The generated files live in the ignored `auction/review/build/` directory. Run `node tools/mesh-lab/review-build.mjs` to repack changed meshes and `node --test tools/mesh-lab/review-growth.test.mjs` to check the packed results.

The slider isolates development from trading signals and earned ornaments. The 132.5% endpoint is the asymptote of the growth model. Only the reviewer can set it directly. **Still** shows the registered surface for inspection. **Idle** and **Walk** play the rigs’ baked skeletal clips. The browser applies morph targets before skinning and blends the two rendered surfaces in between ages. Moving contours may differ slightly from the offline reel, which also interpolates the two skeletons’ displacements.

The three-rig replay uses a separate hatchling, juvenile and adult for Pumice, Fresco and Mosaic. The nine inputs in `rigs/` are the source of the milestone. Everything in `artifacts/trio/` stays local. See the [growth rules and limitations](../../docs/design/creature-evolution.md).

### How ages line up

Registration measures each pair in both directions. Bone lengths and directions guide the spine, tail and limbs. The surface fit then uses normals and connected neighbors. For the skull, `stage-face.mjs` samples each side of the textured mesh, finds dark pupils surrounded by lighter irises and traces a continuous lip crease within the jaw silhouette. Depth at those points guides the 3D displacements. The viewer blends corresponding bone movements relative to each bind pose while both surfaces are visible. At the exact age markers only the original rig draws.

This assumes the normalized scale, forward orientation and joint names from `trio-rig.mjs`, exposed eyes and a closed mouth. Inspect new rigs from both sides, especially if their markings, pose or anatomy differ. The tests track eyes and lip points through the actual packed meshes, but a confident detection can still select the wrong marking. Individual toes and scale patterns do not have universal matches.

## Rebuild from a fresh checkout

Use Node 24, ImageMagick 7, FFmpeg, a C++17 compiler and the macOS fonts referenced in `film-type.mjs`. From the repository root, install both locked dependency sets.

```sh
npm ci --prefix mobile
npm ci --prefix tools/mesh-lab
```

The following steps run offline. They do not load credentials or spend Meshy credits.

```sh
for name in pumice fresco mosaic; do
  node tools/mesh-lab/trio-rig.mjs "$name-young" "$name-juvenile" "$name-adult"
  node tools/mesh-lab/stage-register.mjs "$name"
done
node --test tools/mesh-lab/stage.test.mjs
bash tools/mesh-lab/stage-grid.sh
bash tools/mesh-lab/stage-reel.sh mosaic
```

Open `artifacts/trio/Three-rigs.jpg` for the equal-scale comparison and `artifacts/trio/Mosaic-growth.mp4` for the 720-hour replay. The reel compares a losing strategy, a flat control and a winning strategy on the same animal.

Run `bash tools/mesh-lab/trio.sh models` on a clean checkout to also bake the playable idle and walk clips. Existing playable GLBs are protected against overwrites. The desktop renderer uses all three age rigs. The Expo preview remains a separate single-body experiment.

The acquisition script `meshy.mjs` is for new paid work only. A fresh checkout has no local job ledger. Running acquisition on it can incur duplicate charges.
