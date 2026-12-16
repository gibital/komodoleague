import { tidalReflection } from './tidal-reflection.mjs';
import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { circuit, follow, layer } from './habitat-scene.mjs';
import { growthAt } from './review-growth.mjs';
import { waterSurface, footRipples } from './coast-water.mjs';

const { PI, sin, cos, hypot } = Math;
const tau = 2 * PI,
  radius = 3.7;
const smooth = (a, b, x) => T.MathUtils.smoothstep(x, a, b);
const sunAxis = new T.Vector3(-0.24, 0.22, -0.94).normalize();
const level = 0;
function bed(x, z) {
  const inset = Math.abs(hypot(x, z - radius) - radius);
  // A shallow, gently sloped sandbar with a few dry stretches.
  return (
    -0.018 +
    0.012 * sin(1.6 * x + z) +
    0.009 * sin(2.3 * z - x) +
    0.054 * smooth(0.4, 1, sin(0.9 * z - 0.42 * x)) -
    0.55 * smooth(0.78, 2.54, inset) +
    0.006 * sin(4 * x + 1.8 * z) +
    0.0027 * sin(13 * x + 4 * z) * cos(17 * z - 7 * x)
  );
}
export const inlet = circuit(radius, bed);
// One continuous turn of the cloud band. The photographed land below it
// never enters the sky, even when viewed from below the waterline.
function coastline(scene, maps, random) {
  const matte = (map) =>
    new T.MeshBasicMaterial({ map: map ?? null, vertexColors: true, side: T.DoubleSide, fog: false });
  const sky = layer(scene, matte(maps.lookout));
  sky.grid(192, 52, (u, v, put) => {
    const a = u * tau,
      b = v * (PI / 2 + 0.32) - 0.32;
    const x = cos(a) * cos(b),
      y = sin(b),
      z = sin(a) * cos(b);
    const light = Math.max(0, sunAxis.x * x + sunAxis.y * y + sunAxis.z * z);
    const low = 1 - smooth(0.01, 0.45, y),
      glow = light ** 13;
    put(
      124 * x,
      124 * y,
      124 * z,
      u,
      0.591 + 0.402 * (1 - Math.exp(-2.2 * Math.max(0, b))),
      0.6 + 0.39 * low + 1.6 * glow,
      0.73 - 0.053 * low + 0.61 * glow,
      0.96 - 0.51 * low + 0.1 * glow,
    );
  });
  const dome = sky.finish();
  // Overlapping headlands, with receding folds picked out by sea haze.
  const hills = layer(scene, matte());
  for (let j = 0; j < 3; j++) {
    const f = j * 2.73;
    hills.grid(864, 5, (u, v, put) => {
      const a = tau * u;
      const fold =
        0.49 * sin(15 * a + f) +
        0.21 * sin(34 * a - f) +
        0.11 * sin(79 * a + 3 * f) +
        0.07 * sin(167 * a + f) +
        0.05 * cos(293 * a);
      const height = 0.057 - 0.024 * j + 0.031 * cos(4 * a + f) + 0.025 * sin(7 * a - f) + 0.031 * fold;
      const ridge = a + 0.08 * (1 - v) * sin(7 * a + f);
      const crease = sin(67 * ridge + f) * 0.013 + sin(134 * ridge + f) * 0.01;
      const r = 79 - 20 * j + 7 * v + 4 * cos(5 * a + f) + 3 * fold;
      const haze = (2 - j) * 0.142 + 0.155 * (1 - v) ** 3;
      const light = Math.max(0, sunAxis.x * cos(a) + sunAxis.z * sin(a)) ** 6;
      const k = 0.05 + 0.027 * fold + crease + 0.018 * cos(41 * ridge + f) + haze;
      put(
        r * cos(a),
        r * (height * v - 0.018 * (1 - v)),
        radius + r * sin(a),
        u,
        v,
        k + 0.27 * light + 0.45 * haze,
        k + 0.04 + 0.125 * light,
        k + 0.058 + 0.018 * light,
      );
    });
  }
  hills.finish();

  // Each tree grows from submerged prop roots to forked, spreading branches.
  const trunks = layer(scene, matte(maps.bark)),
    crowns = layer(scene, matte(maps.canopy));
  function limb(from, to, width, end, bow) {
    const axis = to.clone().sub(from),
      n = new T.Vector3(-axis.z, 0, axis.x);
    if (!n.lengthSq()) n.x = 1;
    n.normalize();
    const side = n.clone().cross(axis).normalize();
    const p = new T.Vector3();
    trunks.grid(6, 5, (u, v, put) => {
      const a = tau * u,
        w = width + (end - width) * v;
      p.copy(from)
        .lerp(to, v)
        .addScaledVector(n, w * cos(a))
        .addScaledVector(side, w * sin(a));
      p.y += bow * sin(PI * v);
      p.addScaledVector(n, bow * 0.43 * sin(PI * v));
      const k = (0.21 + 0.23 * v + 0.17 * cos(a)) * (0.38 + 0.62 * smooth(0, 0.38, p.y));
      put(p.x, p.y, p.z, u * 0.47, v, k, k * 1.04, k * 0.88);
    });
  }
  function crown(p, w) {
    const phase = random() * tau;
    crowns.grid(10, 6, (u, v, put) => {
      const a = tau * u,
        b = PI * (v - 0.5);
      const edge =
        cos(b) * (1 + 0.17 * sin(3 * a + phase) + 0.12 * sin(7 * a + 9 * b) + 0.095 * cos(5 * a - 11 * b));
      const x = edge * cos(a),
        z = edge * sin(a),
        y = sin(b) + 0.16 * sin(4 * a + phase) * cos(b);
      const k = (0.28 + 0.21 * y + 0.098 * sin(a + phase) * cos(b)) * (1 + 0.32 * sin(7 * a + 4 * b));
      put(
        p.x + x * w,
        p.y + y * 0.7 * w,
        p.z + z * w,
        0.309 + 0.042 * x + 0.027 * z + 0.012 * sin(phase),
        0.412 + 0.049 * y + 0.018 * z,
        k * 1.61 + 0.045,
        k * 1.57 + 0.06,
        k * 1.35 + 0.09,
      );
    });
    // Scattered sprays along the crown break the silhouette at branch scale.
    for (let i = 0; i < 64; i++) {
      const a = i * 2.4,
        b = 1.86 * (random() - 0.45);
      const edge =
        cos(b) * (1 + 0.17 * sin(3 * a + phase) + 0.12 * sin(7 * a + 9 * b) + 0.095 * cos(5 * a - 11 * b));
      const h = 0.7 * (sin(b) + 0.16 * sin(4 * a + phase) * cos(b));
      const lift = 0.5 * random() - 0.16,
        k = 0.12 + random() * 0.49 + 0.1 * h;
      crowns.grid(1, 1, (u, v, put) => {
        const r = edge * (0.64 + 0.52 * v),
          twist = (u - 0.5) * (0.37 - 0.36 * v);
        put(
          p.x + w * (r * cos(a) + twist * sin(a)),
          p.y + w * (h * (0.68 + 0.37 * v) + v * lift - 0.04),
          p.z + w * (r * sin(a) - twist * cos(a)),
          0.287 + 0.025 * u,
          0.39 + 0.039 * v,
          k * 1.7,
          k * 1.65,
          k,
        );
      });
    }
  }
  for (const [bearing, count] of [
    [-2.58, 9],
    [-1.25, 6],
    [0.21, 7],
    [1.14, 5],
    [2.4, 8],
  ]) {
    for (let i = 0; i < count; i++) {
      const a = bearing + (i - count / 2) * 0.076 + 0.11 * random(),
        d = 15 + random() * 9;
      const x = d * cos(a),
        z = radius + d * sin(a),
        h = 0.93 + 2.38 * random() ** 1.4;
      const base = new T.Vector3(x, 0.19 * h, z);
      const fork = new T.Vector3(x + random() - 0.5, 0.41 * h, z + random() - 0.5);
      limb(base, fork, 0.054 * h, 0.037 * h, 0.14);
      for (let j = 0; j < 8; j++) {
        const angle = j * 2.4,
          r = (0.14 + 0.28 * random()) * h;
        limb(
          base,
          new T.Vector3(x + r * cos(angle), -0.13, z + r * sin(angle)),
          0.022 * h,
          0.009 * h,
          0.08 + random() * 0.19,
        );
      }
      for (let j = 0; j < 6; j++) {
        const angle = j * 2.4 + a,
          r = j === 0 ? 0 : h * (0.2 + 0.37 * random());
        const tip = fork
          .clone()
          .add(new T.Vector3(r * cos(angle), h * (0.31 - (0.35 * r) / h + 0.46 * random()), r * sin(angle)));
        limb(fork, tip, 0.028 * h, 0.009 * h, -0.11);
        crown(tip, h * (0.19 + 0.21 * random()));
      }
    }
  }
  // Dense, low thickets behind the exposed seaward roots.
  for (const a of [-2.58, -1.25, 0.21, 1.14, 2.4]) {
    for (let i = 0; i < 19; i++) {
      const angle = a + 0.68 * (random() - 0.5),
        r = 21 + random() * 6,
        width = 0.67 + random() ** 2 * 1.29;
      crown(new T.Vector3(r * cos(angle), 0.24 * width, radius + r * sin(angle)), width);
    }
  }
  trunks.finish();
  crowns.finish();
  return dome;
}

