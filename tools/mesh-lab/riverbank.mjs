import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { dress, noise, random, sunrise } from './clearing-world.mjs';
import { morning } from './clearing-light.mjs';

const { sin, cos, PI, abs, hypot } = Math;
const smooth = T.MathUtils.smoothstep;
const channel = (z) => 1.34 * sin(0.49 * z + 0.5) - 0.32 * z;
const width = (z) => 0.92 + 0.29 * cos(1.07 * z + 1) + 0.12 * sin(2.4 * z);
const shore = (x, z) => abs(x - channel(z)) - width(z);
const edge = (x, z) => smooth(Math.min(15 - abs(x), 12 - abs(z)), 0, 3.4);

export function ground(x, z) {
  const d = shore(x, z) + 0.16 * (noise(3 * x, 3 * z) - 0.5);
  return (
    -0.18 +
    smooth(d, -0.46, 0.63) * (0.31 + 0.07 * noise(x, z)) +
    smooth(d, 0.3, 2.8) * (0.15 * noise(x * 0.45, z * 0.45) + 0.028 * noise(2 * x, 2 * z)) +
    (1 - edge(x, z)) * 0.38 * noise(x * 0.6, z * 0.6)
  );
}

// Choose stops once, independently of leaderboard order and viewport.
// Scatter the centres on dry ground, leaving a corridor along the water.
function stops(count) {
  const rand = random('Riverbend');
  const slots = [];
  for (let i = 0; i < count; i++) {
    let best,
      score = -Infinity;
    for (let k = 0; k < 850; k++) {
      const z = rand() * 12 - 6.25;
      const x = (2 * rand() - 1) * (9.15 - 0.15 * z);
      if (shore(x, z) < 1.56) continue;
      let clearance = Math.min(12.3 - 0.15 * z - abs(x), 9.1 - abs(z + 0.25));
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

// Stops belong to the landscape. An animal reserves a clear path to a free
// stop, then leaves its old stop available to anyone on the same bank.
function distanceToPath(p, a, b) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  const t = T.MathUtils.clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
  return hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

export function riverWalks(count, seed) {
  const rand = random('walks-' + seed);
  const slots = stops(Math.max(60, count));
  const trails = [];
  const routes = slots.map((a) =>
    slots.filter((b) => {
      const length = hypot(b.x - a.x, b.z - a.z);
      if (!length || length > 4.35) return false;
      for (let i = 1; i < 10; i++) {
        if (shore(a.x + ((b.x - a.x) * i) / 10, a.z + ((b.z - a.z) * i) / 10) < 1.18) return false;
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
  const heading = (a, b) => Math.atan2(a.z - b.z, b.x - a.x);
  const turn = (angle) => Math.atan2(sin(angle), cos(angle));
  const walkers = slots.slice(0, count).map((start) => ({
    x: start.x,
    z: start.z,
    yaw: start.phase,
    speed: start.speed,
    scale: 1,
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

  function free(a, b, walker) {
    return walkers.every((other) => {
      if (other === walker) return true;
      const c = other.from,
        d = other.to;
      const gap = T.MathUtils.clamp(0.66 * (walker.scale + other.scale), 1.32, 1.84);
      if (distanceToPath(c, a, b) < gap) return false;
      if (!d) return true;
      if (distanceToPath(d, a, b) < gap || distanceToPath(a, c, d) < gap || distanceToPath(b, c, d) < gap)
        return false;
      // Test for intersecting interiors as well as near misses at the ends.
      const side = (p, q, r) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
      return side(a, b, c) * side(a, b, d) >= 0 || side(c, d, a) * side(c, d, b) >= 0;
    });
  }

  function advance(dt) {
    if (!(dt > 0)) return;
    for (const w of walkers) {
      if (!w.to && (w.wait -= dt) <= 0) {
        let best = -Infinity;
        for (const dest of routes[slots.indexOf(w.from)]) {
          if (!free(w.from, dest, w)) continue;
          const score = rand() - 0.26 * abs(turn(heading(w, dest) - w.yaw)) - (dest === w.last ? 2 : 0);
          if (score > best) {
            best = score;
            w.to = dest;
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
      const step = Math.min(remaining, speed * dt * pace * (1 - smooth(abs(angle), 0.04, 0.45)));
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
        w.to = null;
        w.wait = 0.5 + rand() * 5;
      }
    }
  }
  return { walkers, slots, clearance, advance };
}

function land(soil, cpu) {
  const g = new T.PlaneGeometry(30, 24, 270, 216).rotateX(-PI / 2);
  const { position, uv } = g.attributes;
  const color = new T.BufferAttribute(new Float32Array(4 * position.count), 4);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      z = position.getZ(i),
      d = shore(x, z);
    position.setY(i, ground(x, z));
    uv.setXY(i, x / 4.3 + 0.04 * noise(x, z), z / 4.3 + 0.04 * noise(x + 0.5, z));
    const moss =
      smooth(noise(x * 0.67, z * 0.67) + noise(x * 4, z * 4) * 0.32, 0.55, 0.95) * smooth(d, 0.16, 1);
    const sand = 1 - smooth(d, 0.28, 1.35);
    const k =
      (0.53 + 0.33 * noise(x * 1.2, z * 1.2)) *
      (0.38 + 0.62 * smooth(d, -0.05, 0.42)) *
      (cpu ? 0.7 + 0.44 * noise(x * 0.53, z * 0.53) : 1);
    color.setXYZW(
      i,
      k * (1 + 0.68 * sand - 0.45 * moss),
      k * (1.1 + 0.6 * sand + 0.43 * moss),
      k * (1 + 0.57 * sand - 0.21 * moss),
      edge(x, z),
    );
  }
  g.setAttribute('color', color);
  g.computeVertexNormals();
  const floor = new T.Mesh(
    g,
    new T.MeshStandardMaterial({
      map: soil,
      bumpMap: soil,
      bumpScale: 0.012,
      roughness: 1,
      transparent: true,
      vertexColors: true,
    }),
  );
  floor.receiveShadow = true;
  return floor;
}

function water(clock) {
  const g = new T.PlaneGeometry(2, 24, 24, 256).rotateX(-PI / 2);
  const { position, uv } = g.attributes;
  const color = new T.BufferAttribute(new Float32Array(position.count * 4), 4);
  for (let i = 0; i < position.count; i++) {
    const z = position.getZ(i),
      u = position.getX(i),
      x = channel(z) + u * (width(z) + 0.32);
    position.setXYZ(i, x, 0, z);
    uv.setXY(i, x, z);
    const bank = smooth(shore(x, z), -1.05, 0.1);
    const k = 0.56 + 0.53 * noise(x * 1.45, z * 1.45) + 0.12 * sin(33 * z + sin(26 * x));
    color.setXYZW(
      i,
      k * (0.023 + 0.23 * bank),
      k * (0.115 + 0.19 * bank),
      k * (0.112 + 0.071 * bank),
      edge(x, z),
    );
  }
  g.setAttribute('color', color);
  const mat = new T.MeshLambertMaterial({ vertexColors: true, transparent: true });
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
    const key = Math.floor(p.getX(first) / 3) * 100 + Math.floor(p.getZ(first) / 3);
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
  const floor = land(maps.soil, cpu);
  const rand = random('Riverbend groves');
  function decorate({ plant, rock }) {
    // Clumps are rooted in the terrain and never shrink when an animal moves.
    for (let i = 0; i < 650; i++) {
      const x = rand() * 27 - 13.5,
        z = rand() * 21 - 10.5;
      const space = clearance(x, z);
      if (shore(x, z) < 0.15 || space < 0.68) continue;
      const fringe = smooth(Math.max(abs(x) / 9.6, abs(z) / 6.5), 0.72, 1.3);
      const size = Math.min(space - 0.48, (0.65 + 1.13 * fringe) * (0.38 + 0.73 * rand()));
      if (rand() < 0.17) rock(x, z, size, rand() < 0.6 ? 2 : 0);
      else {
        plant(x, z, size, rand() < 0.47 ? 0 : 1);
        if (rand() < 0.7) plant(x + 0.25 * size, z + 0.28 * size, size * 0.68, rand() < 0.26 ? 3 : 2);
      }
    }
    for (let i = 0; i < 390; i++) {
      const z = rand() * 21 - 10.5;
      const x = channel(z) + (rand() < 0.5 ? -1 : 1) * (width(z) - 0.34 + rand() * 0.98);
      const size = 0.054 + 0.48 * rand() ** 3;
      if (shore(x, z) > 0.24 && rand() < 0.42) plant(x, z, size * 1.62, rand() < 0.23 ? 3 : 2);
      else rock(x, z, size, rand() < 0.68 ? 1 : 2);
    }
    for (let i = 0; i < 610; i++) {
      const x = rand() * 23 - 11.5,
        z = rand() * 16 - 8;
      if (shore(x, z) > 0.45 && clearance(x, z) > 0.88) rock(x, z, 0.038 + 0.14 * rand() ** 2, 1);
    }
  }
  const start = scene.children.length;
  const { foliage, leaves } = dress(scene, slots, maps, rand, floor, null, { ground, decorate });
  scene.add(floor);
  const sun = sunrise(scene);
  sun.shadow.mapSize.set(1536, 1536);
  const light = cpu ? null : morning({ scene, sun, foliage, leaves });
  scene.add(water(light?.windTime));
  const shade = contact(floor);
  const landscape = scene.children.slice(start).filter((m) => m.isMesh);
  const view = new T.Frustum(),
    matrix = new T.Matrix4();
  let tiles;
  return (camera, paths, time, focused = false) => {
    shade(paths);
    if (light) {
      if (focused) {
        tiles ??= landscape.map(tileIndex);
        view.setFromProjectionMatrix(
          matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
      }
      if (tiles) for (const select of tiles) select(focused ? view : null);
      light.align(camera);
      light.windTime.value = time;
    }
  };
}

export function frameBank(camera, aspect, focus) {
  const portrait = aspect < 0.9;
  const span = portrait ? Math.max(16.0 / aspect, 21.5) : Math.max(22.9 / aspect, 15.2);
  const distance =
    (focus ? Math.max(2.8, 4.9 / aspect) * Math.max(0.45, focus.scale / 1.35) : span) /
    (2 * Math.tan((camera.fov * PI) / 360));
  const target = focus
    ? new T.Vector3(focus.x, focus.y + 0.24 * focus.scale, focus.z)
    : new T.Vector3(0, 0.18, portrait ? -0.32 : 0.32);
  const angle = focus ? 0.34 : portrait ? 0.74 : 0.56;
  camera.position
    .set(portrait ? cos(angle) : 0, sin(angle), portrait ? 0 : cos(angle))
    .multiplyScalar(distance)
    .add(target);
  camera.lookAt(target);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[9] = focus ? 0.035 : portrait ? 0.12 : 0.25;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld();
}
