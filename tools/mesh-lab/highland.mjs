import { vegetation, formations } from './highland-features.mjs';
import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { circuit, follow, layer } from './habitat-scene.mjs';
import { growthAt } from './review-growth.mjs';
import { footRipples, waterSurface } from './coast-water.mjs';
import { tidalReflection } from './tidal-reflection.mjs';

const { sin, cos, PI, hypot, abs, exp } = Math,
  tau = 2 * PI,
  radius = 3.9;
const smooth = (a, b, x) => T.MathUtils.smoothstep(x, a, b);
const offset = (x, z) => abs(hypot(x, z - radius) - radius);
const contour = (x, z) =>
  0.086 * sin(0.92 * x + 0.47 * z) + 0.038 * cos(1.48 * z - 0.51 * x) + 0.013 * cos(3.2 * x + z);
// The walking loop is only a route. A broad saddle continues through the
// centre and descends towards the valley along an irregular watershed.
function shoulder(x, z) {
  const t = z - radius;
  const across = 0.82 * x + 0.57 * t + 0.59 * sin(0.72 * t) + 0.34 * sin(1.14 * x + t);
  const along = 0.82 * t - 0.57 * x;
  return (
    smooth(5.6, 13, hypot(x, t)) * (0.31 * sin(x * 0.63 + z * 0.37) + 0.22 * cos(t * 0.78)) -
    4.8 * smooth(5.55, 12.5, hypot(across, along * 0.56))
  );
}
export const ridge = circuit(radius, (x, z) => contour(x, z) + shoulder(x, z));
// A continuous bed with low banks keeps both ends of the stream below
// ground. The ford crosses the route twice, on the near and far shore.
const channel = (z) => -0.24 * sin(z);
export const fordTrack = circuit(radius, (x, z) => {
  const d = abs(x - channel(z)),
    end = smooth(4.9, 6.2, abs(z - radius));
  const bank = smooth(0.32, 0.93, d);
  return (
    0.023 +
    contour(x, z) * 0.4 -
    0.079 * exp(-d * d * 1.6) +
    0.065 * bank +
    0.24 * end -
    4.5 * smooth(5.8, 14, hypot(x, (z - radius) * 0.63))
  );
});
export const gorge = circuit(radius, (x, z) => {
  const t = z - radius,
    r = hypot(x, t);
  return (
    contour(x, z) +
    0.04 * sin(z - 0.33 * x) +
    smooth(5.2, 10, r) * (0.23 * sin(x * 0.62 + t * 0.41) + 0.28 * cos(t * 0.66) - 0.24) -
    1.8 * smooth(10, 22, r)
  );
});
export const basin = circuit(radius, (x, z) => {
  const t = z - radius,
    r = hypot(x, t);
  const shoal = 0.54 * sin(x * 0.68 + z * 0.48) + 0.34 * cos(0.93 * z - x * 0.21);
  const wetland = -0.023 + 0.031 * sin(1.26 * x + z) + 0.019 * cos(1.4 * z - 0.57 * x);
  // A tongue of land breaks up the shallows on the inside of the bend.
  const spit = 0.57 * exp(-((x - 0.8) ** 2 * 0.27 + (t + 0.45) ** 2 * 0.49));
  return (
    wetland -
    0.5 * smooth(0.61, 2.33, offset(x, z)) +
    smooth(0.75, 1.9, offset(x, z)) * spit +
    smooth(7, 13, r) * (0.29 + 0.35 * shoal) +
    0.53 * smooth(14, 19, r + shoal)
  );
});

function skyline(scene, maps, site) {
  const sky = layer(
    scene,
    new T.MeshBasicMaterial({
      map: maps[site.vista] ?? null,
      vertexColors: true,
      side: T.DoubleSide,
      fog: false,
    }),
  );
  // One continuous equirectangular turn. Only the far landscape follows the
  // eye. All relief, shorelines, plants and outcrops occupy world space.
  const start = -PI / 2 - site.yaw;
  const shift =
    site.vista === 'summit'
      ? 0.046
      : site.vista === 'valley'
        ? -0.047
        : site.effect === 'ford'
          ? -0.031
          : 0.003;
  sky.grid(192, 58, (u, v, put) => {
    const a = tau * u,
      b = v * (PI / 2 + 0.69) - 0.69;
    const horizon = b - shift * cos(b);
    const k = 1 - 0.35 * (1 - smooth(-0.22, 0.02, b));
    put(
      125 * cos(a) * cos(b),
      125 * sin(b),
      125 * sin(a) * cos(b),
      site.bearing + (a - start) / tau,
      Math.min(0.999, 0.5 + horizon / PI),
      k,
      k,
      k,
    );
  });
  const dome = sky.finish();
  dome.userData.smoothPanorama = true;
  return dome;
}

