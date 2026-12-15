import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { circuit, layer } from './habitat-scene.mjs';
import { growthAt } from './review-growth.mjs';
const { sin, cos, PI, hypot } = Math,
  tau = PI * 2;

// The walker, contact solver, camera and terrain all sample this same bed.
export function siteTrack(original, site) {
  if (!site.seed) return original;
  const phase = site.seed * 0.17;
  return circuit(
    original.radius,
    (x, z) =>
      original.bed(x, z) +
      site.relief * (0.7 * sin(0.87 * x + 0.53 * z + phase) + 0.3 * cos(1.32 * z - 0.48 * x + phase * 2)),
  );
}

function tint(mesh, rgb) {
  const { color } = mesh.geometry.attributes;
  for (let i = 0; i < color.count; i++)
    color.setXYZ(i, color.getX(i) * rgb[0], color.getY(i) * rgb[1], color.getZ(i) * rgb[2]);
}

export function dressSite(world, site, track, maps) {
  const { scene, ground, sun, dome, shallows } = world;
  let seed = site.seed;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  sun.color.setHex(site.sun);
  scene.fog.color.setHex(site.fog);
  const night = site.effect === 'moonlight';
  if (night) {
    sun.intensity = 3.2;
    // Keep the silhouette visible against dark water from a low orbit.
    const rim = new T.DirectionalLight(0x8bd6ff, 5.4);
    rim.position.set(-1, 2, -4);
    scene.add(rim);
    world.camera.userData.rim = world.reflection.camera.userData.rim = 1.28;
    for (const light of scene.children)
      if (light.isLight && light !== sun && light !== rim) {
        light.color.setHex(0x95bfff);
        light.intensity *= 0.58;
      }
  }
  if (site.effect === 'drizzle' || site.effect === 'rain') scene.fog.density *= 1.6;
  for (const m of scene.children) {
    if (!m.isMesh || m === shallows || m === world.ripples?.mesh || m.material.map === world.water) continue;
    tint(m, m === ground ? site.ground : m === dome ? site.sky : site.foliage);
  }
  if (world.mist && site.family === 'forest') {
    const c = new T.Color(site.sun);
    world.mist.material.color.copy(c);
    world.mist.userData.tint = c.toArray();
  }
  const animate = [];
  if (site.family === 'forest') grove(scene, track, site, random, maps);
  if (site.effect === 'driftwood') driftwood(scene, track, maps, random);
  if (night) moon(scene);
  if (site.petals || site.effect === 'rain' || site.effect === 'drizzle' || night)
    animate.push(weather(scene, track, site, random));
  if (['scree', 'mud', 'shingle', 'rain'].includes(site.effect))
    animate.push(footfalls(scene, track, site, random));
  if (!animate.length) return;
  const update = world.update;
  world.update = (frame, age, head, view, aspect, actor) => {
    update(frame, age, head, view, aspect, actor);
    for (const tick of animate) tick(frame, growthAt(age).scale, actor);
  };
}

function matte(map = null, extra = {}) {
  return new T.MeshBasicMaterial({ map, side: T.DoubleSide, vertexColors: true, ...extra });
}

