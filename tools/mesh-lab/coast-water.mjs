// Tileable swell detail. Build once on load, with a second, much finer
// pattern in the crest. This same map also works in the software rasterizer.
import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { layer } from './habitat-scene.mjs';

export function surfaceNoise() {
  const n = 512;
  const data = new Uint8Array(n * n * 4);
  let seed = 761;
  const values = Float32Array.from(
    { length: n * n },
    () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296,
  );
  const mix = T.MathUtils.lerp;
  function noise(x, y, w, h) {
    x *= w;
    y *= h;
    const i = Math.floor(x),
      j = Math.floor(y),
      u = x - i,
      v = y - j;
    const a = i & (w - 1),
      b = (i + 1) & (w - 1),
      k = (j & (h - 1)) * n,
      l = ((j + 1) & (h - 1)) * n;
    return mix(mix(values[a + k], values[b + k], u), mix(values[a + l], values[b + l], u), v);
  }
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k += 4) {
      const x = i / n,
        y = j / n;
      const u = x + noise(x, y, 4, 4) * 0.24 + noise(x, y, 32, 32) * 0.026;
      const v = y + noise(x, y, 8, 8) * 0.088 + noise(x, y, 32, 32) * 0.022 + noise(x, y, 128, 128) * 0.006;
      const a = noise(u, v, 8, 16);
      const b = noise(u, v, 32, 128);
      const c = noise(u, v, 64, 256);
      const glint = Math.max(0, b * 0.66 + c * 0.34 - 0.67) * 1.75;
      const q = Math.min(1, 0.24 + 0.36 * a + 0.15 * b + 0.09 * c + 0.13 * values[i + n * j] + glint);
      data[k] = data[k + 1] = data[k + 2] = Math.round(255 * q);
      data[k + 3] = 255;
    }
  const texture = new T.DataTexture(data, n, n);
  texture.name = 'swell';
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.colorSpace = T.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// A single displaced surface serves both the open sea and wading water.
// Habitat builders supply the grid, shore distance and palette in linear RGB.
const { sin, cos, hypot, PI } = Math;
const smooth = (lo, hi, x) => T.MathUtils.smoothstep(x, lo, hi);
export function waterSurface(
  scene,
  {
    level,
    cols,
    rows,
    point,
    sunAxis,
    software,
    amplitude = 1,
    speed = 1,
    tint = [0.068, 0.171, 0.245],
    foam = 1,
    glintColor = [2.1, 1.33, 0.55],
    shallows = false,
  },
) {
  const water = surfaceNoise();
  const waves = layer(
    scene,
    new T.MeshBasicMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      map: water,
      transparent: shallows,
    }),
  );
  const shore = [];
  waves.grid(cols, rows, (u, v, put) => {
    const [x, z, gap] = point(u, v);
    shore.push(Math.max(0, gap));
    put(x, level, z, x * 0.16, z * 0.19, 1, 1, 1);
  });
  const mesh = waves.finish();
  const g = mesh.geometry;
  const { position, uv } = g.attributes;
  if (shallows) {
    g.setAttribute('color', new T.BufferAttribute(new Float32Array(position.count * 4), 4));
    g.setAttribute('reflectionWave', new T.BufferAttribute(new Float32Array(position.count * 3), 3));
    mesh.renderOrder = 1;
    mesh.material.forceSinglePass = true;
  }
  const { color, reflectionWave } = g.attributes;
  // Use the same three wave components for mesh heights and surface contacts.
  function waveHeight(x, z, t, a, b) {
    return 0.113 * a + 0.046 * b + 0.025 * sin(11 * z + 4 * x + 2 * t);
  }
  function height(x, z, time) {
    const t = time * speed;
    const a = sin(0.65 * x + 2.1 * z - 2.12 * t + sin(2 * x + z));
    const b = sin(5 * x + 6.6 * z - 3.8 * t + 0.9 * a);
    return level + amplitude * waveHeight(x, z, t, a, b);
  }
  function update(time, camera) {
    const t = time * speed;
    const eye = camera.position;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        z = position.getZ(i);
      const a = sin(0.65 * x + 2.1 * z - 2.12 * t + sin(2 * x + z));
      const b = sin(5 * x + 6.6 * z - 3.8 * t + 0.9 * a);
      const wave = waveHeight(x, z, t, a, b);
      const y = level + amplitude * wave;
      position.setY(i, y);
      uv.setXY(i, x * 0.16 + 0.015 * a + 0.018 * t, z * 0.19 + 0.014 * b + 0.047 * t);
      const wash = 1 - smooth(0.09, 1.34, shore[i] + 0.52 * b + 0.34 * a);
      const white = foam * Math.min(1, 1.3 * wash + 0.55 * smooth(0.11, 0.187, wave));
      const facets = cos(23 * x - 19 * z + t + 1.46 * sin(3 * z + x) + b);
      const k = 1.16 + 0.31 * a + 0.21 * b + 0.21 * facets;
      const haze = software ? smooth(8, 92, hypot(x, z)) * 0.94 : 0;
      // Break the reflected sun into streaks with the moving wave slopes.
      const vx = eye.x - x,
        vz = eye.z - z,
        vy = eye.y - y;
      const inv = 1 / Math.max(0.001, Math.sqrt(vx * vx + vy * vy + vz * vz));
      const hx = vx * inv + sunAxis.x + 0.075 * facets,
        hz = vz * inv + sunAxis.z + 0.11 * b;
      const shine = Math.max(0, 1 - (hx * hx + hz * hz) * 10);
      const glint = shine ** 4 * (0.14 + 1.76 * smooth(0.4, 1.34, b * 0.81 + facets * 0.68));
      if (shallows) {
        const grazing = 1 - Math.min(1, Math.abs(vy * inv));
        const fresnel = 0.205 + 0.51 * grazing ** 3;
        const deep = smooth(0.01, 0.43, shore[i]);
        const shimmer = 1 + 0.12 * a + 0.08 * b + 0.055 * facets;
        const distortion = 0.52 + 0.79 * grazing;
        reflectionWave.setXYZ(
          i,
          distortion * (0.004 * b + 0.0025 * facets),
          distortion * (0.013 * a + 0.011 * b + 0.012 * facets),
          fresnel,
        );
        const sun = glint * 1.06;
        color.setXYZW(
          i,
          tint[0] * shimmer + sun * glintColor[0],
          tint[1] * shimmer + sun * glintColor[1],
          tint[2] * shimmer + sun * glintColor[2],
          smooth(-0.001, 0.012, shore[i] + amplitude * wave) *
            Math.min(0.99, 0.14 + 0.79 * deep + 0.72 * fresnel + 0.22 * sun),
        );
      } else {
        color.setXYZ(
          i,
          tint[0] * k + 1.38 * white + haze + glint * 1.9,
          tint[1] * k + 1.45 * white + haze + glint * 1.32,
          tint[2] * k + 1.53 * white + haze + glint * 0.56,
        );
      }
    }
    if (reflectionWave) reflectionWave.needsUpdate = true;
    uv.needsUpdate = position.needsUpdate = color.needsUpdate = true;
  }
  return { water, mesh, update, height };
}

