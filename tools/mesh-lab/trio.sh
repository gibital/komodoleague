#!/bin/bash
# From repo root. All modes run offline. No API key is loaded.
set -euo pipefail
out=artifacts/trio
names=(pumice fresco mosaic)
ids=(1077 3084 177)
case "${1:-}" in
 models)
  mkdir -p "$out/playable"
  for i in 0 1 2; do
   name=${names[i]}
   for age in young juvenile adult; do
    label="$name-$age"
    node tools/mesh-lab/trio-rig.mjs "$label"
    node tools/mesh-lab/bake-motion.mjs "$out/$label-body.glb" "$out/playable/$label.glb"
   done
   node tools/mesh-lab/bake-motion.mjs "$out/$name-adult-body.glb" "$out/playable/$name-final.glb" "${ids[i]}" 719 "$name"
  done
  exit 0 ;;
 grid|film) ;;
 *) echo "Use models, grid or film" >&2; exit 1 ;;
esac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
clang++ -std=c++17 -O3 -ffast-math tools/mesh-lab/studio.cpp -o "$work/studio"
if [[ $1 == grid ]]; then
 for name in "${names[@]}"; do
  node tools/mesh-lab/trio-film.mjs "$name-adult" compare "${ids[@]}" | "$work/studio" 540 356 |
   ffmpeg -v error -nostdin -f rawvideo -s 540x356 -pix_fmt rgb24 -i - -vf tile=4x1 -frames:v 1 "$work/$name.png"
 done
 node tools/mesh-lab/trio-grid.mjs "$work" |
  ffmpeg -v error -f rawvideo -s 2160x1212 -pix_fmt rgb24 -i - -frames:v 1 -q:v 1 -y "$out/comparison.jpg"
 exit 0
fi
render(){
 node tools/mesh-lab/trio-film.mjs "$name-$1" "$2" "${ids[i]}" | "$work/studio" 640 500
}
for i in 0 1 2; do
 name=${names[i]}
 render adult journey |
  ffmpeg -nostdin -v error -f rawvideo -pixel_format rgb24 -s 640x500 -framerate 30 -i - -c:v libx264 -threads 3 -pix_fmt yuv420p -crf 13 -preset veryfast "$work/$name.mp4"
done
ffmpeg -v error -nostdin -i "$work/pumice.mp4" -i "$work/fresco.mp4" -i "$work/mosaic.mp4" -filter_complex '[0:v][1:v][2:v]hstack=inputs=3' -f rawvideo -pix_fmt rgb24 - |
 node tools/mesh-lab/trio-titles.mjs "${ids[@]}" |
 ffmpeg -v error -nostdin -f rawvideo -s 1920x860 -framerate 30 -pix_fmt rgb24 -i - -c:v libx264 -preset veryfast -pix_fmt yuv420p -crf 15 -movflags +faststart "$work/Komodo-Continuous.mp4"
mv "$work/Komodo-Continuous.mp4" "$out/Komodo-Continuous.mp4"
ffmpeg -v error -nostdin -ss 23.966667 -i "$out/Komodo-Continuous.mp4" -frames:v 1 -q:v 1 -y "$out/continuous.jpg"
