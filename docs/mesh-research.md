# Komodo League · Mesh decision, 12 December 2026

Retire previous mesh experiments. Preserve them as historical research only. Exclude all earlier GLBs, weights, rigs, one-off anatomical fixes and per-animal landmark tables from the next build. No manual work in Blender, no per-player corrections and no upload of art to a third party without approval.

## Proposed first test

Start from one new rigged Komodo in GLB format with an idle, a long flexible tail and separated hind feet. Review the actual model at phone portrait size before acquisition. Inspect the face at close range as well as the leg and tail silhouettes. Require explicit permission for the planned uses, including rendered collectibles, before distribution.

[Fab's three-model listing](https://www.fab.com/listings/20ca830d-8616-4a32-bd34-b8fe7b660079) is a technical candidate. The seller describes a mid-distance asset. The GLBs reportedly include seven clips, physically based textures and 118 bones per model. Triangle counts differ between juvenile and adult. Do not assume vertex correspondence or use a crossfade for growth. These files have not been acquired or validated.

Use one mesh throughout the month. Analyze the hierarchy, skin weights and bind pose in code. Extract the main spine, tail and four limb chains and locate the jaw. Reject candidates with ambiguous chains, missing weights, broken joints, or insufficient facial detail. Derive bounded changes in bone lengths and local volume using the skin weights. Use stance targets for the feet and solve the limbs as the shoulders rise. Use the existing paper engine's hourly measurements for size, posture and materials. Keep score and trait eligibility in the game engine. Generate the same appearance from the same observations in any replay order.

[glTF Transform](https://gltf-transform.dev/) supports reading and writing GLB in Node and exposes [morph target attributes](https://gltf-transform.dev/modules/core/classes/PrimitiveTarget). [Three.js](https://threejs.org/docs/pages/SkinnedMesh.html) can animate the skinned result. Neither requires a Blender UI. A background Blender check on this Mac crashed during Metal setup in the sandbox. The same startup succeeded with graphics access. The older crash log does not establish the same cause.

## Alternative if stock art fails

[Meshy multi-image generation](https://docs.meshy.ai/en/api/v2/multi-image-to-3d) accepts up to four consistent angles of the same subject. Use a neutral stance with visible feet and tail. Its [quadruped rigging endpoint](https://docs.meshy.ai/en/api/v2/rigging) can succeed without usable motion clips. Test tail articulation and a low reptile stance independently. This is a paid external experiment, not a confirmed solution. [UniRig](https://github.com/VAST-AI-Research/UniRig) documents a CUDA requirement and warns about missing tail bones and degraded skinning quality. Do not schedule it as a local unattended fallback.

## Acceptance

Use the same code and untouched base asset for all the existing 30 runs. Render front, side, rear and three-quarter views at birth, halfway, and the close. Inspect a complete 720-hour replay and motion at both extremes. Reject any result with sliding planted feet, a fused rear leg and tail, visible seams, broken toes, or an unrecognizable face. Compare equal-age gain and loss runs and a trade versus a hold with identical initial state. Check frame time, peak memory, load and thermal behavior on actual phones before selecting a production model.

The [creature design record](design/creature-evolution.md) carries the visual and gameplay lessons from the retired fixed-view study into the mesh work.

## Local geometry review

Run `node tools/creature-review/mesh-review.mjs INPUT.glb OUTPUT_DIRECTORY` with the mobile dependencies installed. Each model has a separate folder named after the first 16 characters of its SHA-256. Use a self-contained GLB without instancing or mesh compression. Keep source files untouched.

The eight clay images show the default pose from both ends of each world axis plus two oblique views. Axes follow the file. The renderer uses face normals, two-sided triangles, orthographic projection and local depth contrast. It omits textures, authored normals, material transparency and lighting. Inspect both hind legs, the base of the tail, toe count, jaw, eyelids and stance. A convincing view from one side can conceal a fused limb on the other.

The review JSON distinguishes disconnected index groups from groups joined by matching vertex positions. UV seams can inflate the first count. Touching points can merge unrelated surfaces in the second. Neither test proves watertightness. The report lists joint parents and weighted vertex counts, missing growth channels and the result of running the existing controller's startup checks. Up to eight clips are sampled at four phases each, with displacement measured relative to each clip's starting frame. Each image is independently framed. Displacement includes whole-body motion, so inspect actual limb movement separately. The results do not establish mobile performance or the quality of the motion between samples.

For regression checks run `node --test tools/creature-review/mesh-review.test.mjs tools/inspect-glb.test.mjs mobile/src/creatureAnimation.test.mjs`. A separate run using the [Khronos Fox fixture](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/Fox/README.md) found 576 faces, 24 joints, three moving clips and no Idle clip. The fixture and renders stayed in temporary storage.

## Comparing detail and replaying a local candidate

The Sentinel screenshots show 563,872 triangles and 306,040 vertices. The underside shows four distinct feet and a tapering tail. These screenshots cannot establish joint placement, surface continuity or runtime performance. The original dense mesh remains uninspected. The supplied animated export is a different file, described below.

From the project root, install the isolated review dependencies with `npm ci --ignore-scripts --prefix tools/mesh-lab`. With the mobile dependencies also installed, run the following for a self-contained static core glTF model.

```sh
node tools/mesh-lab/compare.mjs /path/to/original.glb artifacts/meshy-test/comparisons
```

Each run creates a fresh directory. Its index.html compares the source with independent 300,000, 100,000 and 40,000 triangle targets from eight camera angles. Each angle uses the original framing for every model. Orange marks pixels that changed between foreground and background. Pale regions mark changes in flat face shading. The JSON reports the fraction of the union of the two silhouettes that changed, and the mean absolute red-channel difference across shared foreground pixels. Check actual counts because simplification can stop early to preserve detail. No normal maps are baked. Recheck seams and small features visually, including at phone size. Reject a version if the eyes, jaw or toes lose definition.

The reducer preserves the vertex attributes of surviving vertices. It rejects animated, skinned, morph-target or extension-dependent assets. Test this step before rigging. A synthetic 564,000-triangle ridged shape exercised all three targets. Its visual quality and size savings say nothing about how Sentinel will fare.

For a native development review, put a copy of a reviewed self-contained GLB at `mobile/.mesh-preview/candidate.glb` and start Metro from mobile with `KOMODO_LOCAL_MESH=1 npx expo start --dev-client`. Use the 3D review button in the practice replay or the League Arena preview. The fixed camera and eight rotation angles use a normalized bounding box with a fixed ground plane. Size responds to maturity and portfolio stature. Unrecognized skeletons keep the bind pose. Supported Meshy quadrupeds can animate and display earned dorsal plates. It is isolated from the production asset function, archived appearances, exports and standings. The local asset is excluded from EAS uploads. Local development servers serve project assets to connected clients, so use a trusted network.

The Android development and iOS release checks used the replay component as an isolated Metro entry point. The first included the test GLB and the second excluded both the GLB and its native review renderer. These checks did not run the app on a phone.

## Sentinel motion and earned Sun sail

The user supplied a Meshy quadruped export with SHA-256 `38c39627446385a6e36d05cb5c69bb1d2e2beca9736633d11f4a57172e9d7b07`. It contains 10,000 triangles, 6,989 vertices, 66 joints, three 2048-square PNGs and no morph targets. The cat, cattle and horse walks put tail vertices below the foot plane in samples. The local preview uses a new eight-second idle and two-second in-place walk. Its leg solver uses each limb's measured bind lengths, with a lateral sequence and overlapping stance phases. The animation is a first pass. Check for slipping and toe clearance on a phone before shipping. The original asset and generated review copies stay local.

For the supported joint convention, the preview finds the surface in the bind pose with rays from the neck, head and spine. Each scale follows its original triangle on the animated skin and turns with a nearby joint. The closed, overlapping scales share a 256-pixel mineral texture. Their reach and width change at different rates with the recorded trait strength. These are intersecting surfaces. Individual plates may still clip into each other in extreme poses. The regular recorded appearance, awards and NFT rendering stay unchanged.

The local League preview also changes spine, neck, tail and leg lengths. It adjusts the head, waist, shoulders, forelegs and thighs using the measured bone axes and skin weights. The displacement fields are smoothed once in the original pose, then reapplied from that pose for each observation. Age drives the juvenile proportions. Reallocations influence leanness, holdings influence the waist, and recent and sustained performance influence stance and mass. Imported skin textures and shading normals remain unchanged. The jaw is still fixed.

From the project root with a review copy in mobile/.mesh-preview/candidate.glb, run the following with a fresh output directory. The GLB contains the two motion clips only. The second video uses the actual hourly trait recorder with synthetic swing-v1 strategy 177, selected because it earns Sun sail at hour 412. The studio uses the skinned mesh and embedded maps with custom lighting. It is an offline rendering of the motion code, separate from Expo GL.

```sh
set -o pipefail
src=mobile/.mesh-preview/candidate.glb
out=artifacts/meshy-test/motion-review
mkdir -p "$out"
node --test tools/mesh-lab/monitor.test.mjs
node tools/mesh-lab/bake-motion.mjs "$src" "$out/animated.glb"
clang++ -std=c++17 -O3 -ffast-math tools/mesh-lab/studio.cpp -o "$out/studio"
for script in motion-reel earned-sail; do
  node "tools/mesh-lab/$script.mjs" "$src" film 30 | "$out/studio" 1536 864 | ffmpeg -v error -f rawvideo -pix_fmt rgb24 -s 1536x864 -r 30 -i - -vf scale=1280:720:flags=lanczos -c:v libx264 -crf 16 -pix_fmt yuv420p -movflags +faststart "$out/$script.mp4"
done
```

For a matched-scale anatomy review on macOS with ImageMagick, use the same shell and renderer. This view omits the overall size multiplier. The hatchling remains at its opening proportions as the three chosen synthetic runs advance through hours 0–719. The camera and idle phase match across all four views.

```sh
node tools/mesh-lab/build-comparison.mjs render "$src" |
  "$out/studio" 800 450 |
  node tools/mesh-lab/build-comparison.mjs label |
  ffmpeg -v error -f rawvideo -pix_fmt rgb24 -s 800x450 -r 120 -i - -vf tile=2x2 -c:v libx264 -crf 16 -pix_fmt yuv420p -movflags +faststart "$out/sentinel-anatomy.mp4"
```

## Earned markings and close-ups

The development 3D view uses the League observation selected in the replay. The base skin changes with age, holding history, reallocation activity and identity. Four existing trait strengths now drive localized color fields on the rigged mesh, with additional growth along the distal front toe bones for Obsidian talons. The fields use the bind pose and follow the skin through animation. This preserves the imported normal map and scale texture. Dawn mask and Ash rings change pigmentation only. Jade mantle adds raised chest and shoulder plates. Split lightning and Ember fan geometry remain open.

Use the strategy picker with the local 3D review enabled. Enter a code below, select 3D review and move to the indicated hour. Tap the earned trait name for a close-up or Full body to reset. The detail view follows the rig while rotating and walking. Scrubbing before the unlock returns to the full view if the selected trait is absent.

| Strategy | Hour | Detail | Qualifying event |
| --- | ---: | --- | --- |
| 0970 | 96 | Ash rings | Lost at least 30% in a day while down at least 45% from peak |
| 4273 | 301 | Obsidian talons | Moved at least 70 percentage points to cash while down at least 42% |
| 0177 | 412 | Sun sail | Held at least three times the starting value for 24 full hours |
| 0177 | 712 | Solar crown | Reached twelve times the opening value |
| 3084 | 231 | Jade mantle | Recovered the peak after a drawdown of at least 45% |
| 4098 | 719 | Dawn mask and Jade mantle | Recovered the peak after a drawdown of at least 53% |

The four-shot review uses the same strategy identity, hourly inputs and mesh controller. It uses studio lighting and close-up cameras. Each shot starts four observations before the trigger and holds each recorded hour for ten frames. Strategy 4098 reaches its trigger on the last observation, so the final shot holds that state while idle motion continues. The gold bar shows the current strength of the featured trait.

Recompile the studio before rendering because the stream includes three linear color multipliers and a fourth texture for the plates. Run with the same shell variables as above.

```sh
clang++ -std=c++17 -O3 -ffast-math tools/mesh-lab/studio.cpp -o "$out/studio"
node tools/mesh-lab/skin-reel.mjs render "$src" |
  "$out/studio" 1280 720 |
  node tools/mesh-lab/skin-reel.mjs label |
  ffmpeg -v error -f rawvideo -pix_fmt rgb24 -s 1280x720 -r 30 -i - -c:v libx264 -crf 16 -pix_fmt yuv420p -movflags +faststart "$out/sentinel-mutations.mp4"
node tools/mesh-lab/skin-reel.mjs sample "$src" |
  "$out/studio" 1280 720 |
  node tools/mesh-lab/skin-reel.mjs still |
  ffmpeg -v error -f rawvideo -pix_fmt rgb24 -s 1280x720 -i - -vf scale=800:450:flags=lanczos,tile=2x4 -frames:v 1 "$out/sentinel-mutations.png"
```

## Animated final forms

The armor reel selects two synthetic strategies by their existing unlocks. S3084 recovers to earn the chest plates. S0177 earns both the dorsal ridge and the crown. The last shot holds the final observation while the animal walks in place. Each GLB captures a single observation at the original model scale, with the recorded body proportions, pigments and earned geometry. The live viewer's age and return framing multiplier is omitted. The two clips capture idle and walking motion. No simulated trades, keys or player records are embedded.

Use a fresh output directory with the variables and recompiled renderer above. The last two arguments to the export tool are the strategy number and hour. Omit both for the plain motion export. The exporter refuses to replace an existing file.

```sh
node tools/mesh-lab/skin-reel.mjs render "$src" armor |
  "$out/studio" 1280 720 |
  node tools/mesh-lab/skin-reel.mjs label - armor |
  ffmpeg -v error -f rawvideo -pix_fmt rgb24 -s 1280x720 -r 30 -i - -c:v libx264 -crf 15 -pix_fmt yuv420p -movflags +faststart "$out/sentinel-armor.mp4"
node tools/mesh-lab/bake-motion.mjs "$src" "$out/Sentinel-S0177-hour719.glb" 177 719
node tools/mesh-lab/bake-motion.mjs "$src" "$out/Sentinel-S3084-hour719.glb" 3084 719
```

The exporter writes a joint per visible scale and samples its orientation and root position at 30 Hz. It bakes the body shape into the original skin and adjusts the default joint transforms. The color export moves channel gain into the base map to keep vertex colors within glTF limits. Bright highlights can saturate and the viewer controls lighting. The tool reimports each GLB and compares all vertex positions in six sampled poses per clip. These are local review assets and do not change the production NFT or award flow.
