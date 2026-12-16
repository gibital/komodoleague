import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { layer } from './habitat-scene.mjs';
import { noise, random } from './clearing-world.mjs';

const { sin, cos, PI, abs, exp } = Math;
const tau = 2 * PI;
const smooth = T.MathUtils.smoothstep;
const randSite = random('Riverbend islands');
export const groves = [
  [-20, 1],
  [-16, -5],
  [-10, 4],
  [-6, -10],
  [-3.9, -2.5],
  [5.6, 1.6],
  [11, -5],
  [16, 4],
  [22, -3.8],
  [24, 10],
  [1.6, 6.6],
  [-16, 10.2],
].map(([x, z]) => ({ x, z, r: 1.78 + randSite() * 0.45 }));

// A bend in the shelf lets the current drop into the lagoon below it.
export const channel = (z) => 2.1 * sin(0.34 * z + 0.5) - 0.32 * z;
export const width = (z) =>
  1.35 + 0.29 * cos(1.07 * z + 1) + 0.12 * sin(2.4 * z) + 1.7 * exp(-0.12 * (z + 16) ** 2);
export const shore = (x, z) => abs(x - channel(z)) - width(z);
export function ground(x, z) {
  const d = shore(x, z) + 0.16 * (noise(3 * x, 3 * z) - 0.5);
  const bank = smooth(d, -0.46, 0.63);
  const range = Math.max(abs(x) - 28, abs(z) - 12);
  const hillside = smooth(range, 0, 13);
  const highland = smooth(range, 6, 48);
  const gap = smooth(d, 0, 10);
  const approach = smooth(-z, 17, 22);
  const terrace = approach * (2.4 + 1.1 * noise(0.21 * x, 0.23 * z));
  return (
    -0.18 +
    bank * (0.31 + 0.07 * noise(x, z)) +
    smooth(d, 0.3, 2.8) *
      (0.15 * noise(x * 0.45, z * 0.45) + 0.028 * noise(2 * x, 2 * z) + 0.46 * noise(x * 0.105, z * 0.11)) +
    terrace +
    gap *
      (hillside * (0.35 + 2.2 * noise(x * 0.19, z * 0.17)) +
        highland *
          (0.4 + 10 * noise(x * 0.044, z * 0.04) + 2 * noise(x * 0.13, z * 0.14)) *
          (1 - 0.88 * smooth(z, 12, 31)))
  );
}

