import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { layer } from './habitat-scene.mjs';
const { sin, cos, PI, hypot, abs } = Math,
  tau = PI * 2;
function matte(map = null, add = false) {
  return new T.MeshBasicMaterial({
    map,
    vertexColors: true,
    side: T.DoubleSide,
    ...(add
      ? {
          blending: T.AdditiveBlending,
          transparent: true,
          depthWrite: false,
          forceSinglePass: true,
          fog: false,
        }
      : {}),
  });
}

export function formations({ scene, maps, site, track: { radius, bed }, rock, random, dry, wet }) {
  const { effect } = site;
  const lava = effect === 'lava',
    falls = effect === 'falls',
    cave = effect === 'cavern';
  const stones = layer(scene, rock.clone());
  const quartz = effect === 'quartz' ? layer(scene, matte()) : null;
  const moss = effect === 'lichen' || falls ? layer(scene, matte(maps.moss)) : null;
  // The contact solver samples the bed. Keep whole ridge outcrops outside
  // the swept width of the feet and curved tail, even at maximum growth.
  const clearance = site.family === 'ridge' ? 1.55 : 0;
  function clearRoute(x, z, extent) {
    if (!clearance) return [x, z];
    const r = hypot(x, z - radius);
    const gap = clearance + extent;
    // Compress the surrounding scatter so the rocks don't line up at the edge.
    const distance = abs(r - radius);
    if (distance >= radius) return [x, z];
    const offset = gap + distance * (1 - gap / radius);
    const target = r < radius ? radius - offset : radius + offset;
    if (!r) return [target, radius];
    return [x * target / r, radius + (z - radius) * target / r];
  }
  // Embed gravel and low weathered blocks in the surface.
  function stone(x, y, z, w, h, depth, phase) {
    const cols = w > 0.15 ? 15 : 6;
    const rows = w > 0.15 ? 7 : 3;
    const face = moss && random() < 0.56 ? moss : stones;
    face.grid(cols, rows, (u, t, put) => {
      const a = -tau * u;
      const vein = sin(26 * t + phase) + 0.45 * cos(53 * t + 0.3 * cos(a * 3));
      const profile = sin(PI * t) ** 0.61;
      const r = profile * (0.94 + 0.099 * cos(a * 3 + phase) + 0.079 * sin(a * 5));
      const X = x + w * (cos(a) * r + 0.13 * t * cos(phase)),
        Z = z + depth * (sin(a) * r + 0.13 * t * sin(phase));
      const Y = y + h * (2 * t - 1 + 0.071 * sin(a * 3 + phase) * profile);
      const k = 0.26 + 0.8 * t + 0.134 * sin(a + 1) + 0.07 * vein + 0.066 * sin(5 * a + phase);
      put(X, Y, Z, (X + Z) * 0.51, (Z * 0.42 + Y) * 0.56, k * (dry ? 1.29 : 1), k, k * (dry ? 0.76 : 1.05));
    });
  }
  for (let i = 0; i < 252; i++) {
    const a = random() * tau,
      r = Math.sqrt(random()) * 8.6;
    if (abs(r - radius) < 0.63) continue;
    const w = 0.026 + random() ** 3 * (r > 5.6 ? 0.47 : 0.25);
    const [x, z] = clearRoute(r * cos(a), radius + r * sin(a), Math.max(1.34 * w, quartz ? 0.31 : 0));
    const y = bed(x, z);
    const h = w * (0.24 + random() * 0.55);
    stone(x, y - 0.24 * h, z, w, h, w * 0.77, i);
    if (quartz && w > 0.214)
      for (let j = 0; j < 5; j++) {
        const angle = j * 2.4 + i,
          lean = random() * 0.19,
          len = 0.075 + random() * 0.13;
        quartz.grid(6, 3, (u, t, put, k) => {
          const d = t === 1 ? 0 : 0.028;
          const light = 0.143 + 0.25 * t + 0.15 * (k % 2);
          put(
            x + cos(angle) * lean * (0.45 + t) + d * cos(u * tau),
            y + t * len,
            z + sin(angle) * lean * (0.45 + t) + d * sin(u * tau),
            u,
            t,
            light * 0.75,
            light,
            light * 1.45,
          );
        });
      }
  }
  for (let i = 0; i < 90; i++) {
    const a = random() * tau,
      r = Math.sqrt(random()) * 7.1;
    for (let j = 0; j < 9; j++) {
      const x = r * cos(a) + random() * 0.47 - 0.235,
        z = radius + r * sin(a) + random() * 0.47 - 0.235,
        w = 0.008 + random() ** 3 * 0.046;
      const [px, pz] = clearRoute(x, z, 1.34 * w);
      stone(px, bed(px, pz), pz, w, w * 0.41, w * 0.84, i + j);
    }
  }
  // Short weathered ledges sit in individual groups. The long view
  // stays open on both sides of the valley.
  const front = -PI / 2 - site.yaw;
  const point = (a, d, s = 0) => [d * cos(a) - s * sin(a), d * sin(a) + s * cos(a)];
  const streams = [];
  const ledges = !wet || falls ? layer(scene, dry ? matte(maps.strata) : rock.clone()) : null;
  function shelf(angle, d, side, width, depth, top, phase) {
    const [x, z] = point(angle, d, side);
    const floor = Math.min(bed(x, z), -0.15) - 1.45;
    ledges.grid(64, 18, (u, v, put) => {
      const a = tau * u,
        split = 0.096 * sin(7 * a + phase) + 0.065 * sin(13 * a) + 0.043 * cos(23 * a + phase);
      const ledge = 0.038 * sin(23 * v + phase) + 0.032 * sin(39 * v + 0.61 * sin(a * 5));
      const base = (1 - 0.34 * v + split + ledge) * (1 - v ** 9);
      const along = width * (base * cos(a) + 0.17 * v);
      const back = depth * (base * sin(a) + 0.22 * v);
      const [X, Z] = point(angle, d + back, side + along);
      const y = floor + (top - floor) * v + base * (0.17 * sin(4 * a + phase) - 0.19 * cos(a));
      const k = (0.34 + 0.37 * v + 0.18 * cos(a - 1) + ledge * 1.4 + split * 0.42) * (dry ? 0.78 : 1);
      put(
        X,
        y,
        Z,
        (X + Z * 0.47) * 0.24,
        y * 0.32 + Z * 0.06,
        k,
        k * (dry ? 0.88 : 1.12),
        k * (dry ? 0.77 : 0.96),
      );
    });
  }
  if (dry) {
    for (const [i, dir] of [front + 0.88, front + 2.41, front - 1.44].entries()) {
      for (let j = 0; j < 6; j++) {
        const size = 1 + random() ** 1.6 * 2.7;
        shelf(
          dir,
          15 + random() * 5,
          j * 1.38 - 3.3,
          size * 1.38,
          1.45 + random(),
          size * 0.69 - 0.31,
          j + i,
        );
      }
    }
  } else if (!wet) {
    for (let j = 0; j < 13; j++) {
      const a = j * 2.4 + site.seed,
        r = 6.8 + random() * 3;
      const height = random() * 0.52;
      const width = 0.62 + random() * 0.99, depth = 0.47 + random() * 0.63;
      const [x, z] = clearRoute(...point(a, r), 1.36 * Math.max(width, depth));
      const top = Math.min(0.46, bed(x, z) + 0.12 + height);
      shelf(a, x * cos(a) + z * sin(a), z * cos(a) - x * sin(a), width, depth, top, j);
    }
  }
  if (cave || effect === 'arch') {
    // A natural bridge at the edge of an eroded bluff. The aperture
    // increases in the centre, fading into solid stone at either end.
    const a = front + (cave ? 0.42 : -0.33),
      d = 14.5;
    const span = cave ? 5.3 : 4.9;
    const arch = layer(scene, matte(maps.strata));
    arch.grid(90, 36, (u, v, put) => {
      const s = u * 2 - 1,
        b = tau * v;
      const edge = sin(7 * PI * s) * 0.053 + sin(17 * PI * s) * 0.021 + 0.11 * sin(3 * PI * s);
      const ceiling = (cave ? 2.27 : 1.68) + 0.47 * s + 0.24 * sin(4 * s) + edge;
      const opening = 1 - T.MathUtils.smoothstep(abs(s + 0.08), 0.27, 0.82);
      const underside = -1.55 + (cave ? 3.11 : 2.56) * opening + edge;
      const curve = (t) => Math.sign(t) * abs(t) ** 0.46;
      const y = T.MathUtils.lerp(underside, ceiling, 0.5 + 0.5 * curve(sin(b)));
      const shift = 0.22 * sin(2.3 * s) + 0.14 * sin(9 * s) + 0.055 * sin(19 * s) + 0.052 * sin(14 * y);
      const [X, Z] = point(a, d + shift + (1.15 + 1.22 * (1 - opening)) * curve(cos(b)), s * span);
      const k = 0.34 + 0.2 * sin(b) + 0.05 * sin(41 * s) + 0.08 * opening;
      put(X, y, Z, 3 * u + 0.072 * cos(b), 0.31 * y + 0.11 * cos(b), k, k * 0.88, k * 0.74);
    });
    arch.finish();
    for (const side of [-1, 1]) {
      shelf(a, d, side * (span - 0.64), 2.48, 2.45, 1.7 + side * 0.57, side);
      shelf(a, d - 1.63, side * span, 2.67, 1.65, 0.73, side + 0.63);
    }
  }
  if (falls || lava) {
    const a = front + (falls ? -0.316 : -0.325),
      d = 12.2;
    for (let j = 0; j < 6; j++) {
      const s = (j - 2.5) * 0.92;
      const h = (lava ? 1.24 : 1.45) + 0.29 * cos(j * 1.1) + 0.29 * random();
      shelf(a, d + 0.49, s, 1.49, 1.52, h, j);
      for (let t = 0; t < 9; t++) {
        const [x, z] = point(a, d - 0.7 - random() * 1.14, s + random() - 0.5);
        const w = 0.11 + random() ** 2 * 0.48;
        stone(x, bed(x, z) - 0.09, z, w * 1.34, 0.13 + w * 0.92, w, j + t);
      }
      if (j === 2 || j === 3) {
        // Start each stream inside the lip of the ledge and fan out
        // downhill. Narrow seams of exposed rock divide the flow.
        const [x, z] = point(a, d - 0.14, s + 0.16);
        const width = (j === 2 ? 0.83 : 0.42) * (lava ? 0.73 : 1);
        for (let b = 0; b < 13; b++) {
          const offset = ((b + 0.5) / 13 - 0.5) * width;
          const breadth = width * (0.035 + 0.149 * (0.5 + 0.5 * sin(b * 5.61 + j * 23)));
          streams.push({
            x: x - sin(a) * offset,
            z: z + cos(a) * offset,
            a,
            h: h + 0.02,
            w: breadth,
            phase: b * 3.21 + j * 1.32,
            offset,
          });
        }
      }
      if (j === 0 || j === 5) shelf(a, d - 0.5, s, 1.91, 1.11, 0.53, j);
    }
  }
  if (ledges) ledges.finish().name = 'Ledges';
  const wall = stones.finish();
  wall.name = 'Stones';
  wall.castShadow = wall.receiveShadow = true;
  if (quartz) quartz.finish().name = 'Quartz';
  if (moss) moss.finish().name = 'Mossy stones';
  if (cave) {
    const ray = layer(scene, matte(null, true));
    for (let i = 0; i < 6; i++)
      ray.grid(12, 5, (u, t, put) => {
        const [x, z] = point(
          front,
          1.2 + i * 0.28,
          (t - 0.32) * 4 + (u - 0.5) * (i ? 0.14 : 2.1) + 0.31 * sin(i * 7),
        );
        const k = sin(PI * u) ** 2 * (0.031 + 0.087 * t);
        put(x, t * 3, z, u, t, k, k * 0.81, k * 0.42);
      });
    ray.finish();
  }
  if (!streams.length) return;
  const sheet = layer(scene, matte(null, true));
  // Break the solid curtain into uneven strands, then spread the spray
  // out from the impact point along the surface of the pool.
  for (const { x, z, a, h, w, phase, offset } of streams) {
    sheet.grid(5, 24, (u, t, put) => {
      const s =
        (u - 0.5) * w * (1 + 0.54 * t * t + 0.21 * sin(phase + 12 * t)) +
        offset * t * 0.58 +
        0.031 * sin(phase + 4 * t) * t;
      const r = (1.18 + 0.12 * sin(phase)) * t ** 0.58 + 0.025 * sin(u * 5 + phase);
      const k = (0.29 + 0.16 * sin(phase) + 0.12 * sin(phase + u * 2) + 0.16 * t) * sin(PI * u) ** 0.56;
      put(
        x - r * cos(a) - s * sin(a),
        h * (1 - t) - 0.08 - 0.049 * sin(phase),
        z - r * sin(a) + s * cos(a),
        u * 0.052 + phase,
        t,
        k * (lava ? 2.91 : 0.58),
        k * (lava ? 1.12 * k : 0.91),
        k * (lava ? 0.054 : 1.17),
      );
    });
  }
  if (falls)
    for (const { x, z, a, w, offset } of streams) {
      if (abs(offset) > 0.001) continue;
      sheet.grid(46, 12, (u, v, put) => {
        const angle = tau * u,
          d = (w + 0.81) * v * (1 + 0.16 * cos(9 * angle) + 0.083 * sin(19 * angle));
        const k = (1 - v) ** 2 * (0.61 + 0.12 * cos(120 * d + sin(51 * angle)));
        put(
          x - 1.18 * cos(a) + d * cos(angle),
          0.013 + 0.073 * (1 - v) ** 3,
          z - 1.18 * sin(a) + d * sin(angle),
          u,
          v,
          0.56 * k,
          0.82 * k,
          k,
        );
      });
    }
  if (lava) {
    const bounce = new T.PointLight(0xff470c, 3.8, 4);
    bounce.position.set(0, 0.18, -1.52);
    scene.add(bounce);
    // Narrow fractures branch through the rock in world coordinates.
    for (let j = 0; j < 9; j++)
      sheet.grid(106, 6, (u, v, put) => {
        const t = u * 2 - 1,
          a = j * 2.4 + 0.45;
        const w = sin(PI * u) ** 0.47;
        const s = 0.17 * sin(9 * t + a) + 0.043 * sin(31 * t) + 0.022 * sin(81 * t + j);
        const [x, z] = point(a, 4.64 + 0.56 * (j % 3) + s + 0.11 * w * v, t * 2.2);
        const k = w * sin(PI * v) ** 2;
        put(x, bed(x, z) + 0.008, z, u, v, k * 1.78, k * 0.36, k * 0.023);
      });
  }
  const water = sheet.finish();
  water.renderOrder = 2;
  water.name = lava ? 'Lava' : 'Cascade';
  water.userData.reflect = true;
  const { color, uv } = water.geometry.attributes,
    base = color.array.slice();
  return ({ time }) => {
    for (let i = 0; i < color.count; i++) {
      const k =
        0.72 +
        0.19 * sin(uv.getX(i) * 56 + uv.getY(i) * 29 - time * (lava ? 2 : 13)) +
        0.13 * cos(uv.getX(i) * 68 + uv.getY(i) * 56 - time * (lava ? 3 : 9));
      color.setXYZ(i, k * base[3 * i], k * base[3 * i + 1], k * base[3 * i + 2]);
    }
    color.needsUpdate = true;
  };
}

