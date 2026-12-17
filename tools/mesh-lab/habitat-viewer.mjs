import { firstBreath, duration } from './first-breath.mjs';
import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { headland, sources as shoreMaps, coast } from './headland.mjs';
import { rootForest, sources as forestMaps, forest } from './root-forest.mjs';
import { behaviour, commands, performer } from './habitat-motion.mjs';
import { inlet, tidalInlet } from './tidal-inlet.mjs';
import { highland, ridge, gorge, basin, fordTrack } from './highland.mjs';
import { growthAt } from './review-growth.mjs';
import { habitatPixels } from './habitat-cpu.mjs';

import { sites } from './habitat-roster.mjs';
import { siteTrack, dressSite } from './habitat-sites.mjs';

const upland = {
  folder: 'coast',
  build: highland,
  sources: ['seaside_rock', 'seaside_rock-normal'],
  sharedMaps: { moss: 'forest' },
};
const families = {
  ridge: { ...upland, title: 'Sky Ridge', track: ridge },
  gorge: { ...upland, title: 'Cinder Gorge', track: gorge },
  basin: { ...upland, title: 'Reed Basin', track: basin },
  headland: { title: 'Black Headland', folder: 'coast', sources: shoreMaps, track: coast, build: headland },
  forest: {
    title: 'Root Forest',
    folder: 'forest',
    sources: forestMaps,
    sharedMaps: { understory: 'clearing' },
    track: forest,
    build: rootForest,
  },
  inlet: {
    title: 'Tidal Inlet',
    folder: 'coast',
    sources: ['lookout', 'seaside_rock', 'seaside_rock-normal', 'bark', 'canopy'],
    sharedMaps: { bark: 'forest', canopy: 'forest' },
    track: inlet,
    build: tidalInlet,
  },
};
export const habitats = new Map(
  Object.entries(sites).map(([name, site]) => {
    const family = families[site.family];
    const track = { ...siteTrack(site.effect === 'ford' ? fordTrack : family.track, site), name };
    const sources = [...family.sources];
    if (site.vista) sources.push(site.vista);
    if (site.surface) sources.push(site.surface, site.surface + '-normal');
    if (['lichen', 'falls'].includes(site.effect)) sources.push('moss');
    if (site.family === 'gorge') sources.push('strata');
    return [
      name,
      {
        ...family,
        sources,
        track,
        subtitle: site.subtitle,
        view: { yaw: site.yaw, pitch: site.pitch ?? 0.115, zoom: 1.02 },
        build(maps, software = false) {
          const world = family.build(maps, software, site, track);
          if (site.seed) dressSite(world, site, track, maps);
          return world;
        },
      },
    ];
  }),
);

export function actionBar(host, paused, refresh, track) {
  const controller = behaviour(track);
  if (paused) controller.choose('Pause');
  const buttons = commands.map((action) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action;
    button.onclick = () => {
      const current = controller.active;
      if (current === 'Pause') controller.resume();
      if (action !== 'Pause' || current !== 'Pause') controller.choose(action);
      sync();
      refresh(controller.active === 'Pause');
    };
    host.append(button);
    return button;
  });
  function sync() {
    for (const [i, button] of buttons.entries()) {
      if (!['Scent', 'Jump'].includes(commands[i]))
        button.setAttribute('aria-pressed', String(controller.active === commands[i]));
      if (commands[i] === 'Pause') button.textContent = controller.active === 'Pause' ? 'Resume' : 'Pause';
    }
  }
  sync();
  return controller;
}