// Four graded strips continue the exact perimeter of the high resolution
// walking surface out to the mountain ridges. No camera-relative geometry.
export function landscape(scene, maps) {
  const rand = random('Riverbend rainforest');
  const material = (map, normalMap) =>
    new T.MeshStandardMaterial({
      map: map ?? null,
      normalMap: normalMap ?? null,
      normalScale: new T.Vector2(0.66, 0.66),
      roughness: 0.89,
      vertexColors: true,
      side: T.DoubleSide,
    });
  const slopes = layer(scene, material(maps.moss));
  for (const sign of [-1, 1])
    for (const side of [false, true]) {
      slopes.grid(side ? 228 : 396, 39, (u, v, put) => {
        const distance = 13 * v + 154 * v ** 3.5;
        const a = (u * 2 - 1) * sign * (side ? 1 : -1);
        const x = (side ? sign : a) * (33 + distance),
          z = (side ? a : sign) * (19 + distance);
        const y = ground(x, z);
        const k =
          (0.42 + 0.61 * noise(x * 0.35, z * 0.37)) *
          (0.83 + 0.18 * sin(x + 0.41 * z)) *
          (1 - 0.35 * smooth(distance, 6, 22));
        put(x, y, z, x * 0.26, z * 0.23 + y * 0.12, k * 0.68, k * 0.99, k * 0.54);
      });
    }
  const hills = slopes.finish();
  hills.name = 'Rainforest watershed';
  hills.receiveShadow = true;
  const rock = layer(scene, material(maps.seaside_rock, maps['seaside_rock-normal']));
  const bark = layer(scene, material(maps.bark));
  const crowns = layer(
    scene,
    new T.MeshLambertMaterial({ map: maps.understory ?? null, side: T.DoubleSide, vertexColors: true }),
  );
  const grass = layer(scene, new T.MeshLambertMaterial({ side: T.DoubleSide, vertexColors: true }));

  function crag(x, z, r, h, base = ground(x, z), d = r * 0.81) {
    const phase = rand() * tau;
    rock.grid(12, 7, (u, v, put) => {
      const a = u * tau;
      const profile =
        (0.82 + 0.18 * sin(3 * a + phase) + 0.083 * cos(7 * a + phase + v * 3)) *
        (1 - 0.48 * v ** 2.8) *
        (v === 1 ? 0 : 1);
      const X = x + r * (cos(a) * profile + 0.12 * v * sin(phase)),
        Z = z + d * sin(a) * profile;
      const Y =
        v === 0
          ? Math.min(ground(X, Z) - 1.4, base - h * 0.4)
          : base + h * (1.38 * v - 0.38 + 0.127 * cos(a * 3 + phase) * profile + 0.15 * cos(a) * profile);
      const k = (0.85 + 0.95 * v + 0.34 * sin(phase + 3 * a)) * (0.78 + 0.32 * sin(v * 18 + phase));
      const moss = smooth(v + 0.28 * cos(a * 3 + phase), 0.48, 1);
      put(
        X,
        Y,
        Z,
        (X + 0.38 * Z) * 0.47,
        (Y + 0.48 * Z) * 0.54,
        k * (0.79 - 0.32 * moss),
        k * (0.78 + 0.3 * moss),
        k * (0.73 - 0.31 * moss),
      );
    });
  }
  // Tapered trunks and curved fronds share two batches across the forest.
  function palm(x, z, h, near) {
    const y = ground(x, z) - 0.64,
      angle = rand() * tau;
    const lean = h * (0.07 + rand() * 0.23),
      r = h * (0.021 + 0.015 * rand());
    const X = x + cos(angle) * lean,
      Z = z + sin(angle) * lean;
    bark.grid(near ? 10 : 6, near ? 12 : 5, (u, t, put) => {
      const a = tau * u,
        radius = r * (1.08 - 0.51 * t + 0.77 * exp(-13 * t) + 0.13 * cos(a * 5 + 0.6 * t));
      const k = (0.6 + 0.12 * cos(a * 5) + 0.3 * t) * (1 - 0.23 * cos(57 * t));
      put(
        x + cos(a) * radius + cos(angle) * lean * t ** 1.5,
        y + t * h,
        z + sin(a) * radius + sin(angle) * lean * t ** 1.5,
        u,
        h * t * 0.73,
        k * 1.25,
        k * 1.19,
        k * 0.82,
      );
    });
    const count = near ? 14 : 8;
    for (let j = 0; j < count; j++) {
      const a = angle + j * 2.4,
        dx = cos(a),
        dz = sin(a),
        age = j / count;
      const length = h * (0.27 + rand() * 0.23) * (0.55 + age * 0.63);
      const shade = 0.62 + rand() * 0.36;
      crowns.grid(2, near ? 7 : 4, (u, t, put) => {
        const side = 2 * u - 1;
        const w = length * (0.13 + 0.08 * age) * sin(PI * t) ** 0.61;
        const k = shade * (0.6 + 0.55 * t + 0.18 * abs(side));
        const reach = length * t;
        const height =
          length * ((1.39 - 1.65 * age) * t - 0.63 * t * t + 0.27 * sin(t * PI)) - 0.39 * w * abs(side);
        put(
          X + dx * reach - dz * w * side,
          y + h + height,
          Z + dz * reach + dx * w * side,
          0.716 + t * 0.05 + side * 0.046,
          0.835 + t * 0.1 - side * 0.025,
          k * 0.98,
          k * 1.22,
          k * 0.64,
        );
      });
    }
  }

  for (let i = 0; i < 280; i++) {
    const x = rand() * 111 - 55.5,
      z = rand() * 80 - 55;
    if ((abs(x) < 31 && z > -16) || shore(x, z) < 1.7) continue;
    const back = z < -21;
    if (back && rand() < 0.18) crag(x, z, 1.4 + rand() * 1.7, 1 + rand() * 1.2);
    palm(x, z, (back ? 4.3 : 2.5) + rand() * (back ? 9 : 5.7), !back);
  }
  for (let i = 0; i < 62; i++) {
    const x = rand() * 83 - 41.5,
      z = -16 - rand() * 7;
    if (shore(x, z) > 1.5) crag(x, z, 0.74 + rand() * 1.9, 0.6 + rand() * 2.1);
  }
  for (const { x, z, r } of groves) {
    const s = (r - 0.81) * (0.59 + rand() * 0.47);
    crag(x, z, s, s * (0.55 + rand() * 0.66));
    for (let j = 0; j < 5; j++) {
      const a = j * 2.4;
      crag(
        x + 0.74 * s * cos(a),
        z + 0.7 * s * sin(a),
        s * (0.18 + rand() * 0.25),
        s * (0.17 + rand() * 0.48),
      );
    }
  }
  // A staggered ledge over the source pool. The spillway covers its lip.
  const lip = channel(-17);
  for (let i = -4; i <= 4; i++) {
    crag(lip + i * 1.58, -19.24 + rand() * 0.43, 1.74, abs(i) < 2 ? 3.45 : 3.31 + rand() * 2.2, 0, 1.48);
  }
  // Rounded, overlapping leaf fans form the understory. Use the four
  // transparent plant textures as curved foliage rather than vertical cards.
  const bushes = layer(
    scene,
    new T.MeshLambertMaterial({
      map: maps.understory ?? null,
      side: T.DoubleSide,
      vertexColors: true,
      alphaTest: 0.42,
    }),
  );
  function bush(x, z, r, y = ground(x, z)) {
    const phase = rand() * tau,
      kind = rand() < 0.4 ? 0 : 1;
    const green = 0.4 + rand() * 0.54;
    for (let i = 0; i < 3; i++) {
      const a = phase + (i * tau) / 3,
        dx = cos(a),
        dz = sin(a);
      const atlasX = rand() < 0.5 ? 0 : 0.5,
        atlasY = kind * 0.5;
      bushes.grid(3, 3, (u, v, put) => {
        const s = (u - 0.5) * r * 1.91,
          t = r * v * (0.86 - 0.39 * v + 0.33 * cos((u - 0.5) * PI));
        const k = (0.24 + v * 0.82) * green;
        put(
          x + dx * t - dz * s,
          y + r * (1.21 * v - 0.2 - 0.55 * (u - 0.5) ** 2),
          z + dz * t + dx * s,
          atlasX + u * 0.5,
          atlasY + v * 0.5,
          k * 0.84,
          k,
          k * 0.64,
        );
      });
    }
  }
  for (let i = 0; i < 1440; i++) {
    const x = rand() * 108 - 54,
      z = rand() * 93 - 57;
    if (z > -16.4 && z < 17 && abs(x) < 32) continue;
    if (shore(x, z) < 1.3 || (z < -14 && z > -23 && abs(x - lip) < 4)) continue;
    const s = (1.1 + rand() * 2.98) * (0.49 + 0.51 * smooth(abs(z), 17, 29));
    bush(x, z, s);
  }
  for (let i = 0; i < 250; i++) {
    const x = rand() * 71 - 35.5,
      z = -14.8 - rand() * 9;
    if (abs(x - lip) > 2.63) bush(x, z, 0.46 + rand() * 1.65);
  }
  // Extend the estuary below the playable bank into the foreground
  // of the phone overview. Keep tall crowns away from the flight path.
  for (let i = 0; i < 640; i++) {
    const x = rand() * 110 - 55,
      z = 26 + rand() * 81;
    if (shore(x, z) < 2) continue;
    bush(x, z, 1.7 + rand() * 2.24 + smooth(z, 29, 52) * rand() * 5);
  }
  for (let i = 0; i < 60; i++) {
    const x = rand() * 63 - 31.5,
      z = rand() * 25 - 12.5;
    if (shore(x, z) > 0.31 && shore(x, z) < 1.12) bush(x, z, 0.33 + rand() * 0.65);
  }
  for (let i = 0; i < 44; i++) {
    const x = rand() * 60 - 30,
      z = 16 + rand() * 5;
    if (shore(x, z) > 1.1) bush(x, z, 0.6 + rand() * 1.5);
  }
  for (let i = 0; i < 850; i++) {
    const z = rand() * 35 - 17.5;
    const x = i < 220 ? channel(z) + (rand() < 0.5 ? -1 : 1) * (width(z) + rand() * 0.7) : rand() * 63 - 31.5;
    if (shore(x, z) < 0.07) continue;
    const h = (i < 220 ? 0.15 : 0.055) + rand() ** 2 * (i < 220 ? 0.47 : 0.145);
    for (let j = 0; j < 7; j++) {
      const a = rand() * tau,
        bend = h * (0.14 + 0.58 * rand()),
        height = h * (0.57 + 0.63 * rand());
      const X = x + cos(a) * rand() * 0.23,
        Z = z + sin(a) * rand() * 0.23,
        Y = ground(X, Z) - 0.025;
      grass.grid(1, 3, (u, t, put) => {
        const w = (u - 0.5) * (0.008 + 0.11 * height) * (1 - t * t);
        const k = (0.28 + 0.78 * t) * (0.6 + 0.48 * rand());
        put(
          X + cos(a) * bend * t * t + sin(a) * w,
          Y + height * t,
          Z + sin(a) * bend * t * t - cos(a) * w,
          u,
          t,
          k * 0.34,
          k * 0.52,
          k * 0.065,
        );
      });
    }
  }
  for (const [batch, name] of [
    [bushes, 'Canopy'],
    [rock, 'Basalt shelves'],
    [bark, 'Palm trunks'],
    [crowns, 'Fronds'],
    [grass, 'Sedges'],
  ]) {
    const mesh = batch.finish();
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = batch !== grass && batch !== bushes;
    if (batch === crowns || batch === grass) {
      const p = mesh.geometry.attributes.position,
        uv = mesh.geometry.attributes.uv;
      const flex = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) {
        flex[i] = batch === grass ? uv.getY(i) * 0.37 : Math.max(0, (uv.getY(i) - 0.85) * 17);
      }
      mesh.geometry.setAttribute('flex', new T.BufferAttribute(flex, 1));
    }
  }
}

