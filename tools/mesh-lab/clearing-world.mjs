// World coordinates in shell lengths. Keep all layout randomness independent
// of bids and the client viewport, so the same season always has one map.
import * as T from '../../mobile/node_modules/three/build/three.module.js';
const { PI, cos, sin, hypot, exp } = Math;
const clamp = (x, min = 0, max = 1) => Math.max(min, Math.min(max, x));
export function random(seed) {
  let n = 2166136261;
  for (const c of seed) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return () => {
    n ^= n << 13;
    n ^= n >>> 17;
    n ^= n << 5;
    return (n >>> 0) / 4294967296;
  };
}
export function noise(x, z) {
  const hash = (a, b) => {
    const v = sin(127.1 * a + 311.7 * b) * 43758.5453;
    return v - Math.floor(v);
  };
  const i = Math.floor(x),
    j = Math.floor(z);
  const ease = (a) => a * a * (3 - 2 * a);
  const u = ease(x - i),
    v = ease(z - j);
  return (
    (1 - v) * ((1 - u) * hash(i, j) + u * hash(i + 1, j)) +
    v * ((1 - u) * hash(i, j + 1) + u * hash(i + 1, j + 1))
  );
}
const nestX = 8.75,
  nestZ = 5.3;
const radius = (x, z) => hypot(x / nestX, z / nestZ);
function slope(x, z) {
  // The clearing continues past the clutch. Only small local hollows break
  // the grade, so there is no raised lip or drop around the perimeter.
  return -0.025 * z + 0.17 * (noise(x * 0.8, z * 0.8) - 0.5) + 0.056 * (noise(2.6 * x, 2.6 * z) - 0.5);
}

// Reserve uneven pockets for mature plants before distributing eggs. Both
// the renderer and the placement pass use the same season-specific roots.
function groves(seed) {
  const rand = random(seed + 'groves');
  const side = rand() < 0.5 ? -1 : 1;
  const roots = [{ x: (rand() - 0.5) * 2.5, z: side * (1.35 + rand() * 0.58), size: 2.18 + rand() * 0.38 }];
  for (const sign of [-1, 1]) {
    const x = sign * (3.9 + rand() * 1.6);
    const z = -side * (0.35 + rand() * 2.15);
    roots.push({ x, z, size: 1.53 + rand() * 0.58 });
  }
  return roots;
}

export function layout(eggs, seed, plants = groves(seed)) {
  const rand = random(seed);
  // Scatter anchors, then grow loose pairs and small groups around some
  // of them. Leave a few eggs isolated and randomize which names land
  // in the groups. Extra depth spacing compensates for the shallower view.
  const slots = [];
  const shuffled = eggs.map((egg) => ({ egg, key: rand() })).sort((a, b) => a.key - b.key);
  const singles = 4 + Math.floor(rand() * 3);
  const anchors = Math.min(eggs.length, 13 + Math.floor(rand() * 4));
  for (const { egg } of shuffled) {
    const companion = slots.length >= anchors;
    const parent = companion
      ? slots[slots.length === anchors ? singles : singles + Math.floor(rand() * (anchors - singles))]
      : null;
    let best,
      max = -Infinity;
    for (let i = 0; i < 240 || (!best && i < 1500); i++) {
      const a = rand() * 2 * PI;
      const local = parent && i < 110;
      const r = local ? 1.37 + rand() * 0.79 : Math.sqrt(rand());
      const x = local ? parent.x + r * cos(a) : nestX * r * cos(a);
      const z = local ? parent.z + 1.13 * r * sin(a) : nestZ * r * sin(a);
      if (radius(x, z) > 1) continue;
      const room = Math.min(...plants.map((p) => hypot(p.x - x, p.z - z) - p.size));
      let gap = Infinity,
        isolated = Infinity;
      for (let j = 0; j < slots.length; j++) {
        const dx = slots[j].x - x,
          dz = slots[j].z - z;
        gap = Math.min(gap, dx * dx + 0.81 * dz * dz);
        if (j < singles) isolated = Math.min(isolated, dx * dx + dz * dz);
      }
      gap = Math.sqrt(gap);
      if (gap < 1.37) continue;
      const clearance = Math.min(room, Math.sqrt(isolated) - 2.28);
      // Give the first group a foothold between the planting pockets.
      const interior = slots.length === singles && radius(x, z) < 0.44;
      const score =
        clearance < 0
          ? clearance
          : companion
            ? 3 - Math.abs(gap - 1.54) + 0.69 * rand() + (local ? 0.55 : 0)
            : Math.min(gap, 3) + rand() * 1.05 + (interior ? 5 : radius(x, z) < 0.48 ? 0.72 : 0);
      if (score > max) {
        max = score;
        best = { x, z };
      }
    }
    if (!best) throw new Error('Could not fit every shell in the clearing');
    const identity = random(egg.name);
    const rx = 0.436 + identity() * 0.057,
      ry = 0.535 + identity() * 0.101;
    const lean = (identity() - 0.5) * 1.92;
    const h = hypot(rx * sin(lean), ry * cos(lean));
    slots.push({ ...egg, ...best, rx, ry, lean, h, twist: identity() * 0.5 - 0.25 });
  }
  for (const p of slots) p.y = slope(p.x, p.z) + p.h - 0.19;
  return slots.sort((a, b) => a.id - b.id);
}

