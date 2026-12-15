import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { headland, sources } from './headland.mjs';
import { behaviour, commands, performer } from './coast-motion.mjs';
import { growthAt } from './review-growth.mjs';
import { coastPixels } from './coast-cpu.mjs';

export function actionBar(host, paused, refresh) {
  const controller = behaviour();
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
export function coastEngine(canvas, software, location) {
  const renderer = software ? null : new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  const context = software ? canvas.getContext('2d') : null;
  if (!renderer && !context) throw Error('Canvas 2D unavailable.');
  if (renderer) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
      throw Error(
        gl.getProgramInfoLog(program) ||
          gl.getShaderInfoLog(vertex) ||
          gl.getShaderInfoLog(fragment) ||
          'Coastal shader unavailable.',
      );
    };
  }
  let world,
    actor,
    paint,
    image,
    disposed = false;
  const maps = {};
  const loader = new T.TextureLoader();
  return {
    async prepare(rigs, current) {
      await Promise.all(
        sources
          .filter((name) => !software || !name.endsWith('-normal'))
          .map(async (name) => {
            const map = await loader.loadAsync(location + name + '.webp').catch(() => {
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
      actor = performer(rigs, rigs.shared, skin);
      world = headland(maps, software);
      world.scene.add(rigs.shared.scene);
      if (software) {
        const textures = Object.fromEntries(Object.entries(maps).map(([k, v]) => [k, levels(v)]));
        paint = coastPixels(world, rigs.shared, actor, skin, textures);
      }
    },
    draw(state) {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || !h) return;
      const ratio = Math.min(devicePixelRatio || 1, 1.7, (software ? 820 : 1600) / Math.max(w, h));
      const width = Math.max(1, Math.round(w * ratio)),
        height = Math.max(1, Math.round(h * ratio));
      if (software && (!image || image.width !== width || image.height !== height)) {
        canvas.width = width;
        canvas.height = height;
        image = context.createImageData(width, height);
      }
      if (renderer && (canvas.width !== width || canvas.height !== height))
        renderer.setSize(width, height, false);
      const pose = state.motion.tick(state.dt ?? 0, growthAt(state.percent).scale);
      const head = actor.pose(state.percent, pose);
      world.update(pose, state.percent, head, state, w / h);
      if (renderer) renderer.render(world.scene, world.camera);
      else {
        paint(image, pose, state.percent);
        context.putImageData(image, 0, 0);
      }
    },
    lost: () => renderer?.getContext().isContextLost(),
    dispose() {
      disposed = true;
      world?.sun.shadow.dispose();
      world?.water.dispose();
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
