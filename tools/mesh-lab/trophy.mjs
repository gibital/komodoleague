// Render the same three rig poses and shared surface as the habitat, without a browser.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../../auction/package.json', import.meta.url))('sharp');
import { fileURLToPath } from 'node:url';
import { GLTFLoader } from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import {
  MeshStandardMaterial,
  AnimationMixer,
  PerspectiveCamera,
  Vector3,
} from '../../mobile/node_modules/three/build/three.module.js';
import { sharedSurface } from './shared-surface.mjs';
import { faceLandmarks } from './habitat-face.mjs';
import { rasterize } from './review-cpu.mjs';
import { surfaceRigs } from './review-roster.mjs';
const [name, progress, rank, season] = process.argv.slice(2);
if (!surfaceRigs.includes(name) || !/^[123]$/.test(rank) || !/^[a-f0-9]{6}$/i.test(season))
  throw Error('Unknown winner');
const path = (file) => fileURLToPath(new URL('../../auction/' + file, import.meta.url));
const [source, surface] = readFileSync(path('review/build/' + name + '.js'), 'utf8').split(';');
const parse = (line) => JSON.parse(line.slice(line.indexOf('=') + 1));
const skin = Buffer.from(parse(surface), 'base64');
const loader = new GLTFLoader().register(() => ({
  name: 'geometry',
  loadMaterial: async () => new MeshStandardMaterial(),
}));
const rigs = [];
let jpg;
for (const data of parse(source)) {
  const bytes = Buffer.from(data, 'base64');
  const { scene, animations } = await loader.parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
    '',
  );
  const mesh = scene.getObjectByProperty('isSkinnedMesh', true);
  const mixer = new AnimationMixer(scene);
  mixer.clipAction(animations.find((a) => a.name === 'Idle')).play();
  rigs.push({ scene, mixer, mesh });
  if (rigs.length < 3) continue;
  const length = bytes.readUInt32LE(12),
    gltf = JSON.parse(bytes.toString('utf8', 20, 20 + length));
  const map = gltf.materials[gltf.meshes[0].primitives[0].material].pbrMetallicRoughness.baseColorTexture;
  const view = gltf.bufferViews[gltf.images[gltf.textures[map.index].source].bufferView];
  const start = 28 + length + (view.byteOffset ?? 0);
  jpg = bytes.subarray(start, start + view.byteLength);
}
const rig = sharedSurface(rigs, new Float32Array(skin.buffer, skin.byteOffset, skin.length / 4));
const { mesh } = rig;
// A three-quarter bust. Fit the posed skull, keeping the brow against
// the disc even on the long-necked and heavily grown silhouettes.
const size = 1800;
const { info, data } = await sharp(jpg)
  .resize(2048, 2048)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const texture = { width: info.width, height: info.height, data };
// Reuse the habitat's pupil on the neutral adult skin, then follow its
// triangle through the final growth pose. Detection is cosmetic only.
rig.pose(100, 'Idle', 0);
let pupil;
try {
  const { views, anchor, track } = faceLandmarks(mesh, rigs[2], texture);
  const { eye, x0, y0, side } = views[1];
  const center = anchor(x0 + eye.x * 0.001, y0 - eye.y * 0.001, side);
  pupil = () => {
    track();
    return center().clone();
  };
} catch (error) {
  console.warn('Skipping eye reflection for', name, error.message);
}
rig.pose(Number(progress), 'Idle', 0.85);
const head = rigs[2].mesh.skeleton.bones.find((b) => b.name === 'head_03').getWorldPosition(new Vector3());
const camera = new PerspectiveCamera(29, 1, 0.01, 30);
const angle = [0, 0.89, 0.51, 0.71][rank];
camera.position.set(1.58 * Math.sin(angle), 0.095, 1.58 * Math.cos(angle)).add(head);
camera.up.set(0.18, 1, -0.14);
camera.lookAt(head);
camera.updateMatrixWorld();
const count = mesh.geometry.attributes.position.count;
const point = new Vector3();
let right = -Infinity,
  top = -Infinity;
