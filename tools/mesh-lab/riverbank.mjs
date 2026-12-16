import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { dress, noise, random, sunrise } from './clearing-world.mjs';
import { morning } from './clearing-light.mjs';
import { flightPitch, overviewSpan } from './river-camera.mjs';

import {
  groves,
  channel,
  width,
  ground,
  shore,
  waterfall,
  landscape as buildLandscape,
} from './river-landscape.mjs';
export { ground };

const { sin, cos, PI, abs, hypot } = Math;
const smooth = T.MathUtils.smoothstep;
const outsideGroves = (x, z) => groves.every((g) => (x - g.x) ** 2 + (z - g.z) ** 2 >= g.r ** 2);
// Choose stops once, independently of leaderboard order and viewport.
// Scatter the centres on dry ground, leaving a corridor along the water.
function stops(count) {
  const rand = random('Riverbend');
  const slots = [];
  for (let i = 0; i < count; i++) {
    let best,
      score = -Infinity;
    for (let k = 0; k < 850; k++) {
      const z = rand() * 24 - 12;
      const x = (2 * rand() - 1) * (27 - 0.12 * z);
      if (shore(x, z) < 2.1 || !outsideGroves(x, z)) continue;
      let clearance = Math.min(32 - 0.12 * z - abs(x), 17 - abs(z));
      for (const p of slots) clearance = Math.min(clearance, hypot(p.x - x, p.z - z));
      if (clearance > score) {
        score = clearance;
        best = { x, z };
      }
    }
    slots.push({
      ...best,
      phase: rand() * 2 * PI,
      speed: 0.84 + 0.32 * rand(),
    });
  }
  return slots;
}

// A chain of discs covers the snout, shoulders, hips and bending tail. Fit
// each slice once at growth changes, including all eight walk poses and both
// ends of the idle breath. Use the same slice for a vertex throughout the
// cycle so interpolation always stays inside the disc.
function footprint(scale, shape, idle, cycle) {
  const slices = Array.from({ length: 9 }, () => ({
    left: Infinity,
    right: -Infinity,
    near: Infinity,
    far: -Infinity,
  }));
  for (let i = 0; i < shape.length; i += 3) {
    const x = shape[i],
      z = shape[i + 2];
    const b = slices[T.MathUtils.clamp(Math.floor((x + 1.15) * 4.25), 0, 8)];
    b.left = Math.min(b.left, x, x + idle[i]);
    b.right = Math.max(b.right, x, x + idle[i]);
    b.near = Math.min(b.near, z, z + idle[i + 2]);
    b.far = Math.max(b.far, z, z + idle[i + 2]);
    for (let j = i; j < cycle.length; j += shape.length) {
      const u = x + cycle[j],
        v = z + cycle[j + 2];
      b.left = Math.min(b.left, u);
      b.right = Math.max(b.right, u);
      b.near = Math.min(b.near, v);
      b.far = Math.max(b.far, v);
    }
  }
  return slices
    .filter((b) => isFinite(b.left))
    .map((b) => ({
      x: (scale * (b.left + b.right)) / 2,
      z: (scale * (b.near + b.far)) / 2,
      r: (scale * hypot(b.right - b.left, b.far - b.near)) / 2 + 0.055,
    }));
}

function discs(w, yaw = w.yaw, at = w) {
  const c = cos(yaw),
    s = sin(yaw);
  return w.body.map((p) => ({
    x: at.x + c * p.x + s * p.z,
    z: at.z - s * p.x + c * p.z,
    r: p.r,
  }));
}

function overlap(a, b) {
  for (const p of a)
    for (const q of b) {
      if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 < (p.r + q.r) ** 2) return true;
    }
  return false;
}

// Stops belong to the landscape. An animal reserves a clear path to a free
// stop, then leaves its old stop available to anyone on the same bank.
function distanceToPath(p, a, b) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  if (!dx && !dz) return hypot(p.x - a.x, p.z - a.z);
  const t = T.MathUtils.clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
  return hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