function nearest(slots, x, z) {
  let best = Infinity;
  for (const p of slots) best = Math.min(best, (x - p.x) ** 2 + (z - p.z) ** 2);
  return Math.sqrt(best);
}
// Sample the same canopy shadow along each sun ray, on the ground and shells.
function canopy(x, y, z) {
  const u = x + y * 0.67,
    v = z + y * 0.44;
  const coverage = 0.65 * noise(u * 1.2, v * 1.45) + 0.35 * noise(u * 4, v * 3);
  return clamp((coverage - 0.36) * 3.8);
}
function paint(geometry, fn) {
  const p = geometry.attributes.position;
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const [r, g, b] = fn(p.getX(i), p.getY(i), p.getZ(i), i);
    colors.set([r * r, g * g, b * b], 3 * i);
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
}
export function shell(p, map, cpu) {
  const geometry = new T.SphereGeometry(1, 48, 32);
  const { position, uv } = geometry.attributes;
  const rotation = new T.Euler(0.04, p.twist, p.lean, 'ZXY');
  const v = new T.Vector3();
  paint(geometry, (x, y, z, i) => {
    // A continuous projection through the shell mirrors the markings onto
    // the unseen hemisphere without introducing a UV seam at the poles.
    v.set(x, y, z).applyEuler(rotation);
    const w = 0.932 * v.y - 0.362 * v.z;
    const depth = 0.362 * v.y + 0.932 * v.z;
    // Distribute detail over each hemisphere with an equal-area projection.
    const stretch = 1 / Math.sqrt(1 + Math.abs(depth));
    uv.setXY(i, 0.502 + 0.276 * v.x * stretch, 0.464 + 0.234 * w * stretch);
    const k = 1 - 0.102 * y + 0.009 * sin(6 * x + 4 * z) * sin(y * 7);
    position.setXYZ(i, p.rx * x * k, p.ry * y, p.rx * z * k);
    // Keep the software renderer's baked light separate from WebGL's sun.
    if (!cpu) {
      const base = 0.74 + 0.26 * clamp(v.y + 0.83);
      return [base, base, base];
    }
    const sun = clamp(-v.x * 0.59 + v.y * 0.71 - v.z * 0.38);
    const rim = clamp(-v.x * 0.35 + v.y * 0.2 - v.z * 0.9);
    const ambient = 0.71 + 0.15 * v.y + 0.07 * v.z;
    const bounce = 0.2 * clamp((v.y + 0.8) * 2);
    // A broken canopy catches some shells in shade, others in full sun.
    const shade =
      0.61 + 0.39 * clamp((noise(p.x * 0.52 + v.x * 0.15, p.z * 0.56 + v.z * 0.15) - 0.21) * 2.05);
    const shine =
      shade * (ambient + bounce + 0.33 * sun + 0.22 * rim ** 4) * (0.72 + 0.26 * clamp(v.y + 0.83));
    const light = canopy(p.x + v.x * p.rx, p.y + v.y * p.ry, p.z + v.z * p.rx);
    return [shine * (0.92 + light * 0.21), shine * (0.91 + light * 0.14), shine * (0.88 + light * 0.07)];
  });
  geometry.computeVertexNormals();
  const surface = new T.MeshStandardMaterial({
    map,
    bumpMap: map,
    bumpScale: 0.006,
    vertexColors: true,
    roughness: 0.48 + 0.28 * noise(p.id, 8),
    metalness: 0.035,
  });
  const mesh = new T.Mesh(geometry, surface);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.set(p.x, p.y, p.z);
  mesh.rotation.copy(rotation);
  mesh.name = p.name;
  mesh.userData.egg = p;
  return mesh;
}