// Thin strands follow a ballistic arc from the rock lip into the pool.
// A moving foam pattern is attached to the stream, never the screen.
export function waterfall(scene, cpu) {
  const rand = random('Riverbend falls');
  const lip = channel(-17),
    water = layer(
      scene,
      new T.MeshBasicMaterial({
        side: T.DoubleSide,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        fog: false,
      }),
    );
  for (let j = 0; j < 31; j++) {
    const offset = ((j % 3) - 1) * 1.22 + (rand() - 0.5) * 0.83,
      w = 0.068 + rand() * 0.27;
    const height = 3.42 - 0.14 * abs(offset),
      flow = 2.56 + rand() * 0.53;
    water.grid(4, 18, (u, t, put) => {
      const x = lip + offset * (1 + 0.12 * t) + (u - 0.5) * w * (1 + 0.66 * t) + 0.026 * sin(12 * t + j);
      const k = sin(u * PI) ** 0.7 * (0.029 + 0.11 * rand()) * (0.46 + 0.8 * t);
      put(
        x,
        height * (1 - t * t) - 0.04,
        -18.79 + flow * t + 0.055 * sin(j + u * 5),
        u + j,
        t,
        k * 0.58,
        k * 0.88,
        k,
      );
    });
  }
  for (let j = 0; j < 18; j++) {
    const x = lip + 3.89 * (rand() - 0.5),
      z = -15.97 + rand() * 0.52;
    water.grid(19, 5, (u, t, put) => {
      const a = u * tau,
        r = t * (0.69 + 0.18 * cos(a * 5 + j));
      const k = (1 - t) * (0.026 + rand() * 0.08);
      put(x + cos(a) * r, 0.012 + 0.15 * (1 - t) ** 2, z + sin(a) * r, u + j, t, k * 0.65, k * 0.97, k);
    });
  }
  const falls = water.finish();
  falls.name = 'Split falls';
  falls.renderOrder = 2;
  falls.material.forceSinglePass = true;
  falls.material.opacity = 0.42;
  const { color, uv } = falls.geometry.attributes;
  const base = color.array.slice();
  const drift = cpu ? null : spray(scene, rand, lip);
  return (time) => {
    const t = cpu ? 0 : time;
    drift?.(time);
    for (let i = 0; i < color.count; i++) {
      const k =
        0.71 +
        0.32 * sin(uv.getY(i) * 44 - t * 18 + uv.getX(i) * 13) +
        0.26 * cos(uv.getY(i) * 23 - t * 11 + uv.getX(i) * 17);
      color.setXYZ(i, base[i * 3] * k, base[i * 3 + 1] * k, base[i * 3 + 2] * k);
    }
    color.needsUpdate = true;
  };
}