// A route consists of a turn and a straight walk. Each disc sweeps a
// capsule. Short chords with a small arc allowance cover the turning tail.
function reserve(w, dest) {
  const yaw = heading(w, dest),
    angle = turn(yaw - w.yaw);
  const steps = Math.ceil(abs(angle) / 0.3);
  const sweep = [];
  let at = discs(w);
  for (let i = 1; i <= steps; i++) {
    const next = discs(w, w.yaw + (angle * i) / steps);
    for (let j = 0; j < at.length; j++) sweep.push({ a: at[j], b: next[j], r: at[j].r + 0.018 * w.scale });
    at = next;
  }
  const end = discs(w, yaw, dest);
  for (let i = 0; i < at.length; i++) sweep.push({ a: at[i], b: end[i], r: at[i].r });
  return sweep;
}

const heading = (a, b) => Math.atan2(a.z - b.z, b.x - a.x);
const turn = (angle) => Math.atan2(sin(angle), cos(angle));
const side = (p, q, r) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
function conflict(a, b, c, d, gap) {
  if (
    Math.max(a.x, b.x) + gap < Math.min(c.x, d.x) ||
    Math.max(c.x, d.x) + gap < Math.min(a.x, b.x) ||
    Math.max(a.z, b.z) + gap < Math.min(c.z, d.z) ||
    Math.max(c.z, d.z) + gap < Math.min(a.z, b.z)
  )
    return false;
  return (
    distanceToPath(c, a, b) < gap ||
    distanceToPath(d, a, b) < gap ||
    distanceToPath(a, c, d) < gap ||
    distanceToPath(b, c, d) < gap ||
    (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0)
  );
}

