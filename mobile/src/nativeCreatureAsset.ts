// Experimental native GLB path. The caller owns the returned scene and must
// dispose its GPU resources before deleting the temporary image files.
import { Asset } from 'expo-asset';
import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'react-native';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as THREE from 'three';
import { exactArrayBuffer } from './exactArrayBuffer';
import { nativeCreatureExtensionIssues, nativeCreatureTextureIssues } from './nativeCreatureRequirements';

const filters: Record<number, THREE.MagnificationTextureFilter | THREE.MinificationTextureFilter> = {
 9728: THREE.NearestFilter, 9729: THREE.LinearFilter, 9984: THREE.NearestMipmapNearestFilter,
 9985: THREE.LinearMipmapNearestFilter, 9986: THREE.NearestMipmapLinearFilter, 9987: THREE.LinearMipmapLinearFilter,
};
const wraps: Record<number, THREE.Wrapping> = { 33071: THREE.ClampToEdgeWrapping, 33648: THREE.MirroredRepeatWrapping, 10497: THREE.RepeatWrapping };

export async function loadNativeCreatureAsset(moduleId: number) {
 // Three's GLTFParser assumes that navigator.userAgent exists whenever
 // navigator exists; React Native exposes navigator without that property.
 if (typeof navigator !== 'undefined' && typeof navigator.userAgent !== 'string') {
  Object.defineProperty(navigator, 'userAgent', { value: 'ReactNative', configurable: true });
 }
 const asset = Asset.fromModule(moduleId);
 await asset.downloadAsync();
 if (!asset.localUri?.startsWith('file://')) throw new Error('Creature asset must be a local bundled GLB');
 const bytes = await new File(asset.localUri).bytes();
 if (bytes.byteLength > 64 * 1024 * 1024 || bytes.byteLength < 20 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'glTF') throw new Error('Invalid or oversized creature GLB');
 const directory = new Directory(Paths.cache, `creature-${Date.now()}-${Math.random().toString(36).slice(2)}`);
 directory.create();
 let disposed = false;
 const disposeFiles = () => { if (!disposed) { disposed = true; directory.delete(); } };
 const loader = new GLTFLoader();
 loader.register(parser => ({
  name: 'KOMODO_native_embedded_textures',
  beforeRoot: async () => {
   const json = parser.json;
   const issues = [...nativeCreatureExtensionIssues(json), ...nativeCreatureTextureIssues(json)];
   if (issues.length) throw new Error(issues.join('; '));
  },
  loadTexture: async index => {
   const def = parser.json.textures[index];
   const image = parser.json.images?.[def.source];
   if (!image || !Number.isInteger(image.bufferView) || !['image/png', 'image/jpeg'].includes(image.mimeType)) throw new Error('Only embedded PNG and JPEG textures are supported');
   const buffer = await parser.getDependency('bufferView', image.bufferView) as ArrayBuffer;
   if (buffer.byteLength > 16 * 1024 * 1024) throw new Error('Creature texture is too large');
   const file = new File(directory, `texture-${index}.${image.mimeType === 'image/png' ? 'png' : 'jpg'}`);
   await file.write(new Uint8Array(buffer));
   const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => Image.getSize(file.uri, (width, height) => resolve({ width, height }), reject));
   if (dimensions.width > 4096 || dimensions.height > 4096) throw new Error('Creature texture dimensions exceed the limit');
   const texture = new THREE.Texture({ localUri: file.uri, ...dimensions } as unknown as TexImageSource);
   const sampler = parser.json.samplers?.[def.sampler] || {};
   texture.magFilter = (filters[sampler.magFilter] || THREE.LinearFilter) as THREE.MagnificationTextureFilter;
   texture.minFilter = filters[sampler.minFilter] || THREE.LinearMipmapLinearFilter;
   texture.wrapS = wraps[sampler.wrapS] || THREE.RepeatWrapping;
   texture.wrapT = wraps[sampler.wrapT] || THREE.RepeatWrapping;
   texture.name = def.name || image.name || '';
   texture.flipY = false;
   texture.needsUpdate = true;
   parser.associations.set(texture, { textures: index });
   return texture;
  },
 }));
 try {
  const gltf = await loader.parseAsync(exactArrayBuffer(bytes), '');
  return { gltf, disposeFiles };
 } catch (error) { disposeFiles(); throw error; }
}
