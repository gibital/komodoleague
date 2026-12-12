import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { nativeCreatureExtensionIssues, nativeCreatureTextureIssues } from '../mobile/src/nativeCreatureRequirements.ts';

// Local asset triage only: this reads the glTF JSON chunk, not mesh bytes or
// textures. Counts are declared values, not proof that a file is valid/safe.
export function inspectGlb(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 20 || bytes.length > 100_000_000 || bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) throw new Error('Invalid GLB header');
  const length = bytes.readUInt32LE(12), kind = bytes.readUInt32LE(16);
  if (kind !== 0x4e4f534a || length % 4 !== 0 || length > bytes.length - 20) throw new Error('Invalid GLB JSON chunk');
  const gltf = JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
  if (gltf?.asset?.version !== '2.0') throw new Error('Invalid glTF version');
  const list = name => { const value = gltf[name] ?? []; if (!Array.isArray(value)) throw new Error(`Invalid ${name}`); return value; };
  const accessors = list('accessors'), meshes = list('meshes'), nodes = list('nodes'), skins = list('skins'), animations = list('animations'), images = list('images'), materials = list('materials'), buffers = list('buffers'), textures = list('textures');
  // These mirror known restrictions in nativeCreatureAsset.ts. This is not a
  // complete loader, extension, material, or GPU compatibility assessment.
  const nativeTextureIssues = nativeCreatureTextureIssues(gltf);
  // GLTFLoader reads authored shape-key names from mesh.extras.targetNames.
  // Report each primitive's target count too: names alone do not prove that
  // the targets are present on every primitive or usable by the renderer.
  const morphMeshes = [];
  let triangles = 0, vertices = 0, primitives = 0;
  for (const [meshIndex, mesh] of meshes.entries()) {
    if (!Array.isArray(mesh.primitives)) throw new Error('Invalid primitives');
    const names = mesh.extras?.targetNames;
    if (names !== undefined && (!Array.isArray(names) || names.some(name => typeof name !== 'string'))) throw new Error('Invalid morph target names');
    const targetCounts = mesh.primitives.map(primitive => {
      if (primitive.targets !== undefined && !Array.isArray(primitive.targets)) throw new Error('Invalid morph targets');
      return primitive.targets?.length ?? 0;
    });
    if (names !== undefined || targetCounts.some(count => count > 0)) morphMeshes.push({ mesh: meshIndex, name: mesh.name ?? null, targetNames: names ?? [], primitiveTargetCounts: targetCounts });
    for (const primitive of mesh.primitives) {
      const position = accessors[primitive.attributes?.POSITION];
      const indices = primitive.indices === undefined ? position : accessors[primitive.indices];
      if (!Number.isSafeInteger(position?.count) || position.count < 0 || !Number.isSafeInteger(indices?.count) || indices.count < 0) throw new Error('Invalid accessor count');
      const mode = primitive.mode ?? 4;
      if (![4, 5, 6].includes(mode)) throw new Error('Unsupported primitive mode');
      const count = mode === 4 ? indices.count / 3 : Math.max(0, indices.count - 2);
      if (!Number.isSafeInteger(count)) throw new Error('Invalid triangle count');
      triangles += count; vertices += position.count; primitives++;
      if (!Number.isSafeInteger(triangles) || !Number.isSafeInteger(vertices)) throw new Error('Geometry count too large');
    }
  }
  return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, triangles, declaredVertices: vertices, primitives, morphMeshes, nodes: nodes.length, skins: skins.length, skinJointCounts: skins.map(skin => Array.isArray(skin?.joints) ? skin.joints.length : null), skinnedNodes: nodes.filter(node => Number.isInteger(node?.skin)).length, animations: animations.map(animation => ({ name: animation?.name ?? null, channels: Array.isArray(animation?.channels) ? animation.channels.length : null, targetPaths: Array.isArray(animation?.channels) ? [...new Set(animation.channels.map(channel => channel?.target?.path).filter(path => typeof path === 'string'))].sort() : null })), materials: materials.length, externalBuffers: buffers.filter(buffer => typeof buffer?.uri === 'string' && !buffer.uri.startsWith('data:')).length, images: images.map(image => ({ mimeType: image?.mimeType ?? null, embedded: Number.isInteger(image?.bufferView) || typeof image?.uri === 'string' && image.uri.startsWith('data:') })), nativeTextureIssues, nativeExtensionIssues: nativeCreatureExtensionIssues(gltf), extensionsRequired: gltf.extensionsRequired ?? [] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 3) throw new Error('Usage: node tools/inspect-glb.mjs MODEL.glb');
  console.log(JSON.stringify(inspectGlb(await readFile(process.argv[2])), null, 2));
}