function terrain(slots, soil, cpu) {
  const geometry = new T.PlaneGeometry(30, 24, 272, 216);
  geometry.rotateX(-PI / 2);
  const { position, uv } = geometry.attributes;
  paint(geometry, (x, _, z, i) => {
    const d = nearest(slots, x, z);
    const y =
      slope(x, z) -
      0.085 * exp(-d * d * 6) +
      0.032 * exp(-(((d - 0.56) * 10) ** 2)) +
      0.038 * (noise(13 * x, 13 * z) - 0.5);
    position.setY(i, y);
    uv.setXY(i, x / 5.4 + 0.041 * noise(x, z), z / 5.4 + 0.045 * noise(x + 0.5, z));
    if (!cpu) {
      const shade = clamp((d - 0.26) * 2.18, 0.24, 0.84);
      return [shade, shade, shade];
    }
    const shade =
      clamp((d - 0.29) * 2.12, 0.15, 1) * (1 - 0.53 * exp(-3.4 * nearest(slots, x - 0.32, z - 0.22) ** 2));
    const light = (0.53 + 0.31 * canopy(x, y, z) + 0.15 * noise(x * 3, z * 3)) * shade;
    return [light * 1.06, light, light * 0.91];
  });
  geometry.computeVertexNormals();
  // Fade only at the outskirts of the forest floor.
  const attr = geometry.attributes.color;
  const rgba = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      z = position.getZ(i);
    const t = clamp(Math.min(15 - Math.abs(x), 12 - Math.abs(z)) / 3.6);
    rgba.set([attr.getX(i), attr.getY(i), attr.getZ(i), t * t * (3 - 2 * t)], 4 * i);
  }
  geometry.setAttribute('color', new T.BufferAttribute(rgba, 4));
  const mesh = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({
      map: soil,
      bumpMap: soil,
      bumpScale: 0.027,
      vertexColors: true,
      roughness: 1,
      transparent: true,
    }),
  );
  mesh.receiveShadow = true;
  mesh.name = 'Forest floor';
  return mesh;
}

