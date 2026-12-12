# Komodo League evolution checkpoint

The three-rig replay uses a separate hatchling, juvenile and adult for Pumice, Fresco and Mosaic. The nine inputs in `rigs/` are the source of the milestone. Everything in `artifacts/trio/` stays local. See the [growth rules and limitations](../../docs/design/creature-evolution.md).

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