// Fixed capacity, world-space rings. A planted foot cannot repeatedly emit
// waves while stationary. Existing rings continue to spread after takeoff.
export function footRipples(scene, surface, bed) {
  const capacity = 12,
    segments = 40,
    rows = 6;
  const batch = layer(
    scene,
    new T.MeshBasicMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      forceSinglePass: true,
      fog: false,
    }),
  );
  const rings = Array.from({ length: capacity }, () => {
    batch.grid(segments, rows, (_, __, put) => put(0, 0, 0, 0, 0, 0, 0, 0));
    return { start: -Infinity };
  });
  const mesh = batch.finish();
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  const { position, color } = mesh.geometry.attributes;
  let next = 0,
    last = -1,
    lastScale = 0;
  const raised = [false, false, false, false];
  const spot = new T.Vector3();
  function update(frame, scale, actor) {
    const time = frame.time;
    // A large reviewer age jump should not leave adult-sized rings
    // surrounding a hatchling. Hourly growth remains continuous.
    if (lastScale && Math.abs(scale / lastScale - 1) > 0.1) {
      for (const ring of rings) ring.start = -Infinity;
      position.array.fill(0);
      raised.fill(false);
      mesh.visible = false;
    }
    lastScale = scale;
    if (last === time) return;
    last = time;
    if (actor)
      for (let i = 0; i < 4; i++) {
        const lift = actor.feet[i].lift + frame.jumpHeight / scale;
        if (lift > 0.024) raised[i] = true;
        if (!raised[i] || lift > 0.009) continue;
        raised[i] = false;
        actor.solePosition(i, spot);
        const { x, z } = spot;
        if (surface.height(x, z, time) <= bed(x, z) + 0.001) continue;
        Object.assign(rings[next], {
          x,
          z,
          start: time,
          scale,
          impact: 1 + 0.52 * frame.fast + 0.68 * frame.catchFront,
        });
        next = (next + 1) % capacity;
      }
    let visible = false;
    for (const [index, ring] of rings.entries()) {
      const { x, z, start, impact } = ring,
        age = time - start;
      const first = index * (segments + 1) * (rows + 1);
      if (age >= 1.26) {
        if (ring.start !== -Infinity) {
          position.array.fill(0, first * 3, (first + (segments + 1) * (rows + 1)) * 3);
          ring.start = -Infinity;
        }
        continue;
      }
      visible = true;
      const size = Math.min(1.4, ring.scale ** 0.76);
      const reach = size * (0.042 + 0.52 * age);
      const gain = 0.22 * impact * (1 - smooth(0.04, 1.26, age));
      let i = first;
      for (let j = 0; j <= rows; j++) {
        const strength = j === 1 ? 0.41 : j === 4 ? 1 : 0;
        for (let k = 0; k <= segments; k++) {
          const a = (2 * PI * k) / segments;
          const r = Math.max(
            0.001,
            reach + size * ((j - 4) * 0.021 + 0.009 * sin(5 * a + age * 5) + 0.007 * sin(3 * a + 2 * x)),
          );
          const X = x + r * cos(a),
            Z = z + r * sin(a);
          const Y = surface.height(X, Z, time);
          const value =
            strength *
            gain *
            Math.max(0, 0.41 + 0.28 * sin(a * 7 + z) + 0.32 * cos(a * 3 + age * 4)) *
            smooth(0, 0.015, Y - bed(X, Z));
          position.setXYZ(i, X, Y + 0.003 + 0.005 * value, Z);
          color.setXYZ(i, value * 0.73, value * 0.95, value);
          i++;
        }
      }
    }
    mesh.visible = visible;
    position.needsUpdate = color.needsUpdate = true;
  }
  return { mesh, update, rings };
}
