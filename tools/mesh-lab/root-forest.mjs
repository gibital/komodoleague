import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { circuit, follow, layer } from './habitat-scene.mjs';
import { growthAt } from './review-growth.mjs';

const { sin, cos, PI, hypot, abs, exp } = Math;
const tau = 2 * PI;
const smooth = (a, b, x) => T.MathUtils.smoothstep(x, a, b);
const radius = 4.65;
const distance = (x, z) => hypot(x, z - radius);
const verge = (x, z) => abs(distance(x, z) - radius);
function bed(x, z) {
  const r = distance(x, z);
  const rise = smooth(1.05, 3.65, abs(r - radius));
  return (
    0.095 * sin(0.94 * x + 0.37 * z) +
    0.057 * sin(1.64 * z - 0.53 * x) +
    0.018 * cos(2.3 * x + 1.7 * z) +
    rise * (0.32 + 0.19 * sin(0.84 * z - 1.23 * x) + 0.09 * cos(3.6 * z + 1.3 * x)) +
    0.63 * smooth(7, 13, r)
  );
}
export const forest = circuit(radius, bed);
export const sources = [
  'canopy',
  'litter',
  'litter-normal',
  'bark',
  'bark-normal',
  'moss',
  'moss-normal',
  'understory',
];
const sunAxis = new T.Vector3(-0.39, 0.84, 0.47).normalize();

// All materials sample the same gaps in the crown. Work in light space so
// the amber patches continue from the floor over roots and fern fronds.
function light(x, y, z) {
  x += y * 0.464;
  z -= y * 0.56;
  const gaps =
    sin(x * 3.7 + sin(z * 5)) +
    cos(z * 3.48 + sin(x * 4.5)) +
    0.67 * sin(9 * x - 6 * z + sin(z * 11)) +
    0.37 * cos(19 * z + 12 * x);
  return 0.27 + 0.98 * smooth(0.06, 1.68, gaps) + 0.46 * exp(-0.51 * (x * x + z * z));
}

