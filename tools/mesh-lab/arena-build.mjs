// Sample the approved continuous skin once offline. The herd shares one
// renderer and needs neither 90 full skeletons nor their full-size atlases.
import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { GLTFLoader } from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import {
  AnimationMixer,
  MeshStandardMaterial,
  Vector3,
} from '../../mobile/node_modules/three/build/three.module.js';
import { sharedSurface } from './shared-surface.mjs';
import { maxPercent } from './review-growth.mjs';

export async function herdPack(input, output) {
  const [encoded, surface] = readFileSync(input, 'utf8').trim().split(';');
  const parse = (line) => JSON.parse(line.slice(line.indexOf('=') + 1));
  const assets = parse(encoded);
  const skin = Buffer.from(parse(surface), 'base64');
  const loader = new GLTFLoader().register(() => ({
    name: 'geometry',
    loadMaterial: async () => new MeshStandardMaterial(),
  }));
  const rigs = [];
  for (const data of assets) {
    const bytes = Buffer.from(data, 'base64');
    const { scene, animations } = await loader.parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      '',
    );
    const mesh = scene.getObjectByProperty('isSkinnedMesh', true);
    const mixer = new AnimationMixer(scene);
    mixer.clipAction(animations.find((a) => a.name === 'Idle')).play();
    rigs.push({ mesh, scene, mixer, walk: animations.find((a) => a.name === 'Walk') });
  }
  const shared = sharedSurface(rigs, new Float32Array(skin.buffer, skin.byteOffset, skin.length / 4));
  const { mesh } = shared;
  const geo = mesh.geometry;
  const position = geo.attributes.position;
  const point = new Vector3();
  function sample(age, time = 0) {
    shared.pose(age, 'Idle', time);
    const result = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      mesh.getVertexPosition(i, point);
      point.z -= shared.alignment.center;
      point.toArray(result, 3 * i);
    }
    if (!result.every(Number.isFinite)) throw Error('Invalid pose ' + input);
    return result;
  }
  const adult = sample(100);
  await MeshoptSimplifier.ready;
  const [indices] = MeshoptSimplifier.simplify(
    new Uint32Array(geo.index.array),
    adult,
    3,
    3 * 4200,
    0.05,
    [],
  );
  const [remap, count] = MeshoptSimplifier.compactMesh(indices);
  const doc = new Document(),
    buffer = doc.createBuffer();
  const accessor = (array, type) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
  function compact(values, n = 3) {
    const out = new Float32Array(n * count);
    for (let i = 0; i < remap.length; i++)
      if (remap[i] < count) for (let k = 0; k < n; k++) out[n * remap[i] + k] = values[n * i + k];
    return accessor(out, 'VEC' + n);
  }
  const io = new NodeIO();
  const source = await io.readBinary(Buffer.from(assets[2], 'base64'));
  const jpg = source
    .getRoot()
    .listMeshes()[0]
    .listPrimitives()[0]
    .getMaterial()
    .getBaseColorTexture()
    .getImage();
  const map = doc.createTexture().setMimeType('image/jpeg');
  const texture = output + '.' + process.pid + '.jpg';
  writeFileSync(texture, jpg);
  try {
    map.setImage(
      execFileSync('magick', [texture, '-resize', '512x512', '-strip', '-quality', '87', 'jpeg:-'], {
        timeout: 15000,
      }),
    );
  } finally {
    unlinkSync(texture);
  }
  const uv = geo.attributes.uv;
  const coords = new Float32Array(2 * uv.count);
  for (let i = 0; i < uv.count; i++) {
    coords[2 * i] = uv.getX(i);
    coords[2 * i + 1] = uv.getY(i);
  }
  const prim = doc
    .createPrimitive()
    .setIndices(accessor(indices, 'SCALAR'))
    .setAttribute('POSITION', compact(adult))
    .setAttribute('TEXCOORD_0', compact(coords, 2))
    .setMaterial(doc.createMaterial().setBaseColorTexture(map).setMetallicFactor(0).setRoughnessFactor(0.74));
  const targets = {
    hatch: sample(0),
    juvenile: sample(50),
    beyond: sample(maxPercent),
    idle: sample(100, 3.5),
  };
  for (const [name, frame] of Object.entries(targets))
    prim.addTarget(
      doc.createPrimitiveTarget(name).setAttribute('POSITION', compact(frame.map((v, i) => v - adult[i]))),
    );
  const model = doc.createMesh().addPrimitive(prim).setWeights([0, 0, 0, 0]);
  // Cache a cycle of the fitted walk on the simplified vertices only. Signed
  // offsets are relative to each age's own idle pose, in 2.5 mm rig units.
  const frames = 8;
  const stride = new Int8Array(frames * count * 3 * 3);
  const kept = new Uint32Array(count);
  for (let i = 0; i < remap.length; i++) if (remap[i] < count) kept[remap[i]] = i;
  for (const rig of rigs) {
    rig.mixer.stopAllAction();
    rig.mixer.clipAction(rig.walk).play();
  }
  let offset = 0;
  for (const [age, base] of [targets.hatch, targets.juvenile, adult].entries()) {
    for (let frame = 0; frame < frames; frame++) {
      shared.pose(age * 50, 'Walk', frame * rigs[age].walk.duration / frames);
      for (const i of kept) {
        mesh.getVertexPosition(i, point);
        point.z -= shared.alignment.center;
        for (let axis = 0; axis < 3; axis++) {
          const delta = point.getComponent(axis) - base[i * 3 + axis];
          if (!Number.isFinite(delta)) throw Error('Invalid walk ' + input);
          stride[offset++] = Math.max(-127, Math.min(127, Math.round(delta * 400)));
        }
      }
    }
  }
  model.setExtras({ stride: Buffer.from(stride.buffer).toString('base64') });
  doc.createScene().addChild(doc.createNode().setMesh(model));
  const result = await io.writeBinary(doc);
  writeFileSync(output + '.tmp', result);
  renameSync(output + '.tmp', output);
  console.log(output, indices.length / 3, 'triangles', result.length, 'bytes');
}