// Curved wood, jointed bamboo and the ribs of long leaves share a swept tube.
function branch(batch, start, end, radius, taper, bend, tone, joints = false) {
  const axis = end.clone().sub(start),
    length = axis.length();
  const u = new T.Vector3(0, 0, 1).cross(axis).normalize(),
    v = u.clone().cross(axis).normalize();
  const p = new T.Vector3();
  batch.grid(7, joints ? 48 : 8, (s, t, put, _, j) => {
    const a = s * tau,
      band = joints && j % 4 === 0;
    const r = radius * (1 - t * taper) * (band ? 1.17 : 1);
    p.copy(start)
      .lerp(end, t)
      .addScaledVector(u, r * cos(a))
      .addScaledVector(v, r * sin(a));
    p.y += bend * sin(t * PI);
    const k = (0.76 + 0.27 * cos(a) + 0.1 * t) * (band ? 0.44 : 1);
    put(p.x, p.y, p.z, s, t * length * 0.74, k * tone[0], k * tone[1], k * tone[2]);
  });
}
function driftwood(scene, { bed, radius }, maps, random) {
  const wood = layer(scene, matte(maps.bark));
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4 - 1.7,
      r = radius + (i % 2 ? 1 : -1) * (0.9 + random() * 0.17);
    const x = r * cos(a),
      z = radius + r * sin(a);
    const root = new T.Vector3(x, bed(x, z) - 0.034, z);
    const end = root.clone().add(new T.Vector3(-sin(a), 0, cos(a)).multiplyScalar(0.71 + random() * 0.9));
    end.y = bed(end.x, end.z) + 0.014;
    const tone = [1.41, 1.56, 1.76];
    branch(wood, root, end, 0.115, 0.63, 0.082, tone);
    for (let j = 0; j < 5; j++) {
      const base = root.clone().lerp(end, random() * 0.43);
      const tip = base
        .clone()
        .add(new T.Vector3(0.45 * random() - 0.24, 0.07 + 0.24 * random(), 0.53 * random() - 0.26));
      branch(wood, base, tip, 0.043, 0.91, 0.071, tone);
    }
  }
  wood.finish();
}