export function riverWalks(count, seed) {
  const rand = random('walks-' + seed);
  const slots = stops(Math.max(116, count));
  const trails = [];
  const routes = slots.map((a) =>
    slots.filter((b) => {
      const length = hypot(b.x - a.x, b.z - a.z);
      if (!length || length > 8.5 || groves.some((g) => distanceToPath(g, a, b) < g.r)) return false;
      for (let i = 1; i < 10; i++) {
        if (shore(a.x + ((b.x - a.x) * i) / 10, a.z + ((b.z - a.z) * i) / 10) < 1.65) return false;
      }
      if (a.x < b.x) trails.push([a, b]);
      return true;
    }),
  );
  const clearance = (x, z) => {
    let d = Infinity;
    const point = { x, z };
    for (const [a, b] of trails) d = Math.min(d, distanceToPath(point, a, b));
    return d;
  };
  let resized = false;
  const walkers = slots.slice(0, count).map((start) => ({
    x: start.x,
    z: start.z,
    yaw: start.phase,
    speed: start.speed,
    scale: 1,
    reach: 0,
    body: [],
    sweep: [],
    fit(scale, shape, idle, cycle) {
      this.body = footprint(scale, shape, idle, cycle);
      this.reach = Math.max(...this.body.map((p) => hypot(p.x, p.z) + p.r)) + 0.018 * scale;
      this.scale = scale;
      resized = true;
    },
    from: start,
    to: null,
    last: null,
    wait: rand() * 4,
    step: 0,
    walking: 0,
    distance: 0,
    pose(scale) {
      this.scale = scale;
      const reach = 0.27 * scale,
        dx = reach * cos(this.yaw),
        dz = -reach * sin(this.yaw);
      const front = ground(this.x + dx, this.z + dz),
        back = ground(this.x - dx, this.z - dz);
      return {
        x: this.x,
        z: this.z,
        y: (front + back + 2 * ground(this.x, this.z)) / 4,
        yaw: this.yaw,
        scale,
        pitch: Math.atan2(front - back, 2 * reach),
        walking: this.walking,
        step: this.step,
      };
    },
  }));

  function plan(w, dest) {
    // Growth can interrupt a trip between stops. Only reuse a trail in
    // that case if its new start still keeps the animal on its own bank.
    if (w.x !== w.from.x || w.z !== w.from.z) {
      if (hypot(dest.x - w.x, dest.z - w.z) > 8.5 || groves.some((g) => distanceToPath(g, w, dest) < g.r))
        return null;
      for (let i = 1; i < 10; i++)
        if (shore(w.x + ((dest.x - w.x) * i) / 10, w.z + ((dest.z - w.z) * i) / 10) < 1.65) return null;
    }
    const nearby = [];
    for (const o of walkers) {
      if (o === w) continue;
      // Leave room to turn around once the two animals arrive.
      const end = o.to ?? o;
      if (hypot(dest.x - end.x, dest.z - end.z) < Math.min(3.5, w.reach + o.reach)) return null;
      if (conflict(w, dest, o, o.to ?? o, 1.32)) return null;
      if (conflict(w, dest, o, o.to ?? o, w.reach + o.reach)) nearby.push(o);
    }
    const path = reserve(w, dest);
    for (const o of nearby) {
      for (const p of path) for (const q of o.sweep) if (conflict(p.a, p.b, q.a, q.b, p.r + q.r)) return null;
    }
    return path;
  }

  function park(w) {
    w.to = null;
    w.sweep = discs(w).map((p) => ({ a: p, b: p, r: p.r }));
  }

  // Refit the whole herd together before drawing a new trading mark. A
  // week-long skip can put two newly grown animals in the same space.
  function refit() {
    resized = false;
    const placed = [];
    for (const w of walkers) {
      const fits = (at, yaw) => {
        const body = discs(w, yaw, at);
        return placed.every((o) => hypot(at.x - o.x, at.z - o.z) > 1.32 && !overlap(body, o.standing));
      };
      if (!fits(w, w.yaw)) {
        const candidates = [
          w,
          ...slots.slice().sort((a, b) => hypot(a.x - w.x, a.z - w.z) - hypot(b.x - w.x, b.z - w.z)),
        ];
        search: for (const at of candidates) {
          for (let i = 0; i < 24; i++) {
            const yaw = w.yaw + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * PI) / 12;
            if (!fits(at, yaw)) continue;
            w.x = at.x;
            w.z = at.z;
            w.yaw = yaw;
            if (at !== w) w.from = at;
            w.to = null;
            break search;
          }
        }
      }
      placed.push({ x: w.x, z: w.z, standing: discs(w) });
    }
    const destinations = walkers.map((w) => w.to);
    walkers.forEach(park);
    for (const [i, w] of walkers.entries()) {
      const dest = destinations[i];
      if (!dest) continue;
      const path = plan(w, dest);
      if (path) {
        w.to = dest;
        w.sweep = path;
      } else w.wait = 0.6 + rand();
    }
  }

  function advance(dt) {
    if (resized) refit();
    if (!(dt > 0)) return;
    for (const w of walkers) {
      if (!w.to && (w.wait -= dt) <= 0) {
        let best = -Infinity;
        const choices = w.x === w.from.x && w.z === w.from.z ? routes[slots.indexOf(w.from)] : slots;
        for (const dest of choices) {
          const score = rand() - 0.26 * abs(turn(heading(w, dest) - w.yaw)) - (dest === w.last ? 2 : 0);
          if (score > best) {
            const path = plan(w, dest);
            if (!path) continue;
            best = score;
            w.to = dest;
            w.sweep = path;
          }
        }
        if (!w.to) w.wait = 0.4 + rand();
        else w.distance = 0;
      }
      if (!w.to) {
        w.walking = Math.max(0, w.walking - dt * 3);
        continue;
      }
      // Blend at rest. Scaling both stride amplitude and phase speed during
      // starts and stops makes planted feet slide across the ground.
      if (w.walking < 1) {
        w.walking = Math.min(1, w.walking + dt * 5);
        continue;
      }
      const to = w.to;
      const remaining = hypot(to.x - w.x, to.z - w.z);
      const angle = turn(heading(w, to) - w.yaw);
      const pivot = T.MathUtils.clamp(angle, -1.32 * dt, 1.32 * dt);
      w.yaw += pivot;
      const speed = 0.29 * w.speed * Math.pow(w.scale, 0.55);
      const pace = (0.2 + 0.8 * smooth(w.distance, 0, 0.42)) * (0.2 + 0.8 * smooth(remaining, 0, 0.44));
      const step = Math.min(remaining, speed * dt * pace * (abs(angle) <= 1.32 * dt ? 1 : 0));
      w.distance += step;
      // One cycle of the fitted walk covers about 0.19 model units.
      w.step += Math.hypot(step / (0.19 * w.scale), pivot * 1.15);
      w.x += cos(w.yaw) * step;
      w.z -= sin(w.yaw) * step;
      if (remaining - step < 0.001) {
        w.x = to.x;
        w.z = to.z;
        w.last = w.from;
        w.from = to;
        park(w);
        w.wait = 0.5 + rand() * 5;
      }
    }
  }
  return { walkers, slots, clearance, advance };
}

