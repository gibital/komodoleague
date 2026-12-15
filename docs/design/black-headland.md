# Black Headland and Root Forest

Run `npm --prefix auction run review` and open [Pumice’s coast](http://127.0.0.1:4198/review/pumice.html) or [Fresco’s forest](http://127.0.0.1:4198/review/fresco.html). The age slider belongs only to the art reviewer. A winning seat on the game server supplies its actual growth instead. The live panel uses the same renderer in the vault and in My Habitat. The existing concept review retains the original clip controls for comparison.

## Movement

Pumice walks a circuit of radius 3.35 m. Fresco follows a 4.65 m radius trail. The shared controller uses each habitat’s radius for travel and turning, and its terrain for pitch, roll and foot contact. One scene unit is one metre. Both feet and the generated shelf follow the same elevation function. Small stones, surface roughness and distant cliffs are scenery. They have no independent collision bodies. The camera orbits the moving animal and uses a clearance check for the inner outcrop. Face moves the camera target towards the eyes.

Roam sequences the existing idle and walk clips with procedural posture changes. Walk, Canter and Run adjust the four foot targets for the inside and outside of a curve. Run uses a stylized gallop. The hind feet push in quick succession, followed by a brief suspension and a staggered forefoot landing. The elevated tail and outward hind-foot swing draw on [San Diego Zoo Wildlife Alliance’s observations](https://ielc.libguides.com/sdzg/factsheets/komododragon/behavior). Jump uses a forward bound with a higher arc relative to body length for younger animals. A push, ballistic flight and compressed landing lead back into the previous behaviour.

Canter is a separate three-beat animation at 85% of Run’s steady speed at every age. The left hind foot lands first, the right hind and left fore land together, and the right fore leads into a brief suspension. The torso settles over the diagonal pair once per stride. Roam keeps its original sequence.

During Canter, Run and Jump, the pelvis and chest share a pivot. Their rotations carry the limb roots, neck and skull. Each tail section follows the hip motion with a delay along the current age’s tail curve. A running jump waits for the next hind push and advances the stride to the forefoot landing while airborne. A standing jump shifts weight back before the front feet lift. On landing the chest absorbs the impact before the hips settle.

Lie down uses the low head and folded limbs in these [sleeping](https://commons.wikimedia.org/wiki/File:Sleeping_komodo.jpg) [references](https://commons.wikimedia.org/wiki/File:KomodoDragon.jpg). The loose tail curl is an artistic choice. The limb solver locates shoulders, elbows, wrists, hips, knees and ankles where neighbouring bones share skin weights at the current growth stage. Each pair of segments shares a joint target. The toes follow the ankle as the knee folds outwards. The jaw follows the rocky slope independently of the shoulders.

Scent and automatic blinks use triangle anchors derived from the skin's pupil and lip scan. The forked tongue emerges through the closed lip seam. This pilot adds no jaw bone and requires no paid model generation.

The shared surface remains in its original local coordinate system while sampling. The performer applies its corrections after sampling, before transforming the actor into the world. Use `node --test tools/mesh-lab/coast.test.mjs` after building the rig. Check extremes, the 50% and 100% transitions, foot sliding in profile, and eye closure in the Face view. A new pilot needs its own skin and stride validation.

## Root Forest

[Fresco’s adult study](../../auction/review/stages/fresco-adult.webp) guides the warm light, exposed roots and layered foliage. The distant canopy is panoramic. The nearer trees, roots, vines, leaf litter terrain, rocks and fronds are world-space geometry. Low plants react to the position, heading, size and height of the animal. The contact calculation uses an approximate body volume. Each frond rotates about its root in response to contact and the breeze. Its length and position are independent of the camera. Low species grow along the trail and tall plants beyond the camera circuit. The camera clears roots and boulders and widens its lens on narrow screens.

The habitat uses local WebP copies of Poly Haven’s [Rainforest Trail](https://polyhaven.com/a/rainforest_trail), [Bark Brown 01](https://polyhaven.com/a/bark_brown_01), [Forest Leaves 02](https://polyhaven.com/a/forest_leaves_02) and [Mossy Rock](https://polyhaven.com/a/mossy_rock), plus the existing clearing leaf texture. The game loads only the selected habitat’s textures. To add another habitat, register its track, scene builder, maps and camera in `habitat-viewer.mjs`, add its review route and links, and include its rig and terrain in the movement tests.

## Black Headland artwork and rendering

The original [Pumice study](../../auction/review/stages/pumice-adult.webp) informed the composition. The sky uses the cloud hemisphere of [Ocean View Lookout](https://polyhaven.com/a/ocean_view_lookout). Rock textures come from [Seaside Rock](https://polyhaven.com/a/seaside_rock) and the OpenGL normal map of [Cliff Side](https://polyhaven.com/a/cliff_side). These [Poly Haven assets](https://polyhaven.com/license) are CC0. Local WebP files in `auction/public/coast` are a 4096-pixel panorama and 1024-pixel material maps. The terrain, stacks, swell, spray, eyelids and tongue are generated locally. No third-party asset requests occur in the client.

WebGL 2 draws the scene with shadow mapping and normal maps. On initialization failure the viewer shows the diagnostic and offers a CPU renderer with the same geometry, a software depth buffer, simpler lighting and a maximum draw dimension of 820 pixels. Reduced motion starts paused.

## Sky Ridge, Cinder Gorge and Reed Basin

The walker follows a circuit across a continuous height field. The ridge slopes down across the valley, with the centre at walking height. The gorge has isolated rock shelves and bridges. Reeds and gravel grow in patches across the basin and dry ground. Keep tall features away from the walking line and leave the horizon open on the opposite side when adding a landmark.

Each site loads one local 4096 × 2048 panorama. Its bearing selects the direction seen at the initial camera angle. The distant landscape turns with the view, while the closer shoreline, shelves, water and vegetation have real depth. The source panoramas are Poly Haven’s [Drakensberg Solitary Mountain](https://polyhaven.com/a/drakensberg_solitary_mountain), [Kiara 1 Dawn](https://polyhaven.com/a/kiara_1_dawn), [Kiara 8 Sunset](https://polyhaven.com/a/kiara_8_sunset) and [Champagne Castle 1](https://polyhaven.com/a/champagne_castle_1). The scree, stone and sandstone use [Rock Ground](https://polyhaven.com/a/rock_ground), [Rocky Terrain](https://polyhaven.com/a/rocky_terrain) and [Cliff Side](https://polyhaven.com/a/cliff_side). All are [CC0](https://polyhaven.com/license).
