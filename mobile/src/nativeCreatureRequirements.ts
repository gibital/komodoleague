// Required extensions must have a loader implementation available in the
// bundled Three.js version. Compression and alternate image formats need
// decoders that the native preview does not configure.
const supported = new Set([
 'KHR_mesh_quantization', 'KHR_texture_transform', 'KHR_materials_unlit',
 'KHR_lights_punctual', 'KHR_materials_clearcoat', 'KHR_materials_dispersion',
 'KHR_materials_ior', 'KHR_materials_sheen', 'KHR_materials_specular',
 'KHR_materials_transmission', 'KHR_materials_iridescence', 'KHR_materials_anisotropy',
 'KHR_materials_volume', 'KHR_materials_emissive_strength', 'EXT_materials_bump',
 'EXT_mesh_gpu_instancing',
]);

export function nativeCreatureExtensionIssues(value: unknown): string[] {
 if (!value || typeof value !== 'object') return ['Invalid glTF document'];
 const json = value as { extensionsRequired?: unknown; extensionsUsed?: unknown };
 const required = json.extensionsRequired ?? [], used = json.extensionsUsed ?? [];
 if (!Array.isArray(required) || !Array.isArray(used) || required.some(name => typeof name !== 'string' || !name) || used.some(name => typeof name !== 'string' || !name)) return ['Invalid glTF extensions'];
 if (new Set(required).size !== required.length || new Set(used).size !== used.length) return ['Duplicate glTF extensions'];
 const issues: string[] = [];
 for (const name of required) {
  if (!used.includes(name)) issues.push(`Required extension ${name} is not declared as used`);
  if (!supported.has(name)) issues.push(`Required extension ${name} is unsupported by the native preview`);
 }
 return issues;
}

// These structural checks match the native loader's embedded-image path.
// Image decoding, texture dimensions and GPU support are checked separately.
export function nativeCreatureTextureIssues(value: unknown): string[] {
 if (!value || typeof value !== 'object') return ['Invalid glTF document'];
 const json = value as { buffers?: unknown; images?: unknown; textures?: unknown };
 const buffers = json.buffers ?? [], images = json.images ?? [], textures = json.textures ?? [];
 if (!Array.isArray(buffers) || !Array.isArray(images) || !Array.isArray(textures)) return ['Invalid glTF resources'];
 const issues: string[] = [];
 buffers.forEach((buffer, index) => { if (buffer?.uri) issues.push(`buffer ${index}: URI resources are unsupported`); });
 images.forEach((image, index) => { if (image?.uri) issues.push(`image ${index}: URI resources are unsupported`); });
 textures.forEach((texture, index) => {
  if (texture?.extensions) issues.push(`texture ${index}: texture extensions are unsupported`);
  const image = images[texture?.source];
  if (!image || !Number.isInteger(image.bufferView) || !['image/png', 'image/jpeg'].includes(image.mimeType)) issues.push(`texture ${index}: requires an embedded PNG or JPEG buffer view`);
 });
 return issues;
}