function land(maps, cpu) {
  const g = new T.PlaneGeometry(66, 38, 396, 228).rotateX(-PI / 2);
  const { position, uv } = g.attributes;
  const color = new T.BufferAttribute(new Float32Array(4 * position.count), 4);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      z = position.getZ(i),
      d = shore(x, z);
    position.setY(i, ground(x, z));
    uv.setXY(i, x / 2.5 + 0.04 * noise(x, z), z / 2.5 + 0.04 * noise(x + 0.5, z));
    const moss =
      smooth(noise(x * 0.67, z * 0.67) + noise(x * 4, z * 4) * 0.32, 0.55, 0.95) * smooth(d, 0.16, 1);
    const sand = 1 - smooth(d, 0.28, 1.35);
    const shade =
      0.59 + 0.58 * smooth(noise(x * 0.23, z * 0.26) + 0.31 * noise(x * 0.71, z * 0.7), 0.29, 0.83);
    const k =
      shade *
      (0.36 + 0.35 * noise(x * 1.2, z * 1.2)) *
      (0.38 + 0.62 * smooth(d, -0.05, 0.42)) *
      (cpu ? 0.7 + 0.44 * noise(x * 0.53, z * 0.53) : 1);
    color.setXYZW(
      i,
      k * (1 + 0.68 * sand - 0.45 * moss),
      k * (0.92 + 0.4 * sand + 0.23 * moss),
      k * (0.66 + 0.19 * sand - 0.25 * moss),
      1,
    );
  }
  g.setAttribute('color', color);
  g.computeVertexNormals();
  const floor = new T.Mesh(
    g,
    new T.MeshStandardMaterial({
      map: maps.litter ?? maps.soil,
      normalMap: maps['litter-normal'] ?? null,
      normalScale: new T.Vector2(0.84, 0.84),
      roughness: 1,
      vertexColors: true,
    }),
  );
  floor.receiveShadow = true;
  return floor;
}