function pixels(image, width, height) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('Cannot read habitat textures.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}
function levels(map) {
  const ratio = map.image.height / map.image.width;
  const result = [];
  for (let w = Math.min(map.image.width, 2048); w >= 32; w /= 2) result.push(pixels(map.image, w, w * ratio));
  return result;
}
export function habitatEngine(canvas, software, location, habitat) {
  const renderer = software ? null : new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  const context = software ? canvas.getContext('2d') : null;
  if (!renderer && !context) throw Error('Canvas 2D unavailable.');
  if (renderer) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
      throw Error(
        gl.getProgramInfoLog(program) ||
          gl.getShaderInfoLog(vertex) ||
          gl.getShaderInfoLog(fragment) ||
          'Habitat shader unavailable.',
      );
    };
  }
  let world,
    lastShadow = -Infinity,
    actor,
    paint,
    image,
    disposed = false;
  let intro, subject, elapsed = 0, attempt = 0;
  function stopIntro() {
    attempt++;
    if (subject) subject.visible = true;
    intro?.dispose();
    intro = null;
  }
  const maps = {};
  const loader = new T.TextureLoader();
  return {
    async prepare(rigs, current) {
      await Promise.all(
        habitat.sources
          .filter((name) => !software || !name.endsWith('-normal'))
          .map(async (name) => {
            const map = await loader
              .loadAsync(location + (habitat.sharedMaps?.[name] ?? habitat.folder) + '/' + name + '.webp')
              .catch(() => {
                throw Error('Could not load ' + name);
              });
            if (disposed || !current()) return map.dispose();
            map.wrapS = map.wrapT = T.RepeatWrapping;
            if (!name.endsWith('-normal')) map.colorSpace = T.SRGBColorSpace;
            map.name = name;
            map.anisotropy = 4;
            maps[name] = map;
          }),
      );
      if (disposed || !current()) return;
      const skin = pixels(rigs.shared.mesh.material.map.image, 2048, 2048);
      // The two-sided skin moves between shadow updates. Cast from the far
      // side so the previous pose's sunlit surface can't shade the next one.
      rigs.shared.mesh.material.shadowSide = T.BackSide;
      actor = performer(rigs, rigs.shared, skin, habitat.track);
      world = habitat.build(maps, software);
      subject = rigs.shared.scene;
      world.scene.add(subject);
      if (software) {
        const textures = Object.fromEntries(Object.entries(maps).map(([k, v]) => [k, levels(v)]));
        paint = habitatPixels(world, rigs.shared, actor, skin, textures);
      }
    },
    async startIntro(birth) {
      if (software || disposed) return false;
      stopIntro();
      const ticket = attempt;
      const map = await loader.loadAsync(birth.image);
      if (disposed || ticket !== attempt) { map.dispose(); return false; }
      map.colorSpace = T.SRGBColorSpace;
      elapsed = 0;
      intro = firstBreath(world.scene,habitat.track,map,birth);
      return true;
    },
    stopIntro,
    draw(state) {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || !h) return;
      const limit = software ? 820 : state.zoom > 1.1 ? 1200 : 1440;
      const ratio = Math.min(devicePixelRatio || 1, 1.7, limit / Math.max(w, h));
      const width = Math.max(1, Math.round(w * ratio)),
        height = Math.max(1, Math.round(h * ratio));
      if (software && (!image || image.width !== width || image.height !== height)) {
        canvas.width = width;
        canvas.height = height;
        image = context.createImageData(width, height);
      }
      if (renderer && (canvas.width !== width || canvas.height !== height))
        renderer.setSize(width, height, false);
      const dt = state.dt ?? 0;
      if (intro && (elapsed += dt) >= duration) {
        if (!state.percent && state.mode !== 'Still') state.motion = intro.motion;
        stopIntro();
        state.finishIntro();
      }
      const age = intro ? 0 : state.percent;
      const scale = growthAt(age).scale;
      const pose = intro ? intro.pose(elapsed,dt,scale) : state.motion.tick(dt,scale);
      const head = actor.pose(age, pose);
      world.update(pose, age, head, state, w / h, actor);
      intro?.draw(elapsed,world.camera,subject);
      if (renderer) {
        world.reflection?.draw(renderer);
        // Only the main camera refreshes the depth map. Reuse it for the
        // reflection and between shadow samples while the rig moves.
        if (state.time - lastShadow >= 0.048 || !state.dt || state.mode === 'Still') {
          renderer.shadowMap.needsUpdate = true;
          lastShadow = state.time;
        }
        renderer.render(world.scene, world.camera);
      } else {
        paint(image, pose, state.percent);
        context.putImageData(image, 0, 0);
      }
    },
    lost: () => renderer?.getContext().isContextLost(),
    dispose() {
      disposed = true;
      stopIntro();
      world?.sun.shadow.dispose();
      world?.water?.dispose();
      world?.reflection?.dispose();
      for (const map of Object.values(maps)) map.dispose();
      world?.scene.traverse((obj) => {
        if (!obj.geometry) return;
        obj.geometry.dispose();
        obj.material.dispose();
      });
      for (const part of actor?.face.surfaces ?? []) part.removeFromParent();
      renderer?.dispose();
      renderer?.forceContextLoss();
    },
  };
}
