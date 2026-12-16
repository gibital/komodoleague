import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { GLTFLoader } from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { growthAt, maxPercent } from './review-growth.mjs';
import { software } from './clearing-cpu.mjs';
import { atmosphere } from './clearing-sky.mjs';

export function place(count, width, height) {
  const columns = Math.min(count, Math.max(1, Math.round(Math.sqrt(((count * width) / height) * 0.65))));
  const rows = Math.ceil(count / columns);
  const dx = width / columns,
    dy = height / rows;
  const size = Math.min(dx * 0.94, dy * 1.45, 360);
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / columns);
    const n = Math.min(columns, count - row * columns);
    return { x: width / 2 + ((i % columns) - (n - 1) / 2) * dx, y: (row + 0.58) * dy, size, dx, dy };
  });
}

// Interpolate the fitted landmarks on a single indexed surface. Updating
// the actual vertices also gives the CPU renderer the current shape.
export function animal(mesh, id) {
  const g = mesh.geometry;
  // GLB accessors can share a vertex buffer with texture coordinates.
  function unpack(a) {
    if (!a.isInterleavedBufferAttribute) return a;
    const packed = new T.BufferAttribute(new Float32Array(a.count * 3), 3);
    for (let i = 0; i < a.count; i++) packed.setXYZ(i, a.getX(i), a.getY(i), a.getZ(i));
    return packed;
  }
  g.setAttribute('position', unpack(g.attributes.position));
  const rest = g.attributes.position.array.slice();
  const [young, mid, extra, idle] = g.morphAttributes.position.map((a) => unpack(a).array);
  const pos = g.attributes.position;
  const color = new T.BufferAttribute(new Float32Array(pos.count * 3), 3);
  g.setAttribute('color', color);
  g.morphAttributes = {};
  mesh.morphTargetInfluences = undefined;
  mesh.material.vertexColors = true;
  mesh.frustumCulled = false;
  mesh.rotation.y =
    (id % 2 ? Math.PI : 0) + (id % 2 ? 1 : -1) * (0.26 + 0.34 * (0.5 + 0.5 * Math.sin(id * 23)));
  mesh.userData.id = id;
  let last;
  return (progress, time, slot) => {
    const p = Math.min(100, progress) / 50;
    const t = p < 1 ? p : p - 1,
      f = t * t * (3 - 2 * t);
    const a = p < 1 ? 1 - f : 0,
      b = p < 1 ? f : 1 - f;
    const c = Math.max(0, progress - 100) / (maxPercent - 100);
    const breath = 0.5 - 0.5 * Math.cos(time * 1.31 + id * 2.3);
    for (let i = 0; i < rest.length; i++)
      pos.array[i] = rest[i] + a * young[i] + b * mid[i] + c * extra[i] + breath * idle[i];
    pos.needsUpdate = true;
    if (last !== progress) {
      g.computeVertexNormals();
      const normal = g.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        const k = 0.72 + 0.43 * Math.max(0, normal.getY(i) - normal.getX(i) * 0.36);
        color.setXYZ(i, k * 1.1, k, k * 0.91);
      }
      color.needsUpdate = true;
      last = progress;
    }
    const { scale, pullback } = growthAt(progress);
    const size = (slot.size * (0.6 + (0.4 * scale) / pullback / 1.16)) / 1.9;
    mesh.scale.setScalar(size);
    mesh.position.set(slot.x, 0, slot.y / 0.64);
  };
}

