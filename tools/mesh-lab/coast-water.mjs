// Tileable swell detail. Build once on load, with a second, much finer
// pattern in the crest. This same map also works in the software rasterizer.
import * as T from '../../mobile/node_modules/three/build/three.module.js';
export function surfaceNoise() {
  const n = 512;
  const data = new Uint8Array(n * n * 4);
  let seed = 761;
  const values = Float32Array.from(
    { length: n * n },
    () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296,
  );
  const mix = T.MathUtils.lerp;
  function noise(x, y, w, h) {
    x *= w;
    y *= h;
    const i = Math.floor(x),
      j = Math.floor(y),
      u = x - i,
      v = y - j;
    const a = i & (w - 1),
      b = (i + 1) & (w - 1),
      k = (j & (h - 1)) * n,
      l = ((j + 1) & (h - 1)) * n;
    return mix(mix(values[a + k], values[b + k], u), mix(values[a + l], values[b + l], u), v);
  }
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k += 4) {
      const x = i / n,
        y = j / n;
      const u = x + noise(x, y, 4, 4) * 0.24 + noise(x, y, 32, 32) * 0.026;
      const v = y + noise(x, y, 8, 8) * 0.088 + noise(x, y, 32, 32) * 0.022 + noise(x, y, 128, 128) * 0.006;
      const a = noise(u, v, 8, 16);
      const b = noise(u, v, 32, 128);
      const c = noise(u, v, 64, 256);
      const glint = Math.max(0, b * 0.66 + c * 0.34 - 0.67) * 1.75;
      const q = Math.min(1, 0.24 + 0.36 * a + 0.15 * b + 0.09 * c + 0.13 * values[i + n * j] + glint);
      data[k] = data[k + 1] = data[k + 2] = Math.round(255 * q);
      data[k + 3] = 255;
    }
  const texture = new T.DataTexture(data, n, n);
  texture.name = 'swell';
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.colorSpace = T.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