function grove(scene, { bed, radius }, site, random, maps) {
  const { effect, petals } = site;
  const plants = layer(scene, matte());
  const broad = effect === 'banana' ? layer(scene, matte(maps.understory)) : null;
  const bark = layer(scene, matte(maps.bark));
  const bamboo = effect === 'bamboo',
    pine = effect === 'pine',
    banana = effect === 'banana';
  const palette = petals?.map((hex) => new T.Color(hex));
  function leaf(p, a, len, width, rise, arch, color) {
    const wide = banana && width > 0.06;
    (wide ? broad : plants).grid(wide ? 6 : 2, wide ? 12 : 4, (u, t, put) => {
      const side = u * 2 - 1,
        w = side * width * sin(t * PI) ** 0.66;
      const d = t * len;
      const h = rise * t + arch * sin(PI * t) - Math.abs(w) * 0.47;
      const k = (0.78 + 0.17 * side + 0.23 * t) * (wide ? 0.94 + 0.1 * cos(t * 81) : 1);
      put(
        p.x + cos(a) * d - sin(a) * w,
        p.y + h,
        p.z + sin(a) * d + cos(a) * w,
        0.73 + 0.048 * t + 0.046 * side,
        0.835 + 0.1 * t - 0.025 * side,
        k * (wide ? 1.22 : color.r),
        k * (wide ? 1.32 : color.g),
        k * (wide ? 0.66 : color.b),
      );
    });
  }
  function bouquet(p, size) {
    for (let i = 0; i < 7; i++) {
      const a = 2.4 * i,
        d = size * random() * 1.95;
      const center = p.clone().add(new T.Vector3(d * cos(a), size * (random() - 0.4), d * sin(a)));
      const c = palette[Math.floor(random() * palette.length)];
      for (let j = 0; j < 5; j++)
        leaf(center, a + (j * tau) / 5, size, size * 0.46, size * 0.36, size * 0.19, c);
    }
  }
  // The camera stays within 3.04 m of the path. Tall stands grow beyond it.
  if (bamboo || pine || banana || effect === 'blossom') {
    const count = bamboo ? 113 : banana ? 31 : pine ? 49 : 34;
    for (let i = 0; i < count; i++) {
      const a = (tau * (i + random())) / count,
        r = radius + (banana ? 5.2 : 3.9) + random() * 2.75;
      const x = r * cos(a),
        z = radius + r * sin(a);
      const base = new T.Vector3(x, bed(x, z) - 0.15, z);
      const h = bamboo
        ? 6 + random() * 4
        : pine
          ? 7 + random() * 3
          : banana
            ? 0.94 + random() * 1.65
            : 1.24 + random() * 2.38;
      const top = base.clone().add(new T.Vector3(random() - 0.5, h, random() - 0.5));
      if (bamboo) {
        branch(plants, base, top, 0.04 + random() * 0.086, 0.36, 0, [0.14, 0.26, 0.033], true);
      } else {
        branch(
          bark,
          base,
          top,
          pine ? 0.165 + random() * 0.18 : 0.094,
          pine ? 0.36 : 0.72,
          0.12,
          [0.91, 0.78, 0.43],
        );
      }
      for (let j = 0; j < (pine ? 12 : banana ? 9 : 5); j++) {
        const angle = j * 2.4 + i * 1.18;
        const start = base.clone().lerp(top, banana ? 0.87 + 0.13 * random() : 0.12 + 0.87 * random());
        if (banana) {
          leaf(
            start,
            angle,
            1.02 + random() * 0.96,
            0.36 + random() * 0.17,
            0.43 * random() - 0.45,
            0.51 + random() * 0.55,
            new T.Color(j % 3 ? 0x558925 : 0x88ad32),
          );
          continue;
        }
        const d = (pine ? 1.46 : 0.74) * (0.55 + 0.65 * random());
        const tip = start.clone().add(new T.Vector3(d * cos(angle), pine ? -0.23 : 0.17, d * sin(angle)));
        branch(bark, start, tip, pine ? 0.042 : 0.022, 0.85, -0.072, [0.87, 0.72, 0.45]);
        for (let k = 0; k < (pine ? 18 : 7); k++) {
          const origin = tip.clone().lerp(start, k / (pine ? 19 : 9));
          leaf(
            origin,
            angle + (k % 2 ? 1 : -1) * (0.53 + 0.93 * random()),
            0.19 + random() * 0.28,
            pine ? 0.067 : 0.046,
            -0.13,
            0.073,
            new T.Color(pine ? 0x4b621e : bamboo ? 0x8da93c : 0x547631),
          );
        }
        if (effect === 'blossom') bouquet(tip, 0.082 + random() * 0.09);
      }
    }
    bark.finish();
  }
  // Planting along the verge stays below the sight line of a hatchling.
  for (let i = 0; i < 116; i++) {
    const a = (tau * (i + random())) / 116,
      r = radius + (i % 2 ? 1 : -1) * (0.88 + random() * 0.85);
    const x = r * cos(a),
      z = radius + r * sin(a),
      p = new T.Vector3(x, bed(x, z) - 0.014, z);
    if (banana && i % 4 === 0) {
      const d = radius + 2.72 + random() * 0.28;
      const x = d * cos(a),
        z = radius + d * sin(a);
      const base = new T.Vector3(x, bed(x, z) - 0.03, z);
      for (let j = 0; j < 6; j++)
        leaf(
          base,
          j * 2.4 + i,
          0.33 + random() * 0.23,
          0.119,
          0.14,
          0.091 * random() + 0.08,
          new T.Color(j % 2 ? 0x506d15 : 0x708630),
        );
    }
    const len = 0.08 + 0.15 * random();
    for (let j = 0; j < 9; j++)
      leaf(
        p,
        j * 2.4,
        len * random(),
        len * 0.069,
        len * (0.39 + 0.56 * random()),
        len * 0.22,
        new T.Color(effect === 'drizzle' ? 0x519f7b : effect === 'mud' ? 0xb57833 : 0x81953c).multiplyScalar(
          0.32 + random() * 0.65,
        ),
      );
    if (effect === 'blossom' && i % 2 === 0)
      bouquet(p.add(new T.Vector3(0, 0.78 * len, 0)), 0.031 + random() * 0.024);
  }
  if (palette || pine || effect === 'mud') {
    for (let i = 0; i < (effect === 'litter' ? 2300 : 930); i++) {
      const a = random() * tau,
        r = radius + 2.73 * (random() - 0.5);
      const x = r * cos(a),
        z = radius + r * sin(a),
        p = new T.Vector3(x, bed(x, z) + 0.005, z);
      const l = 0.025 + random() * (effect === 'litter' ? 0.092 : 0.054);
      const c = palette ? palette[i % palette.length] : new T.Color(0xad6927);
      leaf(
        p,
        a + i,
        l,
        l * (pine ? 0.05 : 0.4),
        0.003,
        0.009,
        c.clone().multiplyScalar(0.32 + random() * 0.61),
      );
    }
  }
  plants.finish();
  broad?.finish();
}