export function mountArena(host, room, entries, inspect, podium = false) {
  const stage = host.querySelector('.arena-field');
  const canvas = stage.querySelector('canvas');
  const status = host.querySelector('[role=status]');
  const sky = host.querySelector('.arena-sky');
  const weather = atmosphere(sky);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera();
  const loader = new GLTFLoader();
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cards = host.querySelector('.arena-targets');
  const animals = [];
  const abort = new AbortController();
  let frame,
    disposed = false,
    visible = true,
    dirty = true,
    layout,
    render,
    previous = -Infinity;
  const mode = host.querySelector('.arena-mode');
  let engine;
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (context) {
    engine = new T.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
    const sun = new T.DirectionalLight(0xffe2af, 2.4);
    sun.position.set(-3, 6, 4);
    scene.add(sun, new T.HemisphereLight(0xfffbea, 0xf6dbbe, 2.1));
    canvas.addEventListener(
      'webglcontextlost',
      () => {
        visible = false;
        status.textContent = 'Graphics lost. Reopen the clearing or use the standings.';
      },
      { signal: abort.signal },
    );
  }
  mode.textContent = engine ? 'Live 3D' : 'WebGL unavailable · CPU 3D';
  const items = podium ? [entries[1],entries[0],entries[2]] : [...entries].sort((a, b) => a.id - b.id);
  cards.replaceChildren();
  const buttons = items.map(({ name, id }) => {
    const button = document.createElement('button');
    button.innerHTML = '<span aria-hidden="true"></span><b></b>';
    button.setAttribute('aria-label', name);
    button.dataset.id = id;
    button.onpointerenter = button.onfocus = () => inspect(id);
    button.onclick = () => inspect(id, true);
    cards.append(button);
    return button;
  });
  function wake() {
    if (!frame && visible && !disposed && !document.hidden && layout) frame = requestAnimationFrame(draw);
  }
  function draw(now) {
    frame = 0;
    if (disposed || !visible || document.hidden || !layout) return;
    if (!dirty && now - previous < 65) return wake();
    const time = motion.matches ? 0 : now / 1000;
    weather(time, host.clientWidth, host.clientHeight);
    if (render && (dirty || engine)) {
      animals.forEach((pose, i) => pose(items[i].growth, time, layout[i]));
      render(camera);
    }
    previous = now;
    dirty = false;
    if (!motion.matches) wake();
  }
  function resize() {
    const w = stage.clientWidth,
      h = stage.clientHeight;
    if (!w || !h) return;
    const ratio = engine
      ? Math.min(devicePixelRatio || 1, 1.6, 1850 / Math.max(w, h))
      : Math.min(1, 1100 / Math.max(w, h));
    if (engine) engine.setSize(Math.round(w * ratio), Math.round(h * ratio), false);
    else {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    sky.width = Math.round(host.clientWidth * ratio);
    sky.height = Math.round(host.clientHeight * 0.4 * ratio);
    layout = podium ? [0.16,0.5,0.84].map((x,i)=>({
      x:w*x, y:h*(i===1?.48:.67), size:Math.min(w*(i===1?.39:.31),h*(i===1?1.1:.92)),
      dx:w/3, dy:h*(i===1?.8:.68)
    })) : place(items.length, w, h);
    Object.assign(camera, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2, near: 0.1, far: 7000 });
    const center = new T.Vector3(w / 2, 0, h / 1.28);
    camera.position
      .set(0, 0.64, Math.sqrt(1 - 0.64 ** 2))
      .multiplyScalar(3000)
      .add(center);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    for (const [i, slot] of layout.entries()) {
      const style = buttons[i].style;
      style.left = slot.x - slot.dx / 2 + 'px';
      style.top = slot.y - slot.dy * 0.58 + 'px';
      style.width = slot.dx + 'px';
      style.height = slot.dy + 'px';
    }
    dirty = true;
    wake();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    wake();
  });
  visibility.observe(host);
  document.addEventListener('visibilitychange', wake, { signal: abort.signal });
  motion.addEventListener(
    'change',
    () => {
      dirty = true;
      wake();
    },
    { signal: abort.signal },
  );
  resize();
  const release = (mesh) => {
    mesh.geometry.dispose();
    mesh.material.map?.image?.close?.();
    mesh.material.map?.dispose();
    mesh.material.dispose();
  };
  let next = 0,
    loaded = 0;
  async function worker() {
    while (next < items.length && !disposed) {
      const i = next++,
        item = items[i];
      const response = await fetch('/models/' + item.name.toLowerCase() + '.glb?room=' + room, {
        signal: abort.signal,
      });
      if (!response.ok) throw Error('Missing 3D model for ' + item.name);
      const gltf = await loader.parseAsync(await response.arrayBuffer(), '');
      const mesh = gltf.scene.getObjectByProperty('isMesh', true);
      if (disposed || abort.signal.aborted) {
        release(mesh);
        return;
      }
      if (!engine) {
        const uv = mesh.geometry.attributes.uv;
        for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - uv.getY(k));
      }
      animals[i] = animal(mesh, item.id);
      if (podium) mesh.rotation.y = [0.48, 0.94, Math.PI-0.48][i];
      scene.add(mesh);
      status.textContent = 'Gathering the league · ' + ++loaded + ' / ' + items.length;
    }
  }
  Promise.all(Array.from({ length: 4 }, worker))
    .then(() => {
      if (disposed) return;
      render = engine ? (cam) => engine.render(scene, cam) : software(scene, canvas);
      status.textContent = '';
      dirty = true;
      wake();
    })
    .catch((error) => {
      if (!disposed) {
        abort.abort();
        status.textContent = error.message + ' · Reopen the clearing to retry.';
      }
    });
  return {
    update(board, chosen) {
      const byId = new Map(board.map((row) => [row.id, row]));
      for (const [i, item] of items.entries()) {
        const row = byId.get(item.id);
        if (item.growth !== row.growth) dirty = true;
        item.growth = row.growth;
        const button = buttons[i];
        button.setAttribute('aria-pressed', String(chosen === item.id));
        button.setAttribute(
          'aria-label',
          item.name + ' · rank ' + row.rank + ' · ' + (row.returnPpm / 10000).toFixed(2) + '%',
        );
        button.querySelector('b').textContent = '#' + row.rank + ' ' + item.name;
      }
      if (dirty) wake();
    },
    dispose() {
      disposed = true;
      abort.abort();
      observer.disconnect();
      visibility.disconnect();
      cancelAnimationFrame(frame);
      for (const mesh of scene.children) if (mesh.isMesh) release(mesh);
      engine?.dispose();
      cards.replaceChildren();
      sky.width = canvas.width = 0;
    },
  };
}
