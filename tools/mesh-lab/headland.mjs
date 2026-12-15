import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { surfaceNoise } from './coast-water.mjs';
import { bed, radius } from './coast-motion.mjs';
import { growthAt } from './review-growth.mjs';

const { PI, sin, cos, hypot, exp } = Math;
const smooth = (a, b, x) => T.MathUtils.smoothstep(x, a, b);
const tau = 2 * PI;
const sunAxis = new T.Vector3(0.53, 0.66, -0.55).normalize();
const sea = -1.06;
function rough(x, z) {
  return (
    0.42 * sin(4.9 * x + 3.8 * z) +
    0.3 * sin(6.7 * z - 2.9 * x) +
    0.17 * sin(x * 15 + z * 8) +
    0.11 * cos(39 * x - 19 * z)
  );
}
function layer(scene, material) {
  let pos = [],
    tone = [],
    uv = [],
    ix = [];
  function vert(x, y, z, u, v, r, g, b) {
    pos.push(x, y, z);
    uv.push(u, v);
    tone.push(r, g, b);
  }
  function grid(cols, rows, fn) {
    const start = pos.length / 3;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        fn(i / cols, j / rows, vert, i, j);
        if (!i || !j) continue;
        const a = start + j * (cols + 1) + i,
          b = a - cols - 1;
        ix.push(b - 1, a - 1, b, b, a - 1, a);
      }
  }
  function finish() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(tone, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    const mesh = new T.Mesh(g, material);
    scene.add(mesh);
    pos = tone = uv = ix = null;
    return mesh;
  }
  return { grid, finish };
}