export function rootForest(maps, software = false, site = {}, track = forest) {
  const { bed } = track;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(31, 1, 0.015, 155);
  const sun = new T.DirectionalLight(0xffd690, 3.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.bias = -0.00016;
  sun.shadow.normalBias = 0.003;
  const fill = new T.DirectionalLight(0xffebc6, 1.28);
  fill.position.set(2, 3, -4);
  scene.add(sun, sun.target, fill, new T.HemisphereLight(0xfff7de, 0xb68e64, 1.36));
  scene.fog = new T.FogExp2(0xbab783, 0.047);
  let seed = site.seed ?? 64017;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const sky = layer(
    scene,
    new T.MeshBasicMaterial({ map: maps.canopy ?? null, vertexColors: true, side: T.DoubleSide, fog: false }),
  );
  sky.grid(112, 36, (u, v, put) => {
    const a = u * tau,
      b = (v - 0.5) * PI;
    const y = sin(b),
      k = 0.28 + 0.46 * smooth(-0.03, 0.44, y);
    const sunspot = 0.78 * Math.max(0, cos(a - 2.1)) ** 16 * exp(-10 * (y - 0.18) ** 2);
    put(
      90 * cos(a) * cos(b),
      90 * y,
      90 * sin(a) * cos(b),
      0.76 - u,
      0.528 + 0.89 * (v - 0.5),
      k + sunspot,
      k * 1.09 + sunspot * 0.74,
      k * 0.71 + sunspot * 0.36,
    );
  });
  const dome = sky.finish();
  const material = (name, intensity = 0.7) =>
    new T.MeshStandardMaterial({
      map: maps[name] ?? null,
      normalMap: maps[name + '-normal'] ?? null,
      normalScale: new T.Vector2(intensity, intensity),
      roughness: 0.9,
      side: T.DoubleSide,
      vertexColors: true,
    });
  const floor = layer(scene, material('litter'));
  // Pack the samples into the footpath. No decorative displacement under the soles.
  floor.grid(300, 104, (u, v, put) => {
    const a = -u * tau,
      r = v * 8 + v ** 12 * 12;
    const x = r * cos(a),
      z = radius + r * sin(a),
      edge = smooth(0.46, 1.63, abs(r - radius));
    const y = bed(x, z) + 0.047 * edge * sin(11 * x + z) * cos(9 * z - x);
    const k = light(x, y, z) * (0.69 + 0.13 * sin(3 * x + 5 * z)) * (1 - 0.44 * edge);
    put(x, y, z, x * 0.64, z * 0.64, k * (1 - 0.32 * edge), k * (0.81 + 0.38 * edge), k * 0.58);
  });
  const ground = floor.finish();
  if (site.effect === 'mud' || site.effect === 'drizzle') ground.material.roughness = 0.36;
  ground.receiveShadow = true;
  const moss = layer(scene, material('moss', 0.95));
  function boulder(x, z, size, h) {
    const y = bed(x, z) - 0.23 * h,
      phase = rand() * tau;
    moss.grid(11, 6, (u, v, put) => {
      const a = -u * tau,
        b = (v - 0.37) * 2.49;
      const r = size * cos(b) * (0.92 + 0.09 * sin(3 * a + phase) + 0.08 * cos(5 * a + b));
      const X = x + r * cos(a),
        Z = z + r * 0.73 * sin(a);
      const Y = y + h * (sin(b) + 0.08 * cos(a + phase) * cos(b));
      const k = light(X, Y, Z) * (0.22 + 0.7 * v);
      put(X, Y, Z, X * 0.85, Y * 0.71 + Z * 0.8, k * 0.76, k * 1.04, k * 0.52);
    });
  }
  const obstacles = [],
    trees = [];
  // Keep large trunks outside the walking strip.
  const bark = layer(scene, material('bark', 0.96));
  function tree(x, z, size) {
    const y = bed(x, z) - 0.18,
      phase = rand() * tau;
    const tilt = rand() - 0.5;
    trees.push({ x, z, y, size, phase, tilt });
    obstacles.push({ x, z, r: size * 1.7, top: y + 1.8 * size });
    bark.grid(28, 15, (u, v, put) => {
      const a = u * tau,
        h = v * (3 + v * 13),
        flutes = sin(7 * a + phase + 0.55 * h);
      const r =
        size *
        (0.87 +
          0.15 * cos(a * 3 + phase) +
          0.063 * flutes +
          0.036 * sin(13 * a + phase) +
          0.86 * exp(-h * 1.37)) *
        (1 - 0.019 * h);
      const X = x + cos(a) * r + 0.32 * tilt * h + 0.18 * sin(0.7 * h + phase),
        Z = z + sin(a) * r + 0.1 * cos(0.83 * h + phase);
      const k =
        Math.max(0.07, 0.44 + 0.26 * flutes + 0.14 * cos(4 * a) + 0.078 * sin(17 * a + h)) *
        light(X, y + h, Z);
      const green = 1 - smooth(0.25, 2.3, h + 0.42 * flutes);
      put(
        X,
        y + h,
        Z,
        Math.round(size * 5 + 1) * u,
        h * 0.77,
        k * (0.88 - 0.4 * green),
        k * (0.91 + 0.44 * green),
        k * 0.63,
      );
    });
    // Flared buttresses run into curved, moss-streaked roots.
    for (let i = 0; i < 8; i++) {
      const a = phase + (i * tau) / 8 + 0.33 * rand(),
        dx = cos(a),
        dz = sin(a);
      const len = size * (2.85 + 2.8 * rand()),
        h = size * (1.65 + 1.98 * rand());
      const curve = rand() - 0.5;
      bark.grid(10, 19, (u, t, put) => {
        const angle = u * PI,
          span = size * (0.078 + 0.54 * (1 - t) ** 2);
        const d = size * 0.41 + t * len;
        const w = cos(angle) * span + curve * size * sin(t * 5);
        const X = x + dx * d - dz * w,
          Z = z + dz * d + dx * w;
        const height =
          (h * (1 - t) ** 4 + 0.34 * size * (1 - t) + 0.09 * size * sin(9 * t + phase)) *
          (0.88 + 0.12 * cos(angle * 4));
        const Y = bed(X, Z) - 0.11 + sin(angle) * height * smooth(1, 2, verge(X, Z));
        if (u === 0.5 && height > 0.1 && verge(X, Z) > 1.28)
          obstacles.push({ x: X, z: Z, r: span + 0.18, top: Y });
        const ridge = sin(angle) ** 4;
        const k = light(X, Y, Z) * (0.25 + 0.53 * sin(angle)) * (0.85 + 0.15 * cos(19 * t + angle));
        put(
          X,
          Y,
          Z,
          1.4 * size * u,
          d * 0.69,
          k * (0.86 - 0.27 * ridge),
          k * (0.78 + 1.06 * ridge),
          k * 0.52,
        );
      });
    }
  }
  for (let i = 0; i < 27; i++) {
    const a = ((i + rand() * 0.72) * tau) / 27,
      r = 10.4 + rand() * 4.9;
    tree(
      r * cos(a),
      radius + r * sin(a),
      (site.effect === 'bamboo' ? 0.43 : site.effect === 'pine' ? 0.71 : 1) * (0.37 + rand() * 0.87),
    );
  }
  for (let i = 0; i < 195; i++) {
    const a = rand() * tau,
      r = i < 115 ? 6.12 + rand() * 3.2 : rand() * 3.14;
    const size = 0.08 + 0.75 * rand() ** 2;
    const x = r * cos(a),
      z = radius + r * sin(a);
    boulder(x, z, size, size * 0.68);
    if (size > 0.28) obstacles.push({ x, z, r: size, top: bed(x, z) + size * 0.56 });
  }
  const roots = bark.finish(),
    rocks = moss.finish();
  rocks.receiveShadow = roots.receiveShadow = rocks.castShadow = roots.castShadow = true;

  const leaves = layer(
    scene,
    new T.MeshLambertMaterial({ map: maps.understory ?? null, vertexColors: true, side: T.DoubleSide }),
  );
  const blades = layer(scene, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }));
  const fronds = [],
    broadLeaves = [];
  let fernIndex = 0,
    leafIndex = 0;
  function plant(x, z, size, fern) {
    const y = bed(x, z) - 0.018,
      phase = rand() * tau;
    if (fern) size *= site.fronds ?? 1;
    const shade = light(x, y, z) * (0.68 + 0.46 * rand());
    const count = fern ? 6 : 8;
    for (let j = 0; j < count; j++) {
      const a = phase + 2.4 * j + 0.3 * rand(),
        dx = cos(a),
        dz = sin(a);
      const len = size * (0.62 + 0.38 * rand()),
        rise = len * (0.32 + (0.65 * j) / count) * (fern ? 0.43 + 0.52 * smooth(0.64, 3.7, verge(x, z)) : 1);
      // A frond and all its leaflets rotate as a single unit around the stem.
      const start = fern ? fernIndex : leafIndex;
      const blade = { start, x, y, z, dx, dz, len, rise };
      (fern ? fronds : broadLeaves).push(blade);
      const point = (t, w, lift, k, put, u = 0, v = 0) => {
        const offset = w + sin(PI * t) * 0.094 * len;
        const X = x + len * dx * t - dz * offset,
          Z = z + len * dz * t + dx * offset;
        const Y = y + rise * sin(t * 2.54) + lift;
        const c = shade * k * (0.43 + 0.64 * t);
        if (fern) {
          fernIndex++;
          put(X, Y, Z, u, v, c * 0.25, c * 0.41, c * 0.037);
        } else {
          leafIndex++;
          put(X, Y, Z, u, v, c * 1.25, c * 1.19, c * 0.58);
        }
      };
      if (!fern) {
        leaves.grid(2, 7, (u, t, put) => {
          const side = 2 * u - 1,
            wide = 0.32 * len * Math.pow(sin(t * PI), 0.7);
          point(
            t,
            side * wide,
            -abs(side) * wide * 0.36,
            1.13 - 0.29 * side * dz,
            put,
            0.73 + 0.048 * t + 0.046 * side,
            0.835 + 0.1 * t - 0.025 * side,
          );
        });
        blade.end = leafIndex;
        continue;
      }
      blades.grid(1, 10, (u, t, put) => point(t, (u - 0.5) * len * 0.014, 0, 0.86, put));
      for (let i = 1; i <= 10; i++)
        for (const sign of [-1, 1]) {
          const t = i / 11,
            span = len * 0.158 * sin(PI * t) ** 0.64;
          blades.grid(2, 2, (u, v, put) => {
            const mid = u - 0.5;
            point(
              t + 0.126 * v + mid * 0.069 * (1 - v * v),
              v * span * sign,
              -span * (0.26 * v * v + 0.09 * abs(mid)),
              0.68 + 0.43 * v + 0.25 * u,
              put,
            );
          });
        }
      blade.end = fernIndex;
    }
  }
  for (let i = 0; i < 155; i++) {
    const a = rand() * tau,
      r = i < 111 ? 8.62 + rand() * 3.9 : rand() * 0.82;
    plant(r * cos(a), radius + r * sin(a), 0.32 + rand() * 0.98, false);
  }
  for (let i = 0; i < 46; i++) {
    const a = ((i + 0.81 * rand()) * tau) / 46,
      dir = i % 2 ? 1 : -1,
      size = 0.43 + 0.59 * rand();
    const r = radius + dir * (2.84 + size * 1.08 + 0.62 * rand());
    plant(r * cos(a), radius + r * sin(a), size, true);
  }
  // Low fronds overhang the footpath at different heights.
  for (let i = 0; i < 30; i++) {
    const a = -PI * 0.5 + ((i + 0.13) * tau) / 30;
    const r = radius + (i % 2 ? 1 : -1) * (0.386 + rand() * 0.23);
    plant(r * cos(a), radius + r * sin(a), 0.24 + 0.115 * rand(), true);
  }
  // Fill pockets between boulders with low foliage. Taller plants grow
  // beyond the camera circuit, keeping the path legible from either side.
  for (let i = 0; i < 89; i++) {
    const a = rand() * tau;
    const r = radius + (i % 2 ? 1 : -1) * (1.14 + rand() * 0.94);
    const x = r * cos(a),
      z = radius + r * sin(a);
    if (obstacles.some((o) => hypot(o.x - x, o.z - z) < o.r * 0.76)) continue;
    plant(x, z, 0.19 + rand() * 0.22, i % 3 === 0);
  }
  // Hanging creepers with folded leaves follow the shaded faces of the trunks.
  for (const { x, z, y, size, phase, tilt } of trees) {
    for (let j = 0; j < 5; j++) {
      const a = phase + j * 2.4,
        dx = cos(a),
        dz = sin(a),
        low = y + 0.48 + rand() * 2.8;
      const len = 2.8 + rand() * 3.6;
      const vine = (t, side, w, h, put, u, v) => {
        const r = size * (1.18 + 0.34 * exp(-t * len));
        const X = x + r * dx + tilt * 0.32 * (low + t * len) + 0.132 * sin(6 * t + a) - dz * w + dx * side;
        const Z = z + r * dz + 0.183 * cos(8 * t + phase) + dx * w + dz * side;
        const Y = low + t * len + h;
        const k = light(X, Y, Z) * (0.66 + 0.36 * sin(t * 73));
        put(X, Y, Z, u, v, k * 1.47, k * 1.34, k * 0.69);
      };
      leaves.grid(1, 18, (u, t, put) => vine(t, 0, (u - 0.5) * 0.018, 0, put, 0.74, 0.85));
      for (let i = 1; i < 23; i++) {
        const t = i / 23,
          sign = i % 2 ? 1 : -1,
          s = 0.05 + rand() * 0.18;
        leaves.grid(2, 3, (u, v, put) => {
          const side = 2 * u - 1,
            w = s * 0.45 * side * sin(PI * v);
          vine(
            t,
            s * 0.63 * v - 0.38 * abs(w),
            sign * s * 0.62 * v + w,
            -s * v,
            put,
            0.73 + 0.048 * v + 0.046 * side,
            0.835 + 0.1 * v - 0.025 * side,
          );
        });
      }
    }
  }
  const foliage = leaves.finish(),
    ferns = blades.finish();
  if (software) {
    // The software rasterizer has no shader fog or normal maps.
    for (const m of [roots, rocks, foliage, ferns]) {
      const { position, normal, color } = m.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        const dist = distance(position.getX(i), position.getZ(i));
        const sunlit = abs(
          normal.getX(i) * sunAxis.x + normal.getY(i) * sunAxis.y + normal.getZ(i) * sunAxis.z,
        );
        const shade = 0.6 + 0.65 * sunlit;
        const mist = 0.21 * smooth(6, 16, dist);
        color.setXYZ(
          i,
          shade * color.getX(i) + mist,
          shade * color.getY(i) + mist * 0.89,
          shade * color.getZ(i) + mist * 0.47,
        );
      }
    }
  }
  foliage.receiveShadow = ferns.receiveShadow = true;
  ferns.castShadow = foliage.castShadow = true;
  function wind(mesh, blades) {
    const p = mesh.geometry.attributes.position,
      base = p.array.slice();
    p.setUsage(T.DynamicDrawUsage);
    return (f, scale) => {
      const c = cos(f.angle),
        s = sin(f.angle);
      for (const { start, end, x, y, z, dx, dz, len, rise } of blades) {
        // A gentle breeze and local contact are the only inputs. Keep each
        // stem fixed and preserve the distances between all leaflet vertices.
        const breeze =
          (site.effect === 'drizzle' ? 0.066 : 0.038) * sin(1.5 * f.time - 0.59 * x + 0.96 * z + dx);
        const X = x + 0.78 * len * dx - f.x,
          Z = z + 0.78 * len * dz - f.z;
        const along = (X * c + Z * s) / scale,
          across = (Z * c - X * s) / scale;
        const high = (y + rise * 0.91 - f.y - f.jumpHeight) / scale;
        const contact =
          (1 - smooth(0.45, 1, abs(along))) *
          (1 - smooth(0.12, 0.33, abs(across))) *
          (1 - smooth(0.12, 0.29, abs(high - 0.18 + 0.12 * f.rest)));
        const tilt = breeze + contact * 0.32;
        const turn = contact * 0.47 * (dz * c - dx * s);
        const ct = cos(tilt),
          st = sin(tilt),
          ca = cos(turn),
          sa = sin(turn);
        for (let i = start; i < end; i++) {
          const k = i * 3,
            u = base[k] - x,
            h = base[k + 1] - y,
            v = base[k + 2] - z;
          const reach = u * dx + v * dz;
          const offset = reach * (ct - 1) + h * st;
          const a = u + dx * offset,
            b = v + dz * offset;
          p.setXYZ(i, x + ca * a - sa * b, y + h * ct - reach * st, z + sa * a + ca * b);
        }
      }
      p.needsUpdate = true;
    };
  }
  const sway = wind(foliage, broadLeaves),
    brush = wind(ferns, fronds);
  // Sun shafts have a fixed axis in world space. The translucent ribbon
  // turns around that axis so the beam is visible through a full orbit.
  const shafts = layer(
    scene,
    new T.MeshBasicMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      transparent: true,
      opacity: software ? 1 : 0.31,
      blending: T.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  const beams = [];
  for (let i = 0; i < 8; i++) {
    const angle = i * 2.4 + 0.31;
    const r = i === 0 ? 0 : 2.4 + rand() * 6.3;
    const x = i === 0 ? -0.92 : r * cos(angle),
      z = i === 0 ? 1.86 : radius + r * sin(angle);
    for (const width of [0.72, 0.16, 0.074]) {
      const X = x + rand() * 0.65,
        Z = z + rand() * 0.43;
      beams.push({ x: X, z: Z, width });
      shafts.grid(10, 8, (u, v, put) => {
        const strength =
          (width > 0.5 ? 0.105 : 0.064) *
          exp(-21 * (u - 0.5) ** 2) *
          smooth(0, 0.23, v) *
          (1 - smooth(0.61, 1, v));
        put(X, v * 7, Z, u, v, strength, strength * 0.65, strength * 0.22);
      });
    }
  }
  const rays = shafts.finish();
  rays.frustumCulled = false;
  const across = new T.Vector3();
  function illuminate() {
    const p = rays.geometry.attributes.position;
    let i = 0;
    for (const { x, z, width } of beams) {
      across
        .set(x - camera.position.x, -camera.position.y, z - camera.position.z)
        .cross(sunAxis)
        .normalize();
      for (let j = 0; j <= 8; j++)
        for (let k = 0; k <= 10; k++) {
          const d = (k / 10 - 0.5) * width * (2.7 - 0.2 * j),
            t = j * 0.95;
          p.setXYZ(
            i++,
            x + t * sunAxis.x + d * across.x,
            t * sunAxis.y + d * across.y,
            z + t * sunAxis.z + d * across.z,
          );
        }
    }
    p.needsUpdate = true;
  }
  const dust = new T.BufferGeometry();
  const grains = new T.BufferAttribute(new Float32Array(3 * 176), 3);
  dust.setAttribute('position', grains);
  const mist = new T.Points(
    dust,
    new T.PointsMaterial({
      color: 0xffdb83,
      size: 0.013,
      opacity: 0.67,
      transparent: true,
      depthWrite: false,
    }),
  );
  mist.userData.tint = [1, 0.87, 0.46];
  mist.frustumCulled = false;
  scene.add(mist);

  function clear(position, aim, scale, wide) {
    const ray = position.clone().sub(aim);
    const length = ray.length();
    // Widen the lens on narrow displays before the camera reaches a trunk.
    const limit = 3.04 + 2.25 * wide;
    const d = Math.min(length, limit);
    camera.fov = T.MathUtils.radToDeg(2 * Math.atan((Math.tan((31 * PI) / 360) * length) / d));
    position.copy(aim).addScaledVector(ray, d / length);
    // Keep a continuous low tracking angle above the verge. Never drive
    // plant geometry from the view, even in face mode or on a narrow phone.
    position.y = Math.max(position.y, aim.y + (0.185 + 0.11 * (1 - smooth(0.2, 0.85, scale))) * d);
    const dx = position.x - aim.x,
      dz = position.z - aim.z;
    for (let i = 1; i <= 12; i++) {
      const u = i / 12;
      position.y = Math.max(position.y, aim.y + (bed(aim.x + u * dx, aim.z + u * dz) + 0.046 - aim.y) / u);
    }
    for (const { x, z, r, top } of obstacles) {
      const u = T.MathUtils.clamp(((x - aim.x) * dx + (z - aim.z) * dz) / (dx * dx + dz * dz), 0.07, 1);
      const d = hypot(aim.x + dx * u - x, aim.z + dz * u - z);
      if (d > r + 1) continue;
      const y = (top + 0.26 - aim.y) * (1 - smooth(r, r + 0.8, d));
      position.y = Math.max(position.y, aim.y + y / u);
    }
  }
  const tracking = { camera, sun, dome, sunAxis, bed, clear };
  function update(f, percent, head, view, aspect) {
    follow(tracking, f, percent, head, view, aspect);
    const { scale } = growthAt(percent);
    sway(f, scale);
    brush(f, scale);
    illuminate();
    for (let i = 0; i < grains.count; i++) {
      const t = 0.24 * f.time + i * 3.77;
      const a = i * 2.4 + 0.044 * sin(t);
      const r = radius + 2.45 * sin(i * 43.3) + 0.12 * cos(t);
      grains.setXYZ(i, r * cos(a), 0.8 + 0.73 * sin(t * 0.62), radius + r * sin(a));
    }
    grains.needsUpdate = true;
    scene.updateMatrixWorld(true);
  }
  return { scene, camera, dome, ground, ferns, foliage, mist, sun, update, solids: [ground, rocks, roots] };
}