// A low veil of spray grows out of the plunge pool and drifts downstream.
function spray(scene, rand, lip) {
  const mist = layer(
    scene,
    new T.MeshBasicMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
        fog: false,
    }),
  );
  for (let i = 0; i < 12; i++) {
    const x = lip + (rand() - 0.5) * 4,
      z = -16 + rand() * 1.22,
      r = 0.65 + rand() * 0.72;
    mist.grid(8, 6, (u, t, put) => {
      const k = sin(PI * u) ** 2 * sin(PI * t) ** 2 * (0.002 + rand() * 0.005);
      put(x + r * (u - 0.5) * 2, t * r - 0.06, z + 0.36 * t, u, t, k * 0.79, k * 0.96, k);
    });
  }
  const cloud = mist.finish();
  cloud.material.forceSinglePass = true;
  cloud.renderOrder = 3;
  const pos = cloud.geometry.attributes.position,
    rest = pos.array.slice();
  return (time) => {
    for (let i = 0; i < pos.count; i++) {
      const x = rest[i * 3],
        y = rest[i * 3 + 1],
        z = rest[i * 3 + 2];
      const phase = time * 1.51 + z * 13 + x * 0.52;
      pos.setXYZ(i, x + 0.22 * sin(phase), y * (1 + 0.22 * cos(phase)), z + 0.18 * sin(phase * 0.74));
    }
    pos.needsUpdate = true;
  };
}
