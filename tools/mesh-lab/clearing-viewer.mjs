import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { buildWorld, cameraFor, highlight, eggFrame, frameCamera } from './clearing-world.mjs';
import { morning } from './clearing-light.mjs';
import { atmosphere } from './clearing-sky.mjs';
import { software } from './clearing-cpu.mjs';

const clamp = T.MathUtils.clamp;
const $ = (id) => document.getElementById(id);
function particles(scene) {
  const pos = [];
  for (let i = 0; i < 180; i++)
    pos.push(7 * Math.sin(i * 7.03), 1.1 + Math.sin(i * 19.3) * 1.2, 4 * Math.sin(i * 2.1));
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  const motes = new T.Points(
    geo,
    new T.PointsMaterial({
      size: 0.026,
      color: 0xffe29d,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    }),
  );
  scene.add(motes);
  return motes;
}

export async function mount({ eggs, seed, choose, failed, cpu, ready }) {
  const canvas = $('nest-canvas'),
    stage = $('nest-stage'),
    sky = $('nest-sky');
  let weather;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const listeners = new AbortController();
  const on = (node, event, fn) => node.addEventListener(event, fn, { signal: listeners.signal });
  let renderer,
    world,
    raf,
    disposed = false,
    observer,
    viewObserver;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    listeners.abort();
    cancelAnimationFrame(raf);
    observer?.disconnect();
    viewObserver?.disconnect();
    world?.scene.traverse((obj) => {
      obj.geometry?.dispose();
      obj.material?.dispose();
      obj.customDepthMaterial?.dispose();
      obj.shadow?.dispose();
    });
    for (const texture of assets) texture.dispose();
    renderer?.dispose();
    if (weather) sky.width = 0;
  };
  const assets = [];
  try {
    if (!cpu) {
      let error = '';
      on(canvas, 'webglcontextcreationerror', (e) => (error = e.statusMessage));
      const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
      if (!context) throw Error('WebGL 2 is unavailable. ' + error);
      renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      renderer.debug.onShaderError = (gl, program, vs, fs) => {
        throw Error(
          gl.getProgramInfoLog(program) ||
            gl.getShaderInfoLog(vs) ||
            gl.getShaderInfoLog(fs) ||
            'Shader error',
        );
      };
      on(canvas, 'webglcontextlost', (event) => {
        event.preventDefault();
        dispose();
        failed('WebGL lost the graphics context.');
      });
    }
    const loader = new T.TextureLoader();
    async function get(url) {
      const map = await loader.loadAsync(url).catch(() => {
        throw Error('Missing texture ' + url);
      });
      if (disposed) {
        map.dispose();
        throw Error('Loading interrupted');
      }
      assets.push(map);
      map.colorSpace = T.SRGBColorSpace;
      return map;
    }
    const [soil, understory, ...shells] = await Promise.all([
      get('/clearing/soil.webp'),
      get('/clearing/understory.webp'),
      ...eggs.map((e) => get(e.image)),
    ]);
    soil.wrapS = soil.wrapT = T.RepeatWrapping;
    soil.anisotropy = 4;
    world = buildWorld(eggs, seed, { soil, understory, eggs: shells }, cpu);
    let camera, overview, current, flight;
    const backdrop = $('nest-backdrop');
    function reframe(snap = false) {
      if (!camera) return;
      const shell = world.shells.find(mesh => mesh.userData.egg.id === focus);
      const to = eggFrame(overview, shell, window.matchMedia('(max-width: 890px)').matches);
      flight = { from: current, to, start: performance.now(), snap: snap || !current };
    }
    function moveCamera(now) {
      const { from, to, start, snap } = flight;
      const t = snap || motion.matches || cpu ? 1 : clamp((now - start) / 650, 0, 1);
      const eased = t * t * (3 - 2 * t);
      const mix = key => t === 1 ? to[key] : T.MathUtils.lerp(from[key], to[key], eased);
      current = { zoom: mix('zoom'), x: mix('x'), y: mix('y') };
      const { zoom, x, y } = current;
      frameCamera(camera, overview.projectionMatrix, current);
      backdrop.style.transform = 'translate('+ x*100 +'%,'+ y*100 +'%) scale('+zoom+')';
      // Keep the ground's feathered edge registered to the enlarged treeline.
      canvas.style.setProperty('--blend-top', (y * 100 + zoom * 34 * skyHeight / stage.clientHeight)+'%');
      canvas.style.setProperty('--blend-end', (y * 100 + zoom * 40 * skyHeight / stage.clientHeight)+'%');
      if (t === 1) flight = null;
    }
    const softwareDraw = cpu ? software(world.scene, canvas) : null;
    const motes = cpu ? null : particles(world.scene);
    const light = cpu ? null : morning(world);
    weather = atmosphere(sky);
    let skyWidth,
      skyHeight,
      lastShadow = -Infinity;
    const ray = new T.Raycaster();
    let focus,
      active = true,
      dirty = true,
      previous = 0;
    let choices = new Set(eggs.map((e) => e.id));
    function wake() {
      if (!raf && !disposed && active && !document.hidden) raf = requestAnimationFrame(draw);
    }
    function draw(now) {
      raf = undefined;
      if (disposed || !active || document.hidden) return;
      const animate = !motion.matches;
      if (!dirty && !animate) return;
      if (!dirty && now - previous < (cpu ? 80 : 40)) {
        wake();
        return;
      }
      try {
        const time = animate ? now * 0.001 : 0;
        if (flight) moveCamera(now);
        weather(time, skyWidth, skyHeight);
        if (cpu) {
          if (dirty) softwareDraw(camera);
        } else {
          light.windTime.value = time;
          if (dirty || now - lastShadow >= 110) {
            renderer.shadowMap.needsUpdate = true;
            lastShadow = now;
          }
          motes.position.y = Math.sin(time * 0.4) * 0.3;
          motes.position.x = Math.cos(time * 0.5) * 0.48;
          renderer.render(world.scene, camera);
        }
        if (!previous) ready?.();
        previous = now;
        dirty = false;
        if (animate) wake();
      } catch (error) {
        dispose();
        failed(error.message);
      }
    }
    function resize() {
      const w = stage.clientWidth,
        h = stage.clientHeight;
      if (!w || !h) return;
      const scale = cpu
        ? Math.min(1, 900 / Math.max(w, h))
        : Math.min(window.devicePixelRatio || 1, 1.65, 1800 / Math.max(w, h));
      const width = Math.round(w * scale),
        height = Math.round(h * scale);
      skyWidth = w;
      const frame = cameraFor(world, width / height);
      camera = frame.camera;
      overview = camera.clone();
      reframe(true);
      skyHeight = h * frame.skyRatio;
      stage.style.setProperty('--sky-ratio', frame.skyRatio);
      sky.width = width;
      sky.height = Math.round(height * frame.skyRatio * 0.4);
      if (cpu) {
        canvas.width = width;
        canvas.height = height;
      } else renderer.setSize(width, height, false);
      light?.align(camera);
      highlight(world, camera, focus, choices);
      dirty = true;
      wake();
    }
    function pick(e) {
      if (!camera) return;
      const box = canvas.getBoundingClientRect();
      const x = e.clientX - box.left,
        y = e.clientY - box.top;
      ray.setFromCamera({ x: (2 * x) / box.width - 1, y: 1 - (2 * y) / box.height }, camera);
      const hit = ray.intersectObjects(world.shells, false)[0];
      if (hit) return hit.object.userData.egg;
      // Extend small touch targets to the closest visible center.
      if (e.pointerType === 'touch') {
        let nearest,
          dist = 22;
        for (const mesh of world.shells) {
          const v = mesh.position.clone().project(camera);
          const d = Math.hypot(x - ((v.x + 1) * box.width) / 2, y - ((1 - v.y) * box.height) / 2);
          if (v.z < 1 && v.z > 0 && d < dist) {
            dist = d;
            nearest = mesh.userData.egg;
          }
        }
        return nearest;
      }
    }
    const tip = $('nest-hint');
    let press;
    on(canvas, 'pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      press = { x: e.clientX, y: e.clientY };
      tip.hidden = true;
    });
    on(canvas, 'pointermove', (e) => {
      if (!e.isPrimary) return;
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) press = null;
      if (e.pointerType === 'touch') return;
      const p = pick(e);
      const over = p && choices.has(p.id);
      canvas.style.cursor = over ? 'pointer' : 'default';
      tip.hidden = !over;
      if (over) {
        tip.textContent = p.name;
        tip.style.left = clamp(e.offsetX, 65, canvas.clientWidth - 65) + 'px';
        tip.style.top = Math.max(46, e.offsetY) + 'px';
      }
    });
    on(canvas, 'pointerleave', () => {
      tip.hidden = true;
      press = null;
    });
    on(canvas, 'pointercancel', () => (press = null));
    on(canvas, 'pointerup', (e) => {
      if (!e.isPrimary || !press) return;
      const start = press;
      press = null;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return;
      const p = pick(e);
      if (p && choices.has(p.id) && focus !== p.id) choose(p.id);
    });
    on(canvas, 'keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(e.key)) return;
      e.preventDefault();
      $(e.key === 'Home' ? 'close-bid' : e.key === 'ArrowRight' ? 'nest-next' : 'nest-prev').click();
      canvas.focus({ preventScroll: true });
    });
    on(motion, 'change', () => {
      dirty = true;
      wake();
    });
    on(document, 'visibilitychange', wake);
    observer = new ResizeObserver(resize);
    observer.observe(stage);
    viewObserver = new IntersectionObserver((entries) => {
      active = entries[0].isIntersecting;
      if (active) wake();
    });
    viewObserver.observe(stage);
    resize();
    return {
      dispose,
      update(id, ids, reset = false) {
        choices = new Set(ids);
        if (camera) highlight(world, camera, id, choices);
        if (id !== focus || reset) tip.hidden = true;
        const changed = id !== focus;
        focus = id;
        if (changed) reframe();
        dirty = true;
        wake();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