export function vegetation({ scene, site, track: { bed, radius }, maps, random, dry, wet }) {
  const { effect } = site;
  if (effect === 'lava' || effect === 'cavern') return;
  const meadow = effect === 'meadow',
    agave = effect === 'agave',
    palm = effect === 'palm';
  const gold = meadow || palm || dry || effect === 'dusk';
  const rush = effect === 'rushes',
    lilies = effect === 'moonlight';
  const grass = layer(scene, matte()),
    clusters = [];
  let count = 0;
  function leaf(x, y, z, a, len, height, width, arch, c) {
    grass.grid(2, 4, (u, v, put) => {
      const side = u * 2 - 1,
        w = width * side * (0.12 * (1 - v) + sin(PI * v) ** 0.74);
      const k = (0.35 + 0.9 * v + 0.16 * side) * (1 - 0.36 * abs(side));
      put(
        x + cos(a) * len * v - sin(a) * w,
        y + height * v + arch * sin(PI * v) - 0.46 * abs(w),
        z + sin(a) * len * v + cos(a) * w,
        u,
        v,
        k * c[0],
        k * c[1],
        k * c[2],
      );
    });
    count += 15;
  }
  if (palm) {
    const trunks = layer(scene, matte(maps.seaside_rock));
    for (let i = 0; i < 6; i++) {
      const a = -PI / 2 - site.yaw + (i < 3 ? -0.46 : 2.32) + 0.135 * (i % 3) + 0.043 * random(),
        r = 9.8 + random() * 1.75;
      const x = r * cos(a),
        z = radius + r * sin(a),
        h = 1.9 + random() * 2.45;
      const lean = 1.29 * cos(i * 3);
      trunks.grid(8, 30, (u, v, put) => {
        const w = 0.16 * (1 - 0.61 * v),
          k = 0.49 + 0.21 * cos(tau * u) + 0.14 * cos(v * 94);
        put(
          x + w * sin(tau * u) + lean * v * v,
          (h + 6) * v - 6,
          z + w * cos(tau * u),
          u,
          4 * v,
          k,
          k * 0.79,
          k * 0.41,
        );
      });
      for (let j = 0; j < 10; j++) {
        const angle = 2.4 * j + i;
        const len = 1.65 + random() * 1.27;
        const c = [0.112 + random() * 0.11, 0.19 + random() * 0.13, 0.046];
        const rise = random() * 1.45 - 1.42;
        for (let k = 0; k < 16; k++) {
          const t = k / 16;
          const X = x + lean + cos(angle) * t * len,
            Z = z + sin(angle) * t * len,
            Y = h + rise * t + 0.75 * sin(PI * t);
          for (const side of [1, -1])
            leaf(X, Y, Z, angle + side * 0.98, 0.59 * (1 - t ** 3), -0.48 * (1 - t * t), 0.087, 0.16, c);
        }
      }
    }
    trunks.finish();
  }
  // Broad patches follow the bank and the damp seams in the soil. Stems
  // stay short near the animal, with taller seed heads grouped in the lees.
  const n = wet ? 650 : agave ? 346 : meadow ? 595 : 386;
  const rows = wet ? 9 : agave ? 14 : 7;
  for (let i = 0; i < n; i++) {
    const a = tau * random();
    const far = wet && i % 3 === 0;
    const r = far ? 9 + random() * 9 : Math.sqrt(random()) * (wet ? 6.4 : agave ? 7.2 : 9.2);
    const x = r * cos(a),
      z = radius + r * sin(a),
      y = bed(x, z) - 0.011;
    const verge = T.MathUtils.smoothstep(abs(radius - r), 0.31, 0.98);
    const patch = 0.44 * cos(2.2 * x + z) + 0.36 * sin(3.6 * z - x) + 0.22 * cos(7.1 * x - 2 * z);
    if ((!far && patch < -0.32) || (!verge && agave)) continue;
    const h =
      (far ? 0.81 : agave ? 0.41 : rush ? 0.49 : meadow ? 0.52 : 0.35) *
      (0.31 + 0.69 * random()) *
      (0.19 + 0.81 * verge);
    if (wet && y + h < 0.019) continue;
    const tint = 0.64 + 0.32 * random() + 0.3 * patch;
    const c = agave
      ? [0.055, 0.194, 0.123]
      : gold
        ? [0.415, 0.296, 0.082]
        : wet
          ? [0.164, 0.264, 0.046]
          : [0.246, 0.299, 0.102];
    const start = count;
    for (let j = 0; j < rows; j++) {
      const b = j * 2.4 + a,
        span = h * (0.19 + random() * 0.62);
      const w = agave ? h * 0.103 : wet ? 0.009 : 0.006;
      leaf(
        x,
        y,
        z,
        b,
        span,
        h * (0.19 + random() * 0.83),
        w,
        agave ? h * 0.21 : h * 0.24,
        c.map((v) => v * tint),
      );
    }
    if (meadow || wet) clusters.push({ x, z, start, end: count });
  }
  // Low, fine cover softens the transition from the near ground to the hills.
  for (let i = 0; i < (wet ? 100 : dry ? 42 : 148); i++) {
    const a = random() * tau,
      r = wet ? 12 + random() * 5 : 5.4 + random() * 4.5;
    const X = r * cos(a),
      Z = radius + r * sin(a);
    const size = 0.19 + random() * 0.27;
    const c = wet ? [0.106, 0.158, 0.043] : gold ? [0.31, 0.236, 0.079] : [0.234, 0.235, 0.084];
    for (let j = 0; j < 24; j++) {
      const x = X + 0.96 * random() - 0.48,
        z = Z + 0.83 * random() - 0.42;
      const h = size * (0.2 + 0.8 * random()),
        y = bed(x, z) - 0.037;
      if (wet && y + h < 0) continue;
      leaf(x, y, z, j * 2.4, h * 0.61, h, 0.021, h * 0.18, c);
    }
  }
  const blades = grass.finish();
  blades.name = 'Grasses';
  blades.castShadow = true;
  const pos = blades.geometry.attributes.position;
  const original = pos.array.slice();
  let pads;
  if (lilies) {
    const flowers = layer(scene, matte());
    for (let i = 0; i < 107; i++) {
      const a = random() * tau,
        r = radius + (i % 2 ? 1 : -1) * (0.81 + random() * 2.75);
      const x = r * cos(a),
        z = radius + r * sin(a),
        w = 0.083 + random() * 0.17;
      flowers.grid(22, 2, (u, t, put) => {
        const b = a + u * 6;
        put(x + w * t * cos(b), 0.008 + 0.012 * t * t, z + w * t * sin(b), u, t, 0.085, 0.31, 0.092);
      });
      if (i % 3) continue;
      for (let j = 0; j < 12; j++) {
        const angle = j * 2.4,
          span = w * (j % 2 ? 0.46 : 0.29);
        flowers.grid(2, 4, (u, t, put) => {
          const d = 0.042 * (2 * u - 1) * sin(t * PI);
          put(
            x + cos(angle) * span * t - sin(angle) * d,
            0.017 + (0.038 + span) * t * t,
            z + sin(angle) * span * t + cos(angle) * d,
            u,
            t,
            1.7,
            0.64 + 0.56 * t,
            1.52,
          );
        });
      }
    }
    const waterLilies = flowers.finish();
    waterLilies.name = 'Lilies';
    pads = waterLilies.geometry.attributes.position;
  }
  const baseY = pads ? Array.from({ length: pads.count }, (_, i) => pads.getY(i)) : null;
  if (!clusters.length && !pads) return;
  return ({ time, x, z, angle, jumpHeight }, scale) => {
    for (const tuft of clusters) {
      const dx = tuft.x - x,
        dz = tuft.z - z;
      const cross = dz * cos(angle) - dx * sin(angle);
      const along = dx * cos(angle) + dz * sin(angle);
      const bend = rush ? Math.max(0, 1 - hypot(cross, along * 0.53, jumpHeight) / (0.81 * scale)) : 0;
      const wind = 0.069 * sin(time * 1.63 + tuft.x + tuft.z * 0.7) + 0.018 * sin(3 * time + tuft.z);
      const press = bend * 0.31 * Math.tanh(12 * cross);
      for (let i = tuft.start; i < tuft.end; i++) {
        const weight = (Math.floor(((i - tuft.start) % 15) / 3) / 4) ** 2;
        pos.setXYZ(
          i,
          original[3 * i] + weight * (wind - press * sin(angle)),
          original[3 * i + 1] - weight * bend * 0.15,
          original[3 * i + 2] + weight * press * cos(angle),
        );
      }
    }
    pos.needsUpdate = true;
    if (pads) {
      for (let i = 0; i < pads.count; i++) {
        const d = hypot(pads.getX(i) - x, pads.getZ(i) - z);
        pads.setY(
          i,
          baseY[i] +
            0.005 * sin(time * 1.7 + pads.getX(i) * 6) +
            0.022 * Math.max(0, 1 - d / scale) * cos(d * 14 - time * 4),
        );
      }
      pads.needsUpdate = true;
    }
  };
}