function moon(scene) {
  const disk = layer(scene, matte(null, { fog: false }));
  const normal = new T.Vector3(-0.237, 0.126, -0.94).normalize();
  const east = new T.Vector3(0, 1, 0).cross(normal).normalize(),
    north = normal.clone().cross(east);
  const p = new T.Vector3();
  disk.grid(56, 16, (u, v, put) => {
    p.copy(normal)
      .multiplyScalar(116)
      .addScaledVector(east, 18 * v * cos(tau * u))
      .addScaledVector(north, 18 * v * sin(tau * u));
    const k = v < 0.18 ? 1.1 - 0.12 * sin(7 * u) * sin(49 * v) : 0.21 * (1 - v) ** 4;
    put(p.x, p.y, p.z, u, v, k * 0.83, k * 0.96, k);
  });
  // The halo is additive in both renderers and sits behind the distant ridges.
  const m = disk.finish();
  m.userData.reflect = true;
  m.material.blending = T.AdditiveBlending;
  m.material.transparent = true;
  m.material.depthWrite = false;
  m.material.forceSinglePass = true;
}

function weather(scene, { radius, bed }, site, random) {
  const night = site.effect === 'moonlight',
    rain = !night && !site.petals;
  const count = rain ? 1280 : night ? 145 : 198;
  const batch = layer(
    scene,
    matte(null, {
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      forceSinglePass: true,
    }),
  );
  const specs = [];
  for (let i = 0; i < count; i++) {
    const a = random() * tau,
      r = radius + (random() - 0.5) * (rain ? 6 : 4);
    const x = r * cos(a),
      z = radius + r * sin(a);
    const c = new T.Color(night ? 0xffe37a : rain ? 0xc5e8ff : site.petals[i % site.petals.length]);
    specs.push({
      x,
      z,
      c,
      phase: random(),
      size: 0.5 + random(),
      floor: Math.max(night ? 0 : -1, bed(x, z)),
    });
    batch.grid(2, 2, (_, __, put) => put(0, 0, 0, 0, 0, 0, 0, 0));
  }
  const mesh = batch.finish();
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  const { position, color } = mesh.geometry.attributes;
  return (frame) => {
    const t = frame.time;
    let k = 0;
    for (const { x, z, c, phase, size, floor } of specs) {
      const fall = 1 - ((phase + t * size * (rain ? 1.84 : 0.158)) % 1);
      const a = phase * 187 + t * size,
        dist = hypot(x - frame.x, z - frame.z);
      const wake = frame.move * Math.max(0, 1 - dist) * (0.31 + 0.59 * frame.fast);
      const y = floor + (night ? 0.45 + 0.21 * sin(a) : fall * 3.2);
      const X = x + (rain ? fall * 0.52 : 0.21 * sin(a) + wake * cos(a)),
        Z = z + (rain ? 0 : 0.18 * cos(a) + wake * sin(a));
      const w = (rain ? 0.004 : night ? 0.017 : 0.018) * size,
        h = rain ? (site.effect === 'rain' ? 0.089 : 0.039) * size : w;
      const light = night ? 0.22 + 0.78 * sin(a * 1.8) ** 6 : sin(PI * fall) ** 0.5 * (rain ? 0.27 : 0.8);
      for (let v = -1; v <= 1; v++)
        for (let u = -1; u <= 1; u++) {
          const gain = (u || v ? 0 : 1) * light;
          const dx = rain ? u * w + v * h * 0.19 : u * w * cos(a);
          position.setXYZ(k, X + dx, y + h * v, Z + (rain ? u * w * 0.64 : u * w * sin(a)));
          color.setXYZ(k++, c.r * gain, c.g * gain, c.b * gain);
        }
    }
    position.needsUpdate = color.needsUpdate = true;
  };
}

