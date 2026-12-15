// A software z-buffer for the same indexed triangles seen by Three.js.
// Only rasterize on input. WebGL and CPU share all camera and picking math.
import { AdditiveBlending, Matrix4 } from '../../mobile/node_modules/three/build/three.module.js';

const stride = 8;
const wrap = (x) => x - Math.floor(x);
export function raster(mesh, camera, image, depth, texture, scratch, reflection = null, clipWater = false) {
  const { width, height, data } = image;
  const { position, uv, color } = mesh.geometry.attributes;
  const m = new Matrix4()
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    .multiply(mesh.matrixWorld).elements;
  const v = scratch;
  for (let i = 0, k = 0; i < position.count; i++, k += stride) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const w = 1 / (m[3] * x + m[7] * y + m[11] * z + m[15]);
    v[k] = (1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) * w) * 0.5 * width;
    v[k + 1] = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) * w) * 0.5 * height;
    // For orthographic views W is constant. Use projected depth for
    // visibility and affine UVs for texture interpolation.
    v[k + 2] = camera.isOrthographicCamera ? 1 - (m[2] * x + m[6] * y + m[10] * z + m[14]) : w;
    v[k + 3] = uv.getX(i) * w;
    v[k + 4] = uv.getY(i) * w;
    v[k + 5] = Math.sqrt(color.getX(i));
    v[k + 6] = Math.sqrt(color.getY(i));
    v[k + 7] = Math.sqrt(color.getZ(i));
  }
  const index = mesh.geometry.index.array;

  const additive = mesh.material.blending === AdditiveBlending;
  const smoothPanorama = mesh.userData.smoothPanorama;
  const gain = mesh.material.color;
  const rr = Math.sqrt(gain.r),
    gg = Math.sqrt(gain.g),
    bb = Math.sqrt(gain.b);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * stride,
      b = index[i + 1] * stride,
      c = index[i + 2] * stride;
    if (v[a + 2] <= 0 || v[b + 2] <= 0 || v[c + 2] <= 0) continue;
    // Vertical clipping in world space for the static inlet banks and rocks.
    const clip =
      clipWater &&
      (position.getY(index[i]) < 0 || position.getY(index[i + 1]) < 0 || position.getY(index[i + 2]) < 0);
    const ax = v[a],
      ay = v[a + 1],
      bx = v[b],
      by = v[b + 1],
      cx = v[c],
      cy = v[c + 1];
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx))),
      right = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx)));
    const top = Math.max(0, Math.ceil(Math.min(ay, by, cy))),
      bottom = Math.min(height - 1, Math.floor(Math.max(ay, by, cy)));
    if (left > right || top > bottom) continue;
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!det) continue;
    // Pick a mip level from the projected texel density. Tiny triangles
    // otherwise alias strongly in the soil and on the far side of the clearing.
    let level = 0;
    if (texture) {
      const da = camera.isOrthographicCamera ? 1 : v[a + 2];
      const db = camera.isOrthographicCamera ? 1 : v[b + 2];
      const dc = camera.isOrthographicCamera ? 1 : v[c + 2];
      const u = v[a + 3] / da,
        t = v[a + 4] / da;
      const uvArea = Math.abs(
        (v[b + 3] / db - u) * (v[c + 4] / dc - t) - (v[c + 3] / dc - u) * (v[b + 4] / db - t),
      );
      const density = (uvArea * texture[0].width * texture[0].height) / Math.abs(det);
      level = Math.max(0, Math.min(texture.length - 1, Math.round(0.5 * Math.log2(1 + density))));
    }
    const surface = texture?.[level],
      pixels = surface?.data;
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const B = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / det;
        const C = ((y - ay) * (bx - ax) - (x - ax) * (by - ay)) / det;
        const A = 1 - B - C;
        if (A < 0 || B < 0 || C < 0) continue;
        const p = y * width + x,
          z = A * v[a + 2] + B * v[b + 2] + C * v[c + 2];
        if (depth[p] >= z || z > 12.5) continue;
        if (
          clip &&
          A * v[a + 2] * position.getY(index[i]) +
            B * v[b + 2] * position.getY(index[i + 1]) +
            C * v[c + 2] * position.getY(index[i + 2]) <
            0
        )
          continue;
        let r = 255,
          g = 255,
          bv = 255;
        if (pixels) {
          const divisor = camera.isOrthographicCamera ? 1 : z;
          const u = (A * v[a + 3] + B * v[b + 3] + C * v[c + 3]) / divisor;
          const t = (A * v[a + 4] + B * v[b + 4] + C * v[c + 4]) / divisor;
          // A distant panorama magnifies a narrow slice of the texture.
          // Filter across the longitude seam, clamping latitude at the poles.
          if (smoothPanorama) {
            const w = surface.width,
              h = surface.height;
            const tx = wrap(u) * w - 0.5,
              ty = Math.max(0, Math.min(h - 1, (1 - t) * h - 0.5));
            const x0 = Math.floor(tx),
              y0 = Math.floor(ty);
            const fx = tx - x0,
              fy = ty - y0;
            const l = 4 * (y0 * w + (x0 < 0 ? w - 1 : x0)),
              r0 = 4 * (y0 * w + ((x0 + 1) % w));
            const row = y0 < h - 1 ? 4 * w : 0;
            const tl = (1 - fx) * (1 - fy),
              tr = fx * (1 - fy),
              bl = (1 - fx) * fy,
              br = fx * fy;
            r = pixels[l] * tl + pixels[r0] * tr + pixels[l + row] * bl + pixels[r0 + row] * br;
            g =
              pixels[l + 1] * tl + pixels[r0 + 1] * tr + pixels[l + row + 1] * bl + pixels[r0 + row + 1] * br;
            bv =
              pixels[l + 2] * tl + pixels[r0 + 2] * tr + pixels[l + row + 2] * bl + pixels[r0 + row + 2] * br;
          } else {
            const j =
              4 *
              (Math.floor(wrap(1 - t) * surface.height) * surface.width +
                Math.floor(wrap(u) * surface.width));
            if (pixels[j + 3] < 113) continue;
            r = pixels[j];
            g = pixels[j + 1];
            bv = pixels[j + 2];
          }
        }
        if (additive) {
          for (let j = 0; j < 3; j++) {
            const value = A * v[a + 5 + j] + B * v[b + 5 + j] + C * v[c + 5 + j];
            data[4 * p + j] += 255 * mesh.material.opacity * value * value;
          }
          continue;
        }
        if (reflection) {
          // Same screen lookup as the inlet shader, with top-down image rows.
          const wave = mesh.geometry.attributes.reflectionWave.array;
          const ia = index[i] * 3,
            ib = index[i + 1] * 3,
            ic = index[i + 2] * 3;
          const dx = A * wave[ia] + B * wave[ib] + C * wave[ic];
          const dy = A * wave[ia + 1] + B * wave[ib + 1] + C * wave[ic + 1];
          const strength = A * wave[ia + 2] + B * wave[ib + 2] + C * wave[ic + 2];
          const chop = (r / 255) ** 2 - 0.33;
          const sx = x / width + dx * (1 + chop) + 0.004 * chop;
          const sy = 1 - y / height - dy * (1 + chop) - 0.022 * chop;
          const ix = Math.max(0, Math.min(reflection.width - 1, Math.floor(sx * reflection.width)));
          const iy = Math.max(0, Math.min(reflection.height - 1, Math.floor(sy * reflection.height)));
          const sample = 4 * (ix + iy * reflection.width);
          const opacity =
            mesh.material.opacity *
            (A * color.getW(index[i]) + B * color.getW(index[i + 1]) + C * color.getW(index[i + 2]));
          for (let j = 0; j < 3; j++) {
            const base = j === 0 ? r * rr : j === 1 ? g * gg : bv * bb;
            const value = base * (A * v[a + 5 + j] + B * v[b + 5 + j] + C * v[c + 5 + j]);
            const reflected = reflection.data[sample + j];
            const mixed = Math.sqrt(value * value * (1 - strength) + reflected * reflected * strength);
            data[4 * p + j] += opacity * (mixed - data[4 * p + j]);
          }
          depth[p] = z;
          data[4 * p + 3] = 255;
          continue;
        }
        depth[p] = z;
        data[p * 4] = r * rr * (A * v[a + 5] + B * v[b + 5] + C * v[c + 5]);
        data[p * 4 + 1] = g * gg * (A * v[a + 6] + B * v[b + 6] + C * v[c + 6]);
        data[p * 4 + 2] = bv * bb * (A * v[a + 7] + B * v[b + 7] + C * v[c + 7]);
        data[p * 4 + 3] =
          color.itemSize === 4
            ? 255 * (A * color.getW(index[i]) + B * color.getW(index[i + 1]) + C * color.getW(index[i + 2]))
            : 255;
      }
  }
}
export function software(scene, canvas, create = () => document.createElement('canvas')) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('Canvas 2D unavailable');
  const textures = new Map();
  let max = 0;
  for (const mesh of scene.children) {
    if (!mesh.isMesh) continue;
    max = Math.max(max, mesh.geometry.attributes.position.count);
    const map = mesh.material.map;
    if (!map || textures.has(map)) continue;
    const off = create();
    const img = map.image;
    const ratio = Math.min(1, (mesh.userData.egg ? 440 : 940) / img.width);
    off.width = Math.round(img.width * ratio);
    off.height = Math.round(img.height * ratio);
    const c = off.getContext('2d');
    const levels = [];
    c.imageSmoothingQuality = 'high';
    for (let size = off.width; size >= 32; size = Math.floor(size / 2)) {
      const h = Math.round((off.height * size) / off.width);
      c.clearRect(0, 0, size, h);
      c.drawImage(img, 0, 0, size, h);
      levels.push(c.getImageData(0, 0, size, h));
    }
    textures.set(map, levels);
  }
  const scratch = new Float32Array(stride * max);
  let image, depth;
  return (camera) => {
    const { width, height } = canvas;
    if (image?.width !== width || image.height !== height) {
      image = ctx.createImageData(width, height);
      depth = new Float32Array(width * height);
    }
    depth.fill(0);
    image.data.fill(0);
    scene.updateMatrixWorld(true);
    for (const mesh of scene.children)
      if (mesh.visible && mesh.isMesh)
        raster(mesh, camera, image, depth, textures.get(mesh.material.map), scratch);
    ctx.putImageData(image, 0, 0);
  };
}
