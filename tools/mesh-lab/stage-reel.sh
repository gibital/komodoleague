#!/bin/bash
# Offline after registration. Run from repository root.
set -euo pipefail
name=${1:-mosaic}
[[ "$name" =~ ^[a-z]+$ && -f "artifacts/trio/$name.morph" ]] || exit 1
title=$(printf "%s%s" "$(echo "${name:0:1}" | tr '[:lower:]' '[:upper:]')" "${name:1}")
out="artifacts/trio/$title-growth"
if [[ -n "${2:-}" ]]; then
 dest=$2
else
 dest=$(mktemp -d)
 trap 'rm -rf "$dest"' EXIT
 clang++ -std=c++17 -O3 -ffast-math tools/mesh-lab/stage-studio.cpp -o "$dest/studio"
 for id in 1077 0 177;do
  node tools/mesh-lab/stage-film.mjs "$name" "$id" | "$dest/studio" 640 488 |
   ffmpeg -loglevel error -nostdin -f rawvideo -pixel_format rgb24 -s 640x488 -framerate 30 -i - -c:v libx264 -threads 2 -preset veryfast -pix_fmt yuv420p -crf 12 "$dest/$id.mp4"
 done
fi
ffmpeg -v error -nostdin -i "$dest/1077.mp4" -i "$dest/0.mp4" -i "$dest/177.mp4" -filter_complex '[0:v][1:v][2:v]hstack=inputs=3:shortest=1' -f rawvideo -pix_fmt rgb24 - |
 node tools/mesh-lab/stage-titles.mjs "$title" "$title" "$title" |
 ffmpeg -v error -nostdin -f rawvideo -s 1920x864 -framerate 30 -pix_fmt rgb24 -i - -c:v libx264 -preset veryfast -pix_fmt yuv420p -crf 15 -movflags +faststart -y "$dest/composed.mp4"
mv "$dest/composed.mp4" "$out.mp4"
ffmpeg -v error -nostdin -ss 23.966667 -i "$out.mp4" -frames:v 1 -q:v 1 -y "$out.jpg"