for (let i = 0; i < count; i++) {
  mesh.getVertexPosition(i, point);
  if (point.x < head.x - 0.145) continue;
  point.project(camera);
  right = Math.max(right, point.x);
  top = Math.max(top, point.y);
}
const zoom = 1.31;
camera.zoom = zoom;
camera.updateProjectionMatrix();
camera.projectionMatrix.elements[8] = right * zoom - 0.635;
camera.projectionMatrix.elements[9] = top * zoom - 0.58;
camera.userData.portrait = [null, [1, 0.74, 0.31], [0.58, 0.82, 1], [1, 0.43, 0.2]][rank];
const image = { width: size, height: size, data: new Uint8ClampedArray(size * size * 4) };
const depth = new Float32Array(size * size);
rasterize(mesh, camera, texture, image, depth, new Float32Array(7 * count));
if (pupil) {
  const eye = pupil().applyMatrix4(camera.matrixWorldInverse);
  const distance = -eye.z;
  eye.applyMatrix4(camera.projectionMatrix);
  const cx = ((eye.x + 1) * size) / 2,
    cy = ((1 - eye.y) * size) / 2;
  const scale = (camera.projectionMatrix.elements[5] * size) / (2 * distance);
  const radius = 0.012 * scale;
  for (let y = Math.floor(cy - radius * 2); y <= cy + radius * 2; y++) {
    for (let x = Math.floor(cx - radius * 2); x <= cx + radius * 2; x++) {
      const idx = y * size + x;
      if (Math.abs(1 / depth[idx] - distance) > 0.035) continue;
      const u = (x - cx) / radius,
        v = (y - cy) / radius;
      const iris = Math.exp(-0.65 * (u * u + v * v));
      const light = Math.exp(-38 * ((u + 0.32) ** 2 + (v + 0.31) ** 2));
      for (let c = 0; c < 3; c++)
        image.data[4 * idx + c] = image.data[4 * idx + c] * (1 + 0.48 * iris) + 225 * light;
    }
  }
}
const metal = ['', 'gold', 'silver', 'bronze'][rank];
const ink = ['', '#ffe19b', '#e7f4ff', '#ffbe88'][rank];
const title = name[0].toUpperCase() + name.slice(1);
const background = await sharp(path('public/awards/' + metal + '.webp'))
  .resize(size, size)
  .png()
  .toBuffer();
const svg = Buffer.from(`<svg width="1800" height="1800" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="fade" x2="0" y2="1">
      <stop offset=".56" stop-color="#040e10" stop-opacity="0"/>
      <stop offset=".83" stop-color="#040e10" stop-opacity=".93"/>
      <stop offset="1" stop-color="#040e10" stop-opacity=".96"/>
    </linearGradient>
    <linearGradient id="foil" x2="0" y2="1">
      <stop stop-color="#fff5d8"/><stop offset=".7" stop-color="${ink}"/><stop offset="1" stop-color="${ink}" stop-opacity=".73"/>
    </linearGradient>
  </defs>
  <rect width="1800" height="1800" fill="url(#fade)"/>
  <g fill="none" stroke="${ink}">
    <rect x="35" y="35" width="1730" height="1730" stroke-width="2" opacity=".7"/>
    <path d="M82 202V82H202 M1598 82H1718V202 M82 1598V1718H202 M1598 1718H1718V1598" stroke-width="4"/>
    <path d="M211 1624H324 M1476 1624H1589" stroke-width="2"/>
  </g>
  <g font-family="serif" font-weight="bold" text-anchor="middle" fill="${ink}">
    <text x="900" y="142" font-size="49" letter-spacing="16" stroke="#051213" stroke-width="12" paint-order="stroke">KOMODO LEAGUE</text>
    <text x="900" y="1495" font-size="169" fill="url(#foil)">${title}</text>
    <text x="900" y="1641" font-size="44" letter-spacing="9">${metal.toUpperCase()} · SEASON ${season.toUpperCase()}</text>
  </g></svg>`);
const portrait = await sharp(background)
  .composite([
    { input: Buffer.from(image.data.buffer), raw: { width: size, height: size, channels: 4 } },
    { input: svg },
  ])
  .png()
  .toBuffer();
process.stdout.write(await sharp(portrait).resize(900).png().toBuffer());