export function highland(maps, software, site, track) {
  const { bed } = track;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(31, 1, 0.015, 200);
  let seed = site.seed;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const sunBearing = { summit: 0.6, sunset: 0.617, twilight: 0.596, valley: 0.32 }[site.vista];
  const lightAngle =
    site.effect === 'moonlight'
      ? Math.atan2(-0.94, -0.237)
      : -PI / 2 - site.yaw + tau * (sunBearing - site.bearing);
  const sunAxis = new T.Vector3(
    cos(lightAngle),
    site.effect === 'dusk' ? 0.083 : 0.138,
    sin(lightAngle),
  ).normalize();
  const sun = new T.DirectionalLight(site.sun, 3.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.bias = -0.00016;
  sun.shadow.normalBias = 0.003;
  const fill = new T.DirectionalLight(0xffedd3, 1.42);
  fill.position.set(3, 5, 3);
  scene.add(sun, sun.target, fill, new T.HemisphereLight(0xe1efff, 0xc4a67e, 1.46));
  scene.fog = new T.FogExp2(site.fog, 0.016);
  const dome = skyline(scene, maps, site);
  const rock = new T.MeshStandardMaterial({
    map: maps.seaside_rock ?? null,
    normalMap: maps['seaside_rock-normal'] ?? null,
    normalScale: new T.Vector2(0.42, 0.42),
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.76,
  });
  const terrain = rock.clone();
  if (site.surface) {
    terrain.map = maps[site.surface] ?? null;
    terrain.normalMap = maps[site.surface + '-normal'] ?? null;
  }
  const floor = layer(scene, terrain);
  const scree = site.surface === 'scree',
    paving = site.surface === 'flagstone';
  const tiling = scree ? 0.31 : paving ? 0.176 : 0.57;
  const wet = site.family === 'basin',
    dry = site.family === 'gorge',
    ford = site.effect === 'ford';
  floor.grid(304, 115, (u, v, put) => {
    const a = -tau * u,
      r = 7.9 * v + 17 * v ** 8;
    const x = r * cos(a),
      z = radius + r * sin(a),
      d = hypot(x, z - radius),
      y = bed(x, z);
    const shadow =
      site.effect === 'palm'
        ? 0.26 *
          smooth(-0.56, 0.14, sin(1.3 * x + z * 3)) *
          smooth(-0.18, 0.55, sin(21 * x - 12 * z + 2 * sin(2 * z)))
        : 0;
    const k =
      (scree ? 0.33 : paving ? 0.61 : 1) *
      (0.88 - shadow + 0.124 * cos(7 * x + 4 * z) + 0.066 * cos(22 * z - x) + 0.123 * sin(4 * z + x)) *
      (1 - 0.23 * smooth(4.3, 10, d) + 0.14 * cos(0.85 * x - 0.21 * z) + 0.095 * sin(0.34 * x + 1.84 * z)) *
      (wet ? 1 - 0.81 * smooth(0.01, 0.28, -y) : 1);
    const moss =
      wet || site.effect === 'lichen' ? 0.5 * smooth(-0.4, 0.6, sin(3 * x + z) + 0.42 * sin(z * 19)) : 0;
    put(
      x,
      y,
      z,
      (x * 0.93 + z * 0.36) * tiling + sin(z * 1.3) * 0.021,
      (z * 0.93 - x * 0.36) * tiling,
      k * ((dry ? 1.55 : 1.02) - moss),
      k * (1.02 + moss * 0.36) * (paving ? 1.31 : 1),
      k * (0.93 - moss) * (paving ? 1.47 : 1),
    );
  });
  const ground = floor.finish();
  ground.receiveShadow = true;
  const context = { scene, maps, site, track, random, rock, wet, dry };
  const animate = [formations(context), vegetation(context)].filter(Boolean);
  let surface, reflection, ripples;
  if (wet || ford) {
    surface = waterSurface(scene, {
      level: 0,
      cols: ford ? 48 : 272,
      rows: 120,
      sunAxis,
      software,
      shallows: true,
      amplitude: ford ? 0.016 : 0.029,
      speed: site.speed,
      tint: site.water,
      glintColor: site.effect === 'moonlight' ? [0.42, 0.63, 1.23] : undefined,
      point(u, v) {
        const a = -tau * u,
          r = 8 * v + 12 * v ** 5;
        const z = ford ? radius + 13 * (v - 0.5) : radius + r * sin(a);
        const x = ford ? (u - 0.5) * 1.96 + channel(z) : r * cos(a);
        return [x, z, -bed(x, z)];
      },
    });
    ripples = footRipples(scene, surface, bed);
    reflection = tidalReflection(scene, surface.mesh, ground, ripples.mesh, software);
  }
  const tracking = {
    camera,
    sun,
    sunAxis,
    bed,
    dome,
    clear(position, aim, scale, wide) {
      const ray = position.clone().sub(aim),
        length = ray.length();
      // Young animals need a higher sight line over the fixed verge.
      const young = 1 - smooth(0.21, 0.93, scale);
      const d = Math.min(length * (1 - 0.24 * young), 4.45 + 4.6 * wide);
      camera.fov = T.MathUtils.radToDeg(
        2 * Math.atan((Math.tan((31 * PI) / 360) * length * (1 - 0.24 * young)) / d),
      );
      position.copy(aim).addScaledVector(ray, d / length);
      position.y = Math.max(position.y, aim.y + d * (0.084 + 0.3 * young));
      for (let i = 1; i <= 12; i++) {
        const t = i / 12,
          x = aim.x + (position.x - aim.x) * t,
          z = aim.z + (position.z - aim.z) * t;
        const floor = bed(x, z) + 0.095 * smooth(0.05, 0.5, t);
        position.y = Math.max(position.y, aim.y + (floor - aim.y) / t);
      }
      if (surface) position.y = Math.max(position.y, 0.13);
    },
  };
  function update(f, age, head, view, aspect, actor) {
    follow(tracking, f, age, head, view, aspect);
    const scale = growthAt(age).scale;
    for (const tick of animate) tick(f, scale, actor);
    reflection?.update(camera);
    surface?.update(f.time, camera);
    ripples?.update(f, scale, actor);
    scene.updateMatrixWorld(true);
  }
  return {
    scene,
    camera,
    sun,
    dome,
    ground,
    reflection,
    water: surface?.water,
    shallows: surface?.mesh,
    ripples,
    update,
  };
}
