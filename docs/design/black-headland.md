# Black Headland

Run `npm --prefix auction run review` and open [Pumice’s coast](http://127.0.0.1:4198/review/pumice.html). The age slider belongs only to the art reviewer. A winning seat on the game server supplies its actual growth instead. The live panel uses the same renderer in the vault and in My Habitat. The existing concept review retains the original clip controls for comparison.

## Movement

The actor walks a circuit of radius 3.35 m. One scene unit is one metre. Both feet and the generated shelf follow the same elevation function. Small stones, surface roughness and distant cliffs are scenery. They have no independent collision bodies. The camera orbits the moving animal and uses a clearance check for the inner outcrop. Face moves the camera target towards the eyes.

Roam sequences the existing idle and walk clips with procedural posture changes. Walk, Canter and Run adjust the four foot targets for the inside and outside of a curve. Run uses a stylized gallop. The hind feet push in quick succession, followed by a brief suspension and a staggered forefoot landing. The elevated tail and outward hind-foot swing draw on [San Diego Zoo Wildlife Alliance’s observations](https://ielc.libguides.com/sdzg/factsheets/komododragon/behavior). Jump uses a forward bound with a higher arc relative to body length for younger animals. A push, ballistic flight and compressed landing lead back into the previous behaviour.

Canter is a separate three-beat animation at 85% of Run’s steady speed at every age. The left hind foot lands first, the right hind and left fore land together, and the right fore leads into a brief suspension. The torso settles over the diagonal pair once per stride. Roam keeps its original sequence.

During Canter, Run and Jump, the pelvis and chest share a pivot. Their rotations carry the limb roots, neck and skull. Each tail section follows the hip motion with a delay along the current age’s tail curve. A running jump waits for the next hind push and advances the stride to the forefoot landing while airborne. A standing jump shifts weight back before the front feet lift. On landing the chest absorbs the impact before the hips settle.

Lie down uses the low head and folded limbs in these [sleeping](https://commons.wikimedia.org/wiki/File:Sleeping_komodo.jpg) [references](https://commons.wikimedia.org/wiki/File:KomodoDragon.jpg). The loose tail curl is an artistic choice. The limb solver locates shoulders, elbows, wrists, hips, knees and ankles where neighbouring bones share skin weights at the current growth stage. Each pair of segments shares a joint target. The toes follow the ankle as the knee folds outwards. The jaw follows the rocky slope independently of the shoulders.

Scent and automatic blinks use triangle anchors derived from the skin's pupil and lip scan. The forked tongue emerges through the closed lip seam. This pilot adds no jaw bone and requires no paid model generation.

The shared surface remains in its original local coordinate system while sampling. The performer applies its corrections after sampling, before transforming the actor into the world. Use `node --test tools/mesh-lab/coast.test.mjs` after building the rig. Check extremes, the 50% and 100% transitions, foot sliding in profile, and eye closure in the Face view. A new pilot needs its own skin and stride validation.

## Artwork and rendering

The original [Pumice study](../../auction/review/stages/pumice-adult.webp) informed the composition. The sky uses the cloud hemisphere of [Ocean View Lookout](https://polyhaven.com/a/ocean_view_lookout). Rock textures come from [Seaside Rock](https://polyhaven.com/a/seaside_rock) and the OpenGL normal map of [Cliff Side](https://polyhaven.com/a/cliff_side). These [Poly Haven assets](https://polyhaven.com/license) are CC0. Local WebP files in `auction/public/coast` are a 4096-pixel panorama and 1024-pixel material maps. The terrain, stacks, swell, spray, eyelids and tongue are generated locally. No third-party asset requests occur in the client.

WebGL 2 draws the scene with shadow mapping and normal maps. On initialization failure the viewer shows the diagnostic and offers a CPU renderer with the same geometry, a software depth buffer, simpler lighting and a maximum draw dimension of 820 pixels. Reduced motion starts paused.
