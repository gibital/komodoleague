#!/bin/bash
set -euo pipefail
if [[ -n "${1:-}" ]]; then
 work=$1
else
 work=$(mktemp -d)
 trap 'rm -rf "$work"' EXIT
 clang++ -std=c++17 -O3 -ffast-math tools/mesh-lab/stage-studio.cpp -o "$work/studio"
 for name in pumice fresco mosaic; do
  node tools/mesh-lab/stage-film.mjs "$name" 177 shapes | "$work/studio" 450 316 |
   ffmpeg -v error -f rawvideo -s 450x316 -pix_fmt rgb24 -i - -vf tile=3x3 -frames:v 1 -q:v 1 "$work/$name.jpg"
 done
fi
node tools/mesh-lab/stage-grid.mjs "$work" | ffmpeg -v error -f rawvideo -s 2250x1120 -pix_fmt rgb24 -i - -frames:v 1 -q:v 1 -y artifacts/trio/Three-rigs.jpg