export const sources = ['lookout', 'seaside_rock', 'seaside_rock-normal', 'cliff_side-normal'];
export function headland(maps, software = false) {
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(31, 1, 0.015, 245);
  let seed = 31305;
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const sky = layer(
    scene,
    new T.MeshBasicMaterial({ map: maps.lookout, vertexColors: true, fog: false, side: T.DoubleSide }),
  );
  // Only the cloud hemisphere is sampled. The coastline and horizon below
  // are built and occluded in world space, including on orbit.
  sky.grid(128, 40, (u, v, put) => {
    const a = u * tau,
      b = v * 1.72 - 0.15,
      y = sin(b);
    const k = 0.87 - smooth(-0.08, 0.24, y) * 0.58;
    put(
      180 * cos(a) * cos(b),
      180 * y,
      180 * sin(a) * cos(b),
      u + 0.218,
      0.567 + Math.max(0, y) * 0.42,
      k * 0.73,
      k * 0.87,
      k,
    );
  });
  const dome = sky.finish();
  const sun = new T.DirectionalLight(0xffe0b6, 3.26);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.bias = -0.00015;
  sun.shadow.normalBias = 0.003;
  scene.add(sun, sun.target, new T.HemisphereLight(0xd0e7ff, 0xb59d89, 1.65));
  const rim = new T.DirectionalLight(0xa2d7ff, 1.5);
  rim.position.set(-4, 2, -3);
  scene.add(rim);
  scene.fog = new T.FogExp2(0xb3c5cf, 0.023);
  const stone = (name, amp) =>
    new T.MeshStandardMaterial({
      map: maps[name],
      normalMap: maps[name + '-normal'] ?? null,
      normalScale: new T.Vector2(amp, amp),
      vertexColors: true,
      side: T.DoubleSide,
      roughness: 0.79,
    });
  const shelf = layer(scene, stone('seaside_rock', 0.77));
  const edge = (a) => 4.71 + 0.15 * cos(a * 5) + 0.104 * sin(a * 12) + 0.057 * sin(a * 29);
  shelf.grid(244, 76, (u, v, put) => {
    const a = u * tau,
      r = edge(a) * v;
    const x = r * cos(a),
      z = r * sin(a) + radius;
    const fall = smooth(0.956, 1, v);
    const displace = 0.0018 + 0.135 * smooth(4.04, 4.5, r) + 0.21 * (1 - smooth(1.5, 2.65, r));
    const y = bed(x, z) + displace * rough(x, z) - fall * 1.68;
    const seam = Math.abs(sin(x * 3.4 - z * 2.1 + rough(x * 0.41, z * 0.55) * 0.53));
    const fissure = 0.46 * (1 - smooth(0, 0.24, seam));
    const k =
      (1.14 + 0.46 * rough(x * 0.61, z * 0.47) + 0.31 * rough(x * 3, z * 3)) *
      (1 - 0.39 * fall) *
      (1 - fissure);
    put(x, y, z, x * 0.63, z * 0.63 + y * 0.3, k * 0.83, k * 0.91, k * 0.99);
  });
  const ground = shelf.finish();
  // Polar rows run clockwise from above. Use outward normals on the shelf.
  const indices = ground.geometry.index.array;
  for (let i = 0; i < indices.length; i += 3)
    [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
  ground.geometry.computeVertexNormals();
  ground.castShadow = ground.receiveShadow = true;
  const cliff = stone('seaside_rock', 1.43);
  cliff.normalMap = maps['cliff_side-normal'] ?? null;
  const pillars = layer(scene, cliff),
    chips = layer(scene, stone('seaside_rock', 0.9));
  const breakers = [];
  // Fractured column groups share one atlas and one draw call. Jagged ledges
  // have separate caps with planar UVs, avoiding pinched texture at the summit.
  function column(batch, x, z, bottom, h, r, sides, shade, tilt = 0) {
    const a0 = rand() * tau,
      f = rand() * 0.37 + 0.59;
    const ring = Array.from({ length: sides }, (_, i) => {
      const a = ((i + rand() * 0.34) * tau) / sides + a0,
        rad = r * (0.74 + 0.31 * rand());
      return [rad * cos(a), rad * sin(a) * f, r * (rand() - 0.4) * 0.75];
    });
    const levels = [0, 0.33, 0.69, 0.85, 1];
    const value = shade * (0.7 + 0.51 * rand());
    function rock(i, j, cap, put) {
      const [dx, dz, dy] = ring[i % sides];
      const t = levels[j],
        k = (1.25 - 0.67 * t + 0.167 * sin((i % sides) * 7 + j * 3)) * (cap === 1 ? 0.005 : 1);
      const X = x + dx * k + tilt * t + 0.13 * r * sin(j + 3 * a0),
        Z = z + dz * k + 0.09 * r * cos(j + 4 * a0);
      const Y = bottom + t * h + dy * t * k + (cap === 1 ? 0.04 * r : 0);
      const color = value * (0.54 + 0.55 * t) * (0.93 + 0.12 * sin(i * 31 + j));
      const pillar = batch === pillars;
      put(
        X,
        Y,
        Z,
        cap ? X * 0.46 : (i / sides) * r * 1.6,
        cap ? Z * 0.46 : Y * 0.35,
        color * (pillar ? 0.62 : 0.82),
        color * (pillar ? 0.83 : 0.91),
        color * (pillar ? 1.06 : 1.05),
      );
    }
    batch.grid(sides, 4, (_, v, put, i, j) => rock(i, j, 0, put));
    batch.grid(sides, 1, (_, v, put, i, j) => rock(i, 4, j ? 1 : 2, put));
  }
  for (let i = 0; i < 245; i++) {
    const a = rand() * tau,
      r = rand() * 1.73 + 4.19;
    const x = r * cos(a),
      z = radius + r * sin(a);
    const s = 0.14 + rand() * 0.46;
    if (r - s < 4.04) continue;
    const high = bed(x, z) + 0.23 * rough(x, z) - 0.56 * (r - 4.24);
    column(pillars, x, z, -2.25, 2.25 + high, s, 7, 0.81);
  }
  for (let i = 0; i < 590; i++) {
    const a = rand() * tau,
      r = 4.23 * Math.sqrt(rand());
    const x = r * cos(a),
      z = radius + r * sin(a);
    const space = Math.abs(r - radius);
    const size = (0.009 + 0.16 * rand() ** 3) * (space < 0.65 ? 0.118 : 1);
    column(chips, x, z, bed(x, z) - 0.48 * size, size * (0.62 + 0.69 * rand()), size, 5, 1.24);
  }
  for (let i = 0; i < 40; i++) {
    const a = rand() * tau,
      r = 1.43 * rand();
    column(chips, r * cos(a), radius + r * sin(a), -0.48, 0.57 + 0.44 * rand(), 0.29 + rand() * 0.39, 6, 1.1);
  }
  function stack(x, z, r, h, count, lean) {
    breakers.push([x, z, r]);
    for (let i = 0; i < count; i++) {
      const a = rand() * tau,
        t = i ? Math.sqrt(rand()) : 0;
      const s = r * (0.31 + 0.36 * rand());
      column(
        pillars,
        x + cos(a) * t * r,
        z + sin(a) * t * r,
        -2.9,
        1.95 + h * (1 - t * 0.78) * (0.65 + 0.43 * rand()),
        s,
        7,
        0.74,
        lean,
      );
    }
  }
  for (let i = 0; i < 12; i++) {
    const a = (tau * (i + rand() * 0.6)) / 12,
      r = 17 + rand() * 24;
    stack(r * cos(a), radius + r * sin(a), 1.2 + 2.3 * rand(), 0.4 + rand() ** 2 * 2.1, 11, 0.6);
  }
  for (let i = 0; i < 43; i++) {
    const a = 2.22 + i * 0.036,
      r = 41 + 12 * cos(3 * a) + 4 * rand();
    stack(r * cos(a), radius + r * sin(a), 3.3 + rand() * 3, 3 + rand() * 4.2 + 1.8 * sin(a * 4), 9, 1.6);
  }
  for (const [x, z, r, h] of [
    [-16, -25, 2.1, 2.6],
    [-9, -33, 1.6, 1.7],
    [27, -25, 4, 4],
    [25, -34, 2, 8],
    [36, 29, 8, 10],
  ])
    stack(x, z, r, h, 13, 0.8);
  // Broken shell fragments accumulate beside the exposed walking surface.
  for (let i = 0; i < 72; i++) {
    const a = rand() * tau,
      r = radius + (rand() < 0.5 ? -1 : 1) * (0.82 + 0.36 * rand());
    const x = r * cos(a),
      z = radius + r * sin(a);
    for (let j = 0; j < 9; j++) {
      const X = x + 0.29 * (rand() - 0.5),
        Z = z + 0.26 * (rand() - 0.5),
        s = 0.012 + 0.063 * rand() ** 2;
      column(chips, X, Z, bed(X, Z) - s * 0.6, s * 1.05, s, 5, 1.3 + rand() * 2.6);
    }
  }
  const stacks = pillars.finish(),
    stones = chips.finish();
  stones.receiveShadow = stacks.receiveShadow = true;
  if (!software) stones.castShadow = true;
  // Soft depth falloff and directional contrast on the same meshes in the
  // CPU renderer. The distant pillars are deliberately cooler than the ledge.
  for (const m of [ground, stacks, stones]) {
    const { normal, position, color } = m.geometry.attributes;
    for (let i = 0; i < color.count; i++) {
      const dist = hypot(position.getX(i), position.getZ(i) - radius);
      const light = software
        ? 0.65 + 0.76 * Math.max(0, normal.getX(i) * 0.53 + normal.getY(i) * 0.66 - normal.getZ(i) * 0.55)
        : 1;
      const haze = software ? Math.min(0.84, 1 - exp(-0.0005 * dist ** 2)) : 0;
      color.setXYZ(
        i,
        light * color.getX(i) + haze * 0.75,
        light * color.getY(i) + haze * 1.1,
        light * color.getZ(i) + haze * 1.43,
      );
    }
  }
  const water = surfaceNoise();
  const waves = layer(scene, new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true, map: water }));
  const shore = [];
  waves.grid(210, 110, (u, v, put) => {
    const a = tau * u,
      r = 3.96 + v * 9.5 + v ** 4 * 102;
    const x = r * cos(a),
      z = radius + r * sin(a);
    let gap = r - 5.07;
    for (const [cx, cz, size] of breakers) gap = Math.min(gap, hypot(x - cx, z - cz) - size);
    shore.push(Math.max(0, gap));
    put(x, sea, z, x * 0.16, z * 0.19, 1, 1, 1);
  });
  const ocean = waves.finish();
  const swell = ocean.geometry.attributes;
  let last = -1;
  function tide(t) {
    if (Math.abs(t - last) < 0.05) return;
    last = t;
    for (let i = 0; i < swell.position.count; i++) {
      const x = swell.position.getX(i),
        z = swell.position.getZ(i);
      const a = sin(0.65 * x + 2.1 * z - 2.12 * t + sin(2 * x + z));
      const b = sin(5 * x + 6.6 * z - 3.8 * t + 0.9 * a);
      const h = 0.113 * a + 0.046 * b + 0.025 * sin(11 * z + 4 * x + 2 * t);
      swell.uv.setXY(i, x * 0.16 + 0.015 * a + 0.018 * t, z * 0.19 + 0.014 * b + 0.047 * t);
      swell.position.setY(i, sea + h);
      const wash = 1 - smooth(0.09, 1.34, shore[i] + 0.52 * b + 0.34 * a);
      const white = Math.min(1, 1.3 * wash + 0.55 * smooth(0.11, 0.187, h));
      const k = 1.16 + 0.31 * a + 0.21 * b + 0.21 * cos(23 * x - 19 * z + t);
      const haze = software ? smooth(8, 92, hypot(x, z)) * 0.94 : 0;
      swell.color.setXYZ(
        i,
        0.068 * k + 1.38 * white + haze,
        0.171 * k + 1.45 * white + haze,
        0.245 * k + 1.53 * white + haze,
      );
    }
    swell.uv.needsUpdate = swell.position.needsUpdate = swell.color.needsUpdate = true;
  }
  const spray = new T.BufferGeometry();
  const drops = new T.BufferAttribute(new Float32Array(3 * 780), 3);
  spray.setAttribute('position', drops);
  const mist = new T.Points(
    spray,
    new T.PointsMaterial({
      color: 0xdff8ff,
      size: 0.033,
      opacity: 0.67,
      transparent: true,
      depthWrite: false,
    }),
  );
  mist.frustumCulled = false;
  scene.add(mist);
  function update(f, percent, head, view, aspect) {
    const { scale, pullback } = growthAt(percent);
    const aim = new T.Vector3(f.x, f.y + 0.277 * scale, f.z);
    const zoom = view.zoom;
    // Move the target and camera together so the snout stays framed mid-zoom.
    const focus = T.MathUtils.clamp((1 - 1 / zoom) / (1 - 1 / 3), 0, 1);
    aim.lerp(head, focus * 0.93);
    const yaw = view.yaw - f.angle,
      pitch = view.pitch;
    const d = T.MathUtils.lerp(
      (Math.max(2.68, 4.72 / aspect) * (0.74 * scale + 0.26 * pullback)) / Math.min(zoom, 1),
      Math.max(0.91, 1.47 / aspect) * scale,
      focus,
    );
    camera.aspect = aspect;
    camera.position
      .set(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch))
      .multiplyScalar(d)
      .add(aim);
    camera.position.y = Math.max(camera.position.y, bed(camera.position.x, camera.position.z) + 0.12);
    // Avoid travelling through the small rock outcrop inside the circuit.
    const ray = camera.position.clone().sub(aim);
    const u = T.MathUtils.clamp(
      ((radius - aim.z) * ray.z - aim.x * ray.x) / (ray.x ** 2 + ray.z ** 2),
      0.04,
      1,
    );
    const clearance = hypot(aim.x + ray.x * u, aim.z + ray.z * u - radius);
    const lift = (1 - smooth(1.68, 2.52, clearance)) * 1.08;
    camera.position.y = Math.max(camera.position.y, aim.y + (lift - aim.y) / u);
    camera.lookAt(aim);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    dome.position.copy(camera.position);
    sun.position.copy(sunAxis).multiplyScalar(9).add(aim);
    sun.target.position.copy(aim);
    const extent = Math.max(0.84, 1.73 * scale);
    Object.assign(sun.shadow.camera, {
      left: -extent,
      right: extent,
      top: extent,
      bottom: -extent,
      near: 1,
      far: 18,
    });
    sun.shadow.camera.updateProjectionMatrix();
    tide(f.time);
    for (let i = 0; i < drops.count; i++) {
      const b = i % 5;
      const phase = (f.time * 0.38 + 0.21 * b + 0.061 * sin(i * 5.29)) % 1;
      const a = b * 1.277 - 2.83 + 0.091 * sin(i);
      const r = 5.37 + 0.42 * sin(389 * i) - phase * 0.73;
      drops.setXYZ(
        i,
        r * cos(a) + phase * 0.65,
        sea + phase * (1 - phase) * (6 + 3 * sin(13 * i)),
        radius + r * sin(a),
      );
    }
    drops.needsUpdate = true;
    scene.updateMatrixWorld(true);
  }
  return { scene, camera, update, ground, mist, dome, water, sun };
}