// One short-lived imprint or displaced stone per actual foot landing.
function footfalls(scene, { bed }, site, random) {
  const stones = site.effect === 'scree',
    wet = site.effect === 'rain';
  const batch = layer(
    scene,
    matte(
      null,
      wet
        ? { transparent: true, depthWrite: false, blending: T.AdditiveBlending, forceSinglePass: true }
        : {},
    ),
  );
  const slots = Array.from({ length: 32 }, () => {
    batch.grid(8, 2, (_, __, put) => put(0, 0, 0, 0, 0, 0, 0, 0));
    return { at: -Infinity, scatter: random() };
  });
  const mesh = batch.finish();
  mesh.name = 'Footfalls';
  mesh.frustumCulled = false;
  const { position, color } = mesh.geometry.attributes,
    point = new T.Vector3();
  const lifted = [false, false, false, false];
  let last = -1,
    next = 0,
    previousScale;
  return (frame, scale, actor) => {
    if (previousScale && Math.abs(scale / previousScale - 1) > 0.1) {
      lifted.fill(false);
      for (const s of slots) s.at = -Infinity;
      mesh.visible = false;
    }
    previousScale = scale;
    if (!actor || last === frame.time) return;
    last = frame.time;
    actor.feet.forEach((foot, i) => {
      const lift = foot.lift + frame.jumpHeight / scale;
      if (lift > 0.024) lifted[i] = true;
      if (!lifted[i] || lift > 0.009) return;
      lifted[i] = false;
      actor.solePosition(i, point);
      Object.assign(slots[next], {
        at: last,
        x: point.x,
        z: point.z,
        angle: frame.angle,
        sign: i % 2 ? 1 : -1,
        scale,
      });
      next = (next + 1) % slots.length;
    });
    let visible = false,
      k = 0;
    for (const s of slots) {
      const age = last - s.at,
        life = stones ? 1.3 : wet ? 0.81 : 5;
      if (age >= life) {
        position.array.fill(0, 3 * k, 3 * (k + 27));
        k += 27;
        continue;
      }
      visible = true;
      const a = s.angle,
        c = cos(a),
        d = sin(a),
        fade = 1 - T.MathUtils.smoothstep(age, life * 0.68, life);
      const w = s.scale * (wet ? 0.046 + 0.11 * age : fade * (stones ? 0.014 + 0.019 * s.scatter : 0.039));
      const travel = stones ? s.scale * (1 - (1 - age / life) ** 3) : 0;
      const hop = stones ? 0.088 * s.scale * Math.abs(sin(age * 14)) * Math.exp(-4 * age) : 0;
      for (let row = 0; row < 3; row++)
        for (let j = 0; j <= 8; j++) {
          const t = (tau * j) / 8;
          const r = wet
            ? w + 0.01 * (row - 1)
            : w * (1 - row * 0.5) * (stones ? 1 : 1 + 0.31 * cos(t * 6) * Math.max(0, cos(t)));
          const u = r * cos(t) * (stones ? 1 : 1.42) - travel * (0.32 + 0.21 * s.scatter);
          const v = r * sin(t) * 0.77 + s.sign * travel * 0.36;
          const x = s.x + u * c - v * d,
            z = s.z + u * d + v * c;
          const y = bed(x, z) + 0.003 + hop + (stones ? row * w * 0.49 : 0);
          position.setXYZ(k, x, y, z);
          const tone = stones
            ? 0.11 + 0.08 * row
            : wet
              ? row === 1
                ? 0.087 * fade
                : 0
              : site.effect === 'mud'
                ? 0.034
                : 0.23;
          color.setXYZ(k++, tone, wet ? tone * 1.37 : tone * 0.62, wet ? tone * 1.8 : tone * 0.39);
        }
    }
    mesh.visible = visible;
    position.needsUpdate = color.needsUpdate = true;
  };
}