// Batch the forest floor into a handful of draw calls.
function batch(scene, map, name, flexible = false) {
  const xyz = [],
    colors = [],
    uv = [],
    indices = [];
  const flex = [];
  const point = (x, y, z, r, g, b, u = 0, v = 0, bend = 0) => {
    if (flexible) flex.push(bend);
    xyz.push(x, y, z);
    colors.push(r * r, g * g, b * b);
    uv.push(u, v);
    return xyz.length / 3 - 1;
  };
  function quad(a, b, c, d) {
    const i = xyz.length / 3;
    for (const p of [a, b, c, d]) point(...p);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  function finish() {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    if (flexible) geometry.setAttribute('flex', new T.Float32BufferAttribute(flex, 1));
    geometry.computeVertexNormals();
    const mesh = new T.Mesh(
      geometry,
      new T.MeshLambertMaterial({ map, vertexColors: true, side: T.DoubleSide }),
    );
    mesh.receiveShadow = true;
    mesh.name = name;
    scene.add(mesh);
    return mesh;
  }
  return { quad, finish, point, face: (a, b, c) => indices.push(a, b, c) };
}
export function dress(scene, slots, maps, rand, floor, plants, habitat) {
  const ground = habitat?.ground ?? slope;
  const litter = batch(scene, maps.soil, 'Leaf litter');
  const stone = batch(scene, maps.soil, 'Volcanic rock');
  const fronds = batch(scene, null, 'Sword ferns and ginger flowers', true);
  // Sample veins from inside a single elephant ear in the atlas. The outline,
  // arch, fold and orientation of each leaf come entirely from its geometry.
  const blades = batch(scene, maps.understory, 'Broad leaves and rosettes', true);

  // Bake soft contact shadows into a small patch of soil around each root.
  const { position, color } = floor.geometry.attributes;
  const { width, height, widthSegments: nx, heightSegments: nz } = floor.geometry.parameters;
  function shade(x, z, r, strength) {
    const col = (x / width + 0.5) * nx,
      row = (z / height + 0.5) * nz;
    const dx = (r * nx) / width,
      dz = (r * nz) / height;
    for (let j = Math.max(0, Math.ceil(row - dz)); j <= Math.min(nz, row + dz); j++)
      for (let i = Math.max(0, Math.ceil(col - dx)); i <= Math.min(nx, col + dx); i++) {
        const k = j * (nx + 1) + i;
        const d = ((position.getX(k) - x) ** 2 + (position.getZ(k) - z) ** 2) / (r * r);
        if (d >= 1) continue;
        const f = 1 - strength * (1 - d) ** 2;
        color.setXYZ(k, color.getX(k) * f, color.getY(k) * f, color.getZ(k) * f);
      }
  }

  // Keep a sight line to the center of each shell from both cameras.
  // The plants can still overlap the edges. Limit near-side growth more
  // than the vegetation behind a shell, where it cannot block the view.
  function clearance(x, z, size, isRock) {
    for (const p of slots) {
      const dx = x - p.x,
        dz = z - p.z;
      if (Math.abs(dx) > 2 * size + 0.6 || Math.abs(dz) > 2 * size + 0.6) continue;
      const d = hypot(dx, dz);
      const towardCamera = (dz > 0 && Math.abs(dx) < size + 0.36) || (dx > 0 && Math.abs(dz) < size + 0.36);
      if (towardCamera) size = Math.min(size, isRock ? 0.69 * d : 0.75 * d);
    }
    return size;
  }
  function rock(x, z, size, kind) {
    size = clearance(x, z, size, true);
    const y = ground(x, z) - Math.min(0.035, size * 0.15);
    const flat = kind === 1,
      moss = kind === 2;
    const h = size * (flat ? 0.36 : 0.49 + rand() * 0.43);
    const turn = rand() * PI,
      aspect = flat ? 0.49 : 0.63 + rand() * 0.32;
    const count = flat ? 6 : 9,
      rings = [[], [], []];
    const tint = moss ? [0.78, 1.05, 0.61] : flat ? [1.09, 1.22, 1.44] : [0.94, 1.02, 1.14];
    const point = (u, v, l, k) =>
      stone.point(
        x + u,
        y + h * l,
        z + v,
        k * tint[0],
        k * tint[1],
        k * tint[2],
        (x + u) * 0.39,
        (z + v) * 0.39,
      );
    for (let i = 0; i < count; i++) {
      const a = ((i + 0.23 * rand()) * 2 * PI) / count;
      const r = size * (0.76 + 0.24 * rand());
      const u = r * cos(a),
        v = r * sin(a) * aspect;
      const dx = u * cos(turn) - v * sin(turn),
        dz = v * cos(turn) + u * sin(turn);
      const k = 0.78 + 0.46 * rand() - (0.36 * (dx + dz)) / size;
      const cap = flat ? 0.81 : 0.37 + 0.27 * rand();
      rings[0].push(point(dx * 0.85, dz * 0.85, -0.6, 0.28));
      rings[1].push(point(dx, dz, 0.25 + 0.27 * rand(), k * 0.71));
      rings[2].push(point(dx * cap + 0.09 * size, dz * cap, 0.78 + 0.18 * rand(), k * 1.34));
    }
    const top = point(0.08 * size, 0, 1, 1.34);
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      for (let k = 0; k < 2; k++) {
        const lo = rings[k],
          hi = rings[k + 1];
        stone.face(lo[i], lo[j], hi[i]);
        stone.face(hi[i], lo[j], hi[j]);
      }
      stone.face(rings[2][i], rings[2][j], top);
    }
    shade(x + 0.2 * h, z + 0.2 * h, size * 1.42, 0.88);
  }

  // Each rachis curves out from the root. Leaflets fan out in pairs and
  // fold over their midribs, leaving gaps that remain visible from overhead.
  function fern(x, z, size) {
    const y = ground(x, z) - 0.03;
    const phase = rand() * 2 * PI,
      lime = rand();
    const count = size > 1.25 ? 9 : 5,
      pairs = size > 1.25 ? 11 : 6;
    const point = (u, h, v, k, t) =>
      fronds.point(
        u,
        h,
        v,
        k * (0.2 + 0.31 * lime),
        k * (0.38 + 0.2 * lime),
        k * 0.085,
        0,
        0,
        t * t * size * 0.52,
      );
    for (let j = 0; j < count; j++) {
      const a = phase + 2.4 * j + 0.3 * rand(),
        dx = cos(a),
        dz = sin(a);
      const len = size * (0.65 + 0.34 * rand()),
        rise = len * (0.32 + 0.43 * rand());
      const tone = (0.68 + 0.42 * rand()) * (1 - 0.24 * dx) * (0.78 + 0.4 * canopy(x, rise, z));
      function vertex(t, side, lift, k) {
        const bend = side + 0.1 * len * t * (1 - t);
        return point(
          x + dx * len * t - dz * bend,
          y + rise * sin(t * 2.6) + lift,
          z + dz * len * t + dx * bend,
          k * tone,
          t,
        );
      }
      let left = vertex(0, -len * 0.014, 0, 0.3),
        right = vertex(0, len * 0.014, 0, 0.3);
      for (let i = 1; i <= pairs; i++) {
        const t = i / (pairs + 1),
          k = 0.45 + 0.65 * t;
        const l = vertex(t, -len * 0.011, 0, k),
          r = vertex(t, len * 0.011, 0, k);
        fronds.face(left, right, l);
        fronds.face(l, right, r);
        for (const side of [-1, 1]) {
          const span = side * len * 0.18 * Math.pow(sin(PI * t), 0.66);
          const tip = vertex(t + 0.11, span, -len * 0.042, k * 1.12);
          const rear = vertex(t + 0.006, span * 0.48, -0.014 * len, k * 0.64);
          const front = vertex(t + 0.094, span * 0.48, -0.011 * len, k);
          const ridge = vertex(t + 0.051, span * 0.55, 0.012 * len, k * 1.2);
          const root = side < 0 ? l : r;
          fronds.face(root, rear, ridge);
          fronds.face(ridge, rear, tip);
          fronds.face(root, ridge, front);
          fronds.face(front, ridge, tip);
        }
        left = l;
        right = r;
      }
      fronds.face(left, right, vertex(1, 0, 0, 1.12));
    }
  }
  function rosette(x, z, size, kind, height = 1) {
    const phase = rand() * 2 * PI,
      broad = kind === 1,
      ginger = kind === 3;
    const y = ground(x, z) - 0.04;
    const count = broad ? 6 : 9;
    for (let j = 0; j < count; j++) {
      const a = phase + j * 2.4 + rand() * 0.36,
        dx = cos(a),
        dz = sin(a);
      const reach = size * (0.52 + rand() * 0.43) * (1 - (0.46 * j) / count);
      const rise = height * size * (0.26 + rand() * 0.18 + (0.48 * j) / count);
      const tone = (0.68 + rand() * 0.46) * (1 - 0.22 * dx) * (0.8 + 0.34 * canopy(x, rise, z));
      const steps = broad ? 7 : 5;
      let prev;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const width =
          reach *
          (broad ? 0.36 : 0.14) *
          Math.pow(sin(PI * t), broad ? 0.64 : 0.89) *
          (broad ? 1.4 - t * 0.75 : 1);
        const row = [];
        for (const side of [-1, 0, 1]) {
          const bend = width * (side + 0.32 * t);
          const h = y + rise * sin(t * (broad ? 2.24 : 2.55)) - width * 0.32 * Math.abs(side);
          const k = tone * (0.38 + 0.64 * t + (side ? 0.26 * side * dz : 0.26));
          // Diagonal vein through the center of the upper right leaf.
          const u = 0.73 + t * 0.048 + side * 0.046,
            v = 0.835 + t * 0.1 - side * 0.025;
          row.push(
            blades.point(
              x + dx * reach * t - dz * bend,
              h,
              z + dz * reach * t + dx * bend,
              k * (broad ? 0.95 : 1.16),
              k * (broad ? 0.84 : 0.96),
              k * (broad ? 0.48 : 0.39),
              u,
              v,
              t * t * size * 0.44,
            ),
          );
        }
        if (prev)
          for (let l = 0; l < 2; l++) {
            blades.face(prev[l], prev[l + 1], row[l]);
            blades.face(row[l], prev[l + 1], row[l + 1]);
          }
        prev = row;
      }
    }
    if (ginger) {
      // Overlapping coral bracts spiral up the center of a flowering shoot.
      for (let i = 0; i < 19; i++) {
        const t = i / 19,
          a = phase + i * 2.4,
          dx = cos(a),
          dz = sin(a);
        const bud = (d, s, h, k) =>
          fronds.point(
            x + size * (dx * d - dz * s),
            y + size * (0.34 + 0.44 * t + h),
            z + size * (dz * d + dx * s),
            k * (0.6 + 0.29 * t),
            k * (0.065 + 0.22 * t),
            k * 0.082,
            0,
            0,
            size * 0.23 * (0.3 + 0.7 * t),
          );
        const root = bud(0, 0, i === 0 ? -0.35 : -0.12, 0.48),
          left = bud(0.07, -0.069, 0.03, 0.82),
          right = bud(0.07, 0.069, 0.03, 0.76),
          tip = bud(0.17 - 0.1 * t, 0, 0.14, 1.35);
        fronds.face(root, left, tip);
        fronds.face(root, tip, right);
        fronds.face(left, right, tip);
      }
    }
  }
  function plant(x, z, size, kind) {
    size = clearance(x, z, size, false);
    if (kind === 0) fern(x, z, size);
    else rosette(x, z, size, kind);
    shade(x, z, size * 0.91, 0.75);
  }

  if (habitat) {
    habitat.decorate({ plant, rock });
    return finish();
  }

  // Patchy undergrowth runs through the nest. Give neighboring shells
  // different amounts of cover without changing their positions or sizes.
  const roots = [];
  for (const [index, grove] of plants.entries()) {
    const { x, z, size } = grove;
    roots.push(grove);
    plant(x, z, size * 1.08, [1, 0, 2][index]);
    const phase = rand() * 2 * PI;
    for (let j = 0; j < 6; j++) {
      const a = phase + j * 2.4;
      const r = size * (0.31 + 0.34 * rand());
      const u = x + r * cos(a),
        v = z + r * sin(a);
      const gap = nearest(slots, u, v);
      if (gap < 0.86) continue;
      roots.push({ x: u, z: v });
      if (j === 3) rock(u, v, Math.min(gap - 0.53, 0.84), 2);
      else plant(u, v, Math.min(gap * 0.92, size * (0.61 + 0.27 * rand())), [1, 0, 3, 1, 2, 0][j]);
    }
  }
  const kinds = [0, 1, 2, 0, 1, 3, 0, 2, 1, 0, 1, 2, 0];
  for (let i = 0; i < 1300 && roots.length < 139; i++) {
    const x = (rand() - 0.5) * nestX * 2.15,
      z = (rand() - 0.5) * nestZ * 2.15;
    if (radius(x, z) > 1.0 || nearest(roots, x, z) < 0.71) continue;
    const d = nearest(slots, x, z);
    if (d < 0.76) continue;
    roots.push({ x, z });
    if (rand() < 0.28) {
      const size = Math.min(d - 0.54, 0.33 + 0.47 * rand());
      rock(x, z, size, i % 3);
      const a = rand() * 2 * PI;
      const u = x + cos(a) * size,
        v = z + sin(a) * size;
      if (nearest(slots, u, v) > 0.54 + size * 0.48) rock(u, v, size * 0.48, (i + 1) % 3);
    } else {
      const cover = noise(0.68 * x, 0.72 * z);
      const size = Math.min(d * 0.93, 0.71 + cover * 0.92 + rand() * 0.23);
      plant(x, z, size, kinds[i % kinds.length]);
    }
  }

  for (let i = 0; i < 300; i++) {
    const x = rand() * 22 - 11,
      z = rand() * 16 - 8;
    if (nearest(slots, x, z) > 0.75) rock(x, z, 0.08 + 0.21 * rand() ** 2, i % 3);
  }
  // Keep the low outer banks broken up by stones and exposed ground.
  for (let i = 0; i < 202; i++) {
    const x = (rand() - 0.5) * 26,
      z = (rand() - 0.5) * 20;
    if (radius(x, z) < 1.05) continue;
    // Thin the left bank and foreground, keeping the far tree line full.
    if (((x < -6.7 && z > -5.5) || z > 5.7) && rand() < 0.41) continue;
    const back = z < -5.5;
    const size = Math.min(
      (nearest(slots, x, z) - 0.22) * 0.79,
      back ? 0.85 + 1.36 * rand() : 0.52 + 1.11 * rand() ** 1.4,
    );
    if (size < 0.4) continue;
    if (i % 6 === 0) rock(x, z, size * 0.62, Math.floor(rand() * 3));
    else plant(x, z, size, kinds[i % kinds.length]);
  }
  // Small patches of low ground cover avoid a bare strip along the sides.
  for (let i = 0; i < 57; i++) {
    const a = rand() * PI * 2,
      r = 1.06 + rand() * 0.29;
    const x = nestX * r * cos(a),
      z = nestZ * r * sin(a);
    if (z < -5.6) continue;
    if (i % 3 === 0) rock(x, z, 0.32 + rand() * 0.43, 2);
    else plant(x, z, 0.54 + rand() * 0.6, i % 3 === 1 ? 0 : 1);
  }
  // Stagger clumps along the rear edge, including the strip beneath
  // the distant treeline that used to be kept clear.
  for (let i = 0; i < 32; i++) {
    const x = rand() * 14 - 7,
      z = -6.3 - rand() * 3.35;
    const size = Math.min(nearest(slots, x, z) * 0.8, 0.98 + rand() * 1.42);
    if (i % 5 === 0) rock(x, z, size * 0.64, 2);
    else plant(x, z, size, kinds[i % kinds.length]);
  }

  // The portrait camera looks along X, the landscape camera along Z.
  // Use uneven groups at both far edges so the understory meets the trees.
  for (let i = 0; i < 40; i++) {
    const portrait = i % 2 === 0;
    const u = (rand() - 0.5) * 18;
    const x = portrait ? -12.15 - rand() * 1.4 : u;
    const z = portrait ? u : -9.65 - rand() * 1.5;
    if (portrait && Math.abs(u) > 5.2) continue;
    const size = portrait ? 1.26 + rand() * 1.07 : 1.19 + rand() * 1.27;
    plant(x, z, size, [0, 1, 0, 2, 1][i % 5]);
  }
  // Leave the side banks sparse but soften the transition to the horizon on phones.
  for (let i = 0; i < 16; i++) {
    const x = -10.2 - rand() * 2.6,
      z = (rand() - 0.5) * 8.6;
    plant(x, z, 1.12 + rand() * 0.72, kinds[i % kinds.length]);
  }
  // Let short fronds trail over a subset of the shell bases. A root in
  // the positive quadrant can frame a shell from either camera angle.
  for (const p of slots) {
    if (rand() < 0.24) continue;
    const angle = rand() * PI * 0.5;
    for (const a of [angle, PI / 2 - angle]) {
      const x = p.x + 0.77 * cos(a),
        z = p.z + 0.77 * sin(a);
      if (nearest(roots, x, z) < 0.24) continue;
      roots.push({ x, z });
      // A low fan reaches the shell from the side. Limit its height
      // independently of its spread so it never caps the top of the egg.
      const size = 0.86 + 0.32 * rand();
      rosette(x, z, size, rand() < 0.68 ? 1 : 2, 0.52);
      shade(x, z, 0.7, 0.71);
    }
  }

  function twig(x, z, a, len, width, tone, y) {
    const dx = cos(a) * len,
      dz = sin(a) * len;
    const vertex = (s, t, k) => [
      x + s * dx - t * dz * width,
      y + 0.018 * t,
      z + s * dz + t * dx * width,
      tone * k * 2.8,
      tone * k * 2.6,
      tone * k * 2.1,
      x + 0.14 * s,
      z + 0.018 * t,
    ];
    litter.quad(vertex(-1, 0, 0.6), vertex(0.25, 1, 1.1), vertex(1, 0, 0.8), vertex(-0.12, -1, 0.62));
  }
  for (const p of slots)
    for (let i = 0; i < 64; i++) {
      const a = rand() * 2 * PI,
        r = 0.38 + rand() * 0.29;
      const x = p.x + r * cos(a),
        z = p.z + r * sin(a);
      twig(
        x,
        z,
        a + PI / 2 + rand() * 0.66 - 0.33,
        0.055 + rand() * 0.16,
        0.027 + rand() ** 3 * 0.17,
        0.19 + rand() * 0.32,
        ground(x, z) + 0.022 + 0.013 * rand(),
      );
    }
  for (let i = 0; i < 1100; i++) {
    const x = rand() * 20 - 10,
      z = rand() * 14 - 7;
    twig(
      x,
      z,
      rand() * PI,
      0.03 + rand() * 0.11,
      0.1 + rand() * 0.29,
      0.13 + rand() * 0.47,
      ground(x, z) + 0.027,
    );
  }
  // Folded fallen leaves pick up the amber and rust tones of the shells.
  for (let i = 0; i < 370; i++) {
    const x = rand() * 22 - 11,
      z = rand() * 15 - 7.5;
    if (nearest(slots, x, z) < 0.58) continue;
    const a = rand() * 2 * PI,
      len = 0.12 + rand() * 0.24,
      width = len * (0.24 + 0.22 * rand());
    const amber = rand(),
      tone = 0.38 + rand() * 0.53;
    function point(t, side, up, k) {
      const u = x + len * cos(a) * t - width * sin(a) * side;
      const v = z + len * sin(a) * t + width * cos(a) * side;
      return litter.point(
        u,
        ground(u, v) + up,
        v,
        k * tone * 2.25,
        k * tone * (0.92 + amber * 0.94),
        k * tone * 0.57,
        u * 0.19,
        v * 0.19,
      );
    }
    const base = point(-1, 0, 0.012, 0.48),
      tip = point(1, 0, 0.02 + len * 0.21, 1.27);
    const mid = point(0, 0, 0.042 + width * 0.26, 1.42);
    for (const side of [-1, 1]) {
      const edge = point(-0.21, side, 0.012, 0.78 + side * 0.19);
      litter.face(base, mid, edge);
      litter.face(mid, tip, edge);
    }
  }
  return finish();

  function finish() {
    if (!habitat) litter.finish();
    stone.finish().castShadow = true;
    const foliage = fronds.finish(),
      leaves = blades.finish();
    foliage.castShadow = leaves.castShadow = true;
    return { foliage, leaves };
  }
}
export function sunrise(scene) {
  const sun = new T.DirectionalLight(0xffdfa7, 3.8);
  sun.position.set(-12, 9, -7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, bottom: -11, top: 11, near: 0.1, far: 36 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.021;
  sun.shadow.bias = -0.00055;
  const fill = new T.HemisphereLight(0xe6f3ff, 0xe7c9aa, 2.14);
  const front = new T.DirectionalLight(0xfff1df, 0.38);
  front.position.set(3, 4, 6);
  scene.add(sun, fill, front);
  return sun;
}

export function buildWorld(eggs, seed, maps, cpu = false) {
  const scene = new T.Scene();
  const plants = groves(seed);
  const slots = layout(eggs, seed, plants);
  const shells = slots.map((p) => shell(p, maps.eggs[p.id], cpu));
  const floor = terrain(slots, maps.soil, cpu);
  const { foliage, leaves } = dress(scene, slots, maps, random(seed + 'plants'), floor, plants);
  const sun = sunrise(scene);
  scene.add(floor, ...shells);
  scene.updateMatrixWorld(true);
  return { scene, slots, shells, foliage, leaves, floor, sun };
}

// Only a viewport resize can reframe the clearing. Bidding and inspection
// never change the projection or the position of any object in the nest.
export function cameraFor(world, aspect) {
  const camera = new T.PerspectiveCamera(31, aspect, 0.08, 120);
  const portrait = aspect < 0.94;
  const angle = portrait ? PI / 2 : 0;
  const elevation = portrait ? 0.77 : 0.71;
  const target = new T.Vector3(0, 0.35, 0);
  const direction = new T.Vector3(sin(angle) * cos(elevation), sin(elevation), cos(angle) * cos(elevation));
  // Frame the whole clutch below the treeline with open soil in front.
  // Portrait screens keep a little more room for tapping individual eggs.
  // A shorter panorama leaves room to bring the portrait camera closer.
  // Reuse this ratio for the backdrop, atmosphere and ground blend.
  const skyRatio = portrait ? Math.max(0.66, 0.97 - 0.42 * aspect) : 0.89;
  const offset = portrait ? 0.21 : 0.265;
  const halfWidth = portrait ? 0.9 : 0.82;
  const halfHeight = portrait ? 0.62 : 0.43;
  const right = new T.Vector3(cos(angle), 0, -sin(angle));
  const up = new T.Vector3().crossVectors(direction, right);
  const slope = Math.tan((camera.fov * PI) / 360);
  const distance = Math.max(
    ...world.shells.map((shell) => {
      const p = shell.position.clone().sub(target);
      const v = p.dot(up),
        radius = 0.68;
      return (
        p.dot(direction) +
        Math.max(
          (Math.abs(p.dot(right)) + radius) / (halfWidth * slope * aspect),
          (Math.abs(v) + radius) / (slope * halfHeight),
        )
      );
    }),
  );
  camera.position.copy(direction).multiplyScalar(distance).add(target);
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
  camera.projectionMatrix.elements[9] = offset;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return { camera, skyRatio };
}

// Crop the same perspective frustum for both the renderer and pointer rays.
// Offsets are in viewport fractions, shared with the painted horizon and mist.
export function eggFrame(camera, shell, bottomSheet) {
  if (!shell) return { zoom: 1, x: 0, y: 0 };
  const p = shell.position.clone().project(camera);
  const zoom = bottomSheet ? 3.8 : 3.2;
  return {
    zoom,
    x: (bottomSheet ? 0.5 : 0.33) - zoom * (1 + p.x) / 2,
    // The soil extends past the overview. Keep even the nearest egg above the sheet.
    y: (bottomSheet ? 0.22 : 0.55) - zoom * (1 - p.y) / 2,
  };
}

export function frameCamera(camera, original, { zoom, x, y }) {
  camera.projectionMatrix.copy(original);
  const m = camera.projectionMatrix.elements;
  m[0] *= zoom;
  m[5] *= zoom;
  m[8] = 1 - zoom - 2 * x;
  m[9] = zoom * (1 + m[9]) + 2 * y - 1;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

// Illuminate only the silhouette. Keep the original textures and geometry intact.
export function highlight(world, camera, id, choices) {
  const view = new T.Vector3(),
    n = new T.Vector3();
  for (const mesh of world.shells) {
    const { egg } = mesh.userData;
    const active = choices.has(egg.id);
    const selected = active && egg.id === id;
    mesh.material.color.setScalar(!active ? 0.1 : id === undefined || selected ? 1 : 0.66);
    const { normal, color } = mesh.geometry.attributes;
    if (!selected && !mesh.userData.baseColor) continue;
    const base = (mesh.userData.baseColor ??= color.array.slice());
    if (selected) {
      view
        .copy(camera.position)
        .sub(mesh.position)
        .normalize()
        .applyQuaternion(mesh.quaternion.clone().invert());
      for (let i = 0; i < color.count; i++) {
        const f = (1 - clamp(n.fromBufferAttribute(normal, i).dot(view))) ** 2.6;
        color.setXYZ(i, base[i * 3] + 1.9 * f, base[i * 3 + 1] + 1.06 * f, base[i * 3 + 2] + 0.28 * f);
      }
    } else {
      color.array.set(base);
      delete mesh.userData.baseColor;
    }
    color.needsUpdate = true;
  }
}