function water(clock) {
  const g = new T.PlaneGeometry(2, 130, 18, 680).rotateX(-PI / 2);
  const { position, uv } = g.attributes;
  const color = new T.BufferAttribute(new Float32Array(position.count * 4), 4);
  for (let i = 0; i < position.count; i++) {
    const z = position.getZ(i) + 46,
      u = position.getX(i),
      x = channel(z) + u * (width(z) + 0.32);
    position.setXYZ(i, x, 0, z);
    uv.setXY(i, x, z);
    const bank = smooth(shore(x, z), -1.05, 0.1);
    const k = 0.56 + 0.53 * noise(x * 1.45, z * 1.45) + 0.12 * sin(33 * z + sin(26 * x));
    color.setXYZW(i, k * (0.023 + 0.23 * bank), k * (0.115 + 0.19 * bank), k * (0.112 + 0.071 * bank), 1);
  }
  g.setAttribute('color', color);
  const mat = new T.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.flowTime = clock;
    shader.vertexShader =
      'varying vec2 river;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nriver = position.xz;');
    shader.fragmentShader =
      'varying vec2 river; uniform float flowTime;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec2 point = river - vec2(0.,.22)*flowTime;
        float drift = sin(point.y*5. + sin(point.x*6. - flowTime));
        float ripple = sin(51.*point.y + 1.7*drift + sin(19.*point.x + point.y*14.))
          + .77*cos(73.*point.y - point.x*13. + 2.*drift + flowTime*2.);
        float sheen = smoothstep(1.23,1.78,ripple);
        float sky = smoothstep(-.7,.84,cos(river.x*3. + 1.5*sin(river.y*1.6)) + ripple*.21);
        outgoingLight += vec3(.058,.09,.105)*sky + vec3(1.,.87,.56)*sheen*(.06+.5*sky);
        #include <opaque_fragment>
      `,
      );
  };
  const mesh = new T.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

// Soft occlusion follows the belly, head and tail on the ground mesh itself.
// Save the original colours after baking plant shadows so movement never
// leaves trails, even for the software renderer.
function contact(floor) {
  const { color, position } = floor.geometry.attributes;
  const { width, height, widthSegments: nx, heightSegments: nz } = floor.geometry.parameters;
  color.setUsage(T.DynamicDrawUsage);
  const base = color.array.slice();
  return (paths) => {
    color.array.set(base);
    for (const { x, z, yaw, scale } of paths) {
      const r = 1.1 * scale;
      const left = Math.max(0, Math.floor(((x - r) / width + 0.5) * nx));
      const right = Math.min(nx, Math.ceil(((x + r) / width + 0.5) * nx));
      const start = Math.max(0, Math.floor(((z - r) / height + 0.5) * nz));
      const end = Math.min(nz, Math.ceil(((z + r) / height + 0.5) * nz));
      const c = cos(yaw) / scale,
        s = sin(yaw) / scale;
      for (let row = start; row <= end; row++)
        for (let col = left; col <= right; col++) {
          const i = row * (nx + 1) + col;
          const dx = position.getX(i) - x,
            dz = position.getZ(i) - z;
          const u = dx * c - dz * s,
            v = dx * s + dz * c;
          const body = ((u - 0.16) / 0.84) ** 2 + (v / 0.43) ** 2;
          const tail = ((u + 0.42) / 0.62) ** 2 + (v / 0.165) ** 2;
          const f = 1 - 0.9 * Math.max(0, 1 - Math.min(body, tail + 0.19)) ** 2;
          color.setXYZ(i, color.getX(i) * f, color.getY(i) * f, color.getZ(i) * f);
        }
    }
    color.needsUpdate = true;
  };
}

// Keep one draw per material. In close-ups, submit just the terrain tiles
// within the camera frustum, including a margin for wind and cast shadows.
function tileIndex(mesh) {
  const g = mesh.geometry,
    p = g.attributes.position,
    index = g.index;
  const bins = new Map(),
    point = new T.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const first = index.array[i];
    const key = Math.floor(p.getX(first) / 3) * 1000 + Math.floor(p.getZ(first) / 3);
    if (!bins.has(key)) bins.set(key, { box: new T.Box3(), indices: [], active: true });
    const tile = bins.get(key);
    for (let j = i; j < i + 3; j++) {
      const id = index.array[j];
      tile.box.expandByPoint(point.fromBufferAttribute(p, id));
      tile.indices.push(id);
    }
  }
  const tiles = [...bins.values()];
  for (const tile of tiles) {
    tile.indices = index.array.constructor.from(tile.indices);
    tile.box.expandByScalar(mesh.castShadow ? 2.5 : 0.25);
  }
  return (view) => {
    let changed = false;
    for (const tile of tiles) {
      const active = !view || view.intersectsBox(tile.box);
      if (tile.active !== active) changed = true;
      tile.active = active;
    }
    if (!changed) return;
    let count = 0;
    for (const tile of tiles) {
      if (!tile.active) continue;
      index.array.set(tile.indices, count);
      count += tile.indices.length;
    }
    g.setDrawRange(0, count);
    index.needsUpdate = true;
  };
}

export function riverbank(scene, { slots, clearance }, maps, cpu) {
  const floor = land(maps, cpu);
  const rand = random('Riverbend groves');
  function decorate({ plant, rock }) {
    for (const { x, z, r } of groves) {
      for (let j = 0; j < 12; j++) {
        const a = j * 2.4;
        const size = (r - 0.76) * (0.47 + rand() * 0.59);
        plant(x + 0.94 * cos(a), z + 0.86 * sin(a), size, [0, 1, 3, 2, 1][j % 5]);
      }
    }
    // Clumps are rooted in the terrain and never shrink when an animal moves.
    for (let i = 0; i < 1220; i++) {
      const x = rand() * 64 - 32,
        z = rand() * 36 - 18;
      const space = clearance(x, z);
      if (shore(x, z) < 0.15 || space < 0.5) continue;
      const fringe = smooth(Math.max(abs(x) / 25, abs(z) / 10), 0.72, 1.3);
      const size = Math.min(space - 0.28, (0.65 + 1.13 * fringe) * (0.38 + 0.73 * rand()));
      if (rand() < 0.17) rock(x, z, size, rand() < 0.6 ? 2 : 0);
      else {
        plant(x, z, size, rand() < 0.47 ? 0 : 1);
        if (rand() < 0.7) plant(x + 0.25 * size, z + 0.28 * size, size * 0.68, rand() < 0.26 ? 3 : 2);
      }
    }
    for (let i = 0; i < 510; i++) {
      const z = rand() * 36 - 18;
      const x = channel(z) + (rand() < 0.5 ? -1 : 1) * (width(z) - 0.34 + rand() * 0.98);
      const size = 0.054 + 0.48 * rand() ** 3;
      if (shore(x, z) > 0.24 && rand() < 0.42) plant(x, z, size * 1.62, rand() < 0.23 ? 3 : 2);
      else rock(x, z, size, rand() < 0.68 ? 1 : 2);
    }
    for (let i = 0; i < 610; i++) {
      const x = rand() * 57 - 28.5,
        z = rand() * 25 - 12.5;
      if (shore(x, z) > 0.45 && clearance(x, z) > 0.88) rock(x, z, 0.038 + 0.14 * rand() ** 2, 1);
    }
  }
  const start = scene.children.length;
  dress(scene, slots, maps, rand, floor, null, { ground, decorate });
  scene.add(floor);
  buildLandscape(scene, maps);
  scene.fog = new T.Fog(0xffd5a3, 33, 102);

  const sun = sunrise(scene);
  sun.color.setHex(0xffd893);
  sun.intensity = 4.85;
  scene.children.find((m) => m.isHemisphereLight).intensity = 1.78;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 24, bottom: -24, far: 90 });
  sun.shadow.camera.updateProjectionMatrix();
  const light = cpu ? null : morning({ scene, sun });
  // The sun and wind stay fixed in world space as the camera travels.
  light?.align({ quaternion: new T.Quaternion() });
  sun.position.multiplyScalar(2.6);
  scene.add(water(light?.windTime));
  const shade = contact(floor);
  const landscape = scene.children.slice(start).filter((m) => m.isMesh);
  const cascade = waterfall(scene, cpu);
  scene.background = scene.fog.color;
  const view = new T.Frustum(),
    matrix = new T.Matrix4();
  let tiles;
  return (camera, paths, time, focused = false) => {
    shade(paths);
    cascade(time);
    if (camera) {
      const height = camera.position.y;
      scene.fog.near = height / Math.max(0.1, Math.sin(-camera.rotation.x)) + 3;
      scene.fog.far = scene.fog.near + 51;
    }
    if (light) {
      if (focused) {
        tiles ??= landscape.map(tileIndex);
        view.setFromProjectionMatrix(
          matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
      }
      if (tiles) for (const select of tiles) select(focused ? view : null);
      light.windTime.value = time;
    }
  };
}

export function frameBank(camera, aspect, focus, view) {
  const overview = !focus && (!view || view.overview);
  const zoom = overview ? 17 / overviewSpan(aspect) : (view?.zoom ?? 1);
  const pitch = focus ? 0.34 : flightPitch;
  camera.fov = focus ? 30 : 40;
  const span = focus ? Math.max(2.8, 4.9 / aspect) * Math.max(0.45, focus.scale / 1.35) : 17;
  const distance = span / (2 * Math.tan((camera.fov * PI) / 360) * zoom);
  const x = T.MathUtils.clamp((focus?.x ?? 0) + (overview ? 0 : (view?.x ?? 0)), -28, 28);
  const z = T.MathUtils.clamp((focus?.z ?? 0) + (overview ? 0 : (view?.z ?? 0)), -12, 12);
  const y = focus ? focus.y + 0.24 * focus.scale : 0.18;
  camera.position.set(x, y + distance * sin(pitch), z + distance * cos(pitch));
  camera.position.y = Math.max(camera.position.y, ground(camera.position.x, camera.position.z) + 0.15);
  camera.rotation.set(-pitch, 0, 0);
  camera.far = distance + 245;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[9] = focus ? 0.035 : 0.08 + 0.22 * smooth(zoom, 0.65, 1);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld();
}