export function tidalInlet(maps, software = false, site = {}, track = inlet) {
  const { bed } = track;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(31, 1, 0.015, 180);
  let seed = site.seed ?? 8431;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const sun = new T.DirectionalLight(0xffcc88, 3.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.bias = -0.00016;
  sun.shadow.normalBias = 0.003;
  const fill = new T.DirectionalLight(0xffeaca, 1.36);
  fill.position.set(3, 5, 3);
  scene.add(sun, sun.target, fill, new T.HemisphereLight(0xe9f4fb, 0xb5a179, 1.55));
  scene.fog = new T.FogExp2(0xfcd8a1, 0.016);
  const dome = coastline(scene, maps, random);
  const rock = new T.MeshStandardMaterial({
    map: maps.seaside_rock ?? null,
    normalMap: maps['seaside_rock-normal'] ?? null,
    normalScale: new T.Vector2(0.43, 0.43),
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.7,
  });
  const sand = layer(scene, rock);
  sand.grid(260, 96, (u, v, put) => {
    const a = -u * tau,
      r = 7.4 * v + v ** 12 * 2;
    const x = r * cos(a),
      z = radius + r * sin(a),
      y = bed(x, z);
    const k =
      (0.71 +
        0.36 * smooth(-0.009, 0.035, y) +
        0.085 * cos(8 * x + 4 * z + sin(3 * z)) +
        0.059 * sin(20 * z - x)) *
      (1 - 0.93 * smooth(0.03, 0.5, -y));
    put(x, y, z, x * 0.72, z * 0.72, k * 2.34, k * 1.79, k * 1.21);
  });
  const ground = sand.finish();
  ground.receiveShadow = true;
  const outcrops = layer(scene, rock.clone());
  for (let i = 0; i < 245; i++) {
    const far = i < 66;
    const a = far ? [-2.68, -1.19, 0.15, 1.52, 2.38][i % 5] + 0.5 * (random() - 0.5) : random() * tau;
    const r = far ? 13 + random() * 7 : radius + (random() < 0.49 ? -1 : 1) * (0.86 + random() * 0.55);
    const size = far ? 0.29 + random() ** 2 * 1.12 : 0.026 + 0.145 * random() ** 2;
    const x = r * cos(a),
      z = radius + r * sin(a);
    const h = size * (0.24 + random() * 0.61);
    const y = far ? -0.46 * h : bed(x, z) - 0.27 * h;
    const phase = random() * tau;
    outcrops.grid(14, 7, (s, t, put) => {
      const angle = -tau * s;
      const w =
        (0.85 + 0.14 * sin(3 * angle + phase) + 0.095 * cos(5 * angle)) *
        size *
        cos(((t - 0.38) * PI) / 1.24);
      const X = x + w * 1.46 * cos(angle),
        Z = z + w * 0.62 * sin(angle);
      const Y = y + h * (sin((t - 0.38) * 2.53) + 0.12 * cos(3 * angle + phase) * sin(PI * t));
      const k = (0.21 + 0.51 * t + 0.13 * cos(4 * angle + phase)) * (0.49 + 0.64 * smooth(0.015, 0.1, Y));
      const mist = software && far ? 0.033 + 0.071 * smooth(13, 31, r) : 0;
      put(X, Y, Z, X * 0.74, (Z + Y) * 0.74, k * 0.71 + mist, k * 0.84 + mist, k * 0.65 + mist);
    });
  }
  // Small shell and gravel fans follow the wet margin of the bar.
  for (let i = 0; i < (site.effect === 'shingle' ? 165 : 48); i++) {
    const a = random() * tau,
      d = radius + (i % 2 ? 1 : -1) * (0.75 + 0.38 * random());
    for (let j = 0; j < 16; j++) {
      const x = d * cos(a) + 0.46 * (random() - 0.5),
        z = radius + d * sin(a) + 0.46 * (random() - 0.5);
      const y = bed(x, z),
        w = site.effect === 'shingle' ? 0.018 + 0.042 * random() ** 2 : 0.005 + 0.031 * random() ** 3,
        k = 0.45 + random() ** 2 * 3.6;
      outcrops.grid(5, 2, (u, v, put) => {
        const r = w * (1 - v * v);
        put(
          x + r * cos(u * tau),
          y + w * (0.68 * v - 0.29),
          z + 0.65 * r * sin(u * tau),
          x + r,
          z + v * w,
          k * 1.16,
          k,
          k * 0.72,
        );
      });
    }
  }
  const rocks = outcrops.finish();
  rocks.castShadow = rocks.receiveShadow = true;
  const surface = waterSurface(scene, {
    level,
    cols: 352,
    rows: 136,
    sunAxis,
    software,
    shallows: true,
    amplitude: 0.038,
    speed: site.speed ?? 0.69,
    tint: site.water ?? [0.057, 0.355, 0.351],
    glintColor: site.effect === 'moonlight' ? [0.31, 0.76, 1.21] : undefined,

    point(u, v) {
      const a = -tau * u,
        r = 7.85 * v + v ** 23 * 98;
      const x = r * cos(a),
        z = radius + r * sin(a);
      return [x, z, level - bed(x, z)];
    },
  });
  const ripples = footRipples(scene, surface, bed);
  const reflection = tidalReflection(scene, surface.mesh, ground, ripples.mesh, software);
  const tracking = {
    camera,
    sun,
    sunAxis,
    bed,
    dome,
    clear(position, aim, scale, wide) {
      const ray = position.clone().sub(aim),
        length = ray.length();
      const d = Math.min(length, 6.4 + 2.7 * wide);
      camera.fov = T.MathUtils.radToDeg(2 * Math.atan((Math.tan((31 * PI) / 360) * length) / d));
      position.copy(aim).addScaledVector(ray, d / length);
      position.y = Math.max(position.y, 0.13);
    },
  };
  function update(frame, age, head, view, aspect, actor) {
    follow(tracking, frame, age, head, view, aspect);
    reflection.update(camera);
    surface.update(frame.time, camera);
    ripples.update(frame, growthAt(age).scale, actor);
    scene.updateMatrixWorld(true);
  }
  return {
    scene,
    camera,
    sun,
    dome,
    ground,
    reflection,
    water: surface.water,
    shallows: surface.mesh,
    ripples,
    update,
  };
}
