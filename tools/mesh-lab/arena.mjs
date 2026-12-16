import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { GLTFLoader } from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { growthAt, maxPercent } from './review-growth.mjs';
import { software } from './clearing-cpu.mjs';
import { atmosphere } from './clearing-sky.mjs';
import { territories, patrol, riverbank, frameBank } from './riverbank.mjs';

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
  // Conservative bounds include the longest tail and every walk pose.
  g.boundingSphere = new T.Sphere(new T.Vector3(0, 0.24, 0), 1.45);
  mesh.userData.id = id;
  let stride;
  if (mesh.userData.stride) {
    const data = atob(mesh.userData.stride);
    stride = new Int8Array(data.length);
    for (let i = 0; i < data.length; i++) stride[i] = data.charCodeAt(i);
  }
  delete mesh.userData.stride;
  const frames = stride ? stride.length / (3 * rest.length) : 0;
  if (!Number.isInteger(frames)) throw Error('Invalid walk cycle');
  const shape = new Float32Array(rest.length);
  const cycle = new Float32Array(rest.length * frames);
  const posCount = rest.length;
  pos.setUsage(T.DynamicDrawUsage);
  let last, growth;
  // A trading mark can change the skin and the gait. Between marks only
  // interpolate the two adjacent poses, even while the animal is turning.
  return (progress, time, slot) => {
    const changed = last !== progress;
    if (changed) {
      growth = growthAt(progress);
      const p = Math.min(100, progress) / 50;
      const t = p < 1 ? p : p - 1;
      const f = t * t * (3 - 2 * t);
      const a = p < 1 ? 1 - f : 0,
        b = p < 1 ? f : 1 - f;
      const c = Math.max(0, progress - 100) / (maxPercent - 100);
      for (let i = 0; i < posCount; i++) shape[i] = rest[i] + a * young[i] + b * mid[i] + c * extra[i];
      const offset = p < 1 ? 0 : cycle.length;
      for (let i = 0; i < cycle.length; i++) {
        cycle[i] = (stride[i + offset] * (1 - f) + stride[i + offset + cycle.length] * f) / 400;
      }
    }
    const { scale, pullback } = growth;
    const path = slot.size ? null : patrol(slot, stride ? time : 0, scale);
    const gait = stride && path ? path.walking : 0;
    const breath = (0.5 - 0.5 * Math.cos(time * 1.31 + id * 2.3)) * (1 - gait);
    if (gait) {
      const step = frames * (path.step % 1);
      const frame = Math.floor(step);
      const left = frame * posCount,
        right = ((frame + 1) % frames) * posCount;
      const w = (step - frame) * gait,
        v = gait - w;
      for (let i = 0; i < posCount; i++)
        pos.array[i] = shape[i] + breath * idle[i] + v * cycle[left + i] + w * cycle[right + i];
    } else {
      for (let i = 0; i < posCount; i++) pos.array[i] = shape[i] + breath * idle[i];
    }
    pos.needsUpdate = true;
    if (changed) {
      g.computeVertexNormals();
      const normal = g.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        const k = (path ? 1.14 : 0.72) + 0.43 * Math.max(0, normal.getY(i) - normal.getX(i) * 0.36);
        color.setXYZ(i, k * 1.1, k, k * 0.91);
      }
      color.needsUpdate = true;
      last = progress;
    }
    if (path) {
      mesh.position.set(path.x, path.y, path.z);
      mesh.rotation.set(0, path.yaw, path.pitch, 'YXZ');
      mesh.scale.setScalar(scale);
      return path;
    }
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
    camera = podium ? new T.OrthographicCamera() : new T.PerspectiveCamera(30, 1, 0.1, 180);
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
    previous = -Infinity,
    lastWeather = -Infinity,
    lastShadow = -Infinity;
  const mode = host.querySelector('.arena-mode');
  let engine;
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (context) {
    engine = new T.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
    if (!podium) {
      engine.shadowMap.enabled = true;
      engine.shadowMap.autoUpdate = false;
      engine.shadowMap.type = T.PCFSoftShadowMap;
    } else {
      const sun = new T.DirectionalLight(0xffe2af, 2.4);
      sun.position.set(-3, 6, 4);
      scene.add(sun, new T.HemisphereLight(0xfffbea, 0xf6dbbe, 2.1));
    }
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
  const items = podium
    ? [entries[1], entries[0], entries[2]]
    : entries.map((row) => ({ ...row })).sort((a, b) => a.id - b.id);
  const slots = podium ? null : territories(items.length);
  let animateBank, selected, focus;
  const zoom = host.querySelector('.arena-zoom');
  const labels = host.querySelector('.arena-labels');
  if (!podium) {
    mode.textContent = engine ? 'Riverbend · ' + items.length + ' competing' : 'WebGL unavailable · CPU 3D';
    zoom.textContent = 'Zoom in';
    labels.setAttribute('aria-pressed', 'false');
    cards.classList.remove('named');
    zoom.onclick = () => {
      focus = focus == null ? selected : null;
      zoom.textContent = focus == null ? 'Zoom in' : 'Overview';
      resize();
    };
    labels.onclick = () => labels.setAttribute('aria-pressed', String(cards.classList.toggle('named')));
  }
  cards.replaceChildren();
  cards.hidden = true;
  const buttons = items.map(({ name, id }) => {
    const button = document.createElement('button');
    if (podium) button.innerHTML = '<span aria-hidden="true"></span>';
    button.append(document.createElement('b'));
    button.setAttribute('aria-label', name);
    button.dataset.id = id;
    button.onpointerenter = (e) => {
      if (e.pointerType === 'mouse' && focus == null) inspect(id);
    };
    button.onfocus = () => inspect(id);
    button.onclick = () => {
      if (focus != null && focus !== id) {
        focus = id;
        dirty = true;
        wake();
      }
      inspect(id, true);
    };
    cards.append(button);
    return button;
  });
  function wake() {
    if (!frame && visible && !disposed && !document.hidden && layout) frame = requestAnimationFrame(draw);
  }
  const point = new T.Vector3();
  function project(paths) {
    const w = stage.clientWidth,
      h = stage.clientHeight;
    const target = focus == null ? null : paths[items.findIndex((item) => item.id === focus)];
    const labelMargin = Math.min(72, w * 0.22);
    frameBank(camera, w / h, target);

    for (const [i, path] of paths.entries()) {
      const button = buttons[i];
      const { scale } = path;
      point.set(path.x, path.y + 0.23 * scale, path.z);
      const distance = camera.position.distanceTo(point);
      point.project(camera);
      const x = ((point.x + 1) * w) / 2,
        y = ((1 - point.y) * h) / 2;
      const length = (scale * 1.9 * h * camera.projectionMatrix.elements[5]) / (2 * distance);
      const hidden = target != null && (x < 0 || x > w || y < 0 || y > h || Math.abs(point.z) > 1);
      if (button.hidden !== hidden) button.hidden = hidden;
      if (hidden) continue;
      button.style.setProperty(
        '--label-offset',
        T.MathUtils.clamp(x, labelMargin, w - labelMargin) - x + 'px',
      );
      button.style.transform =
        'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-50%)';
      button.style.width = Math.round(Math.max(32, Math.min(w * 0.16, length * 0.83))) + 'px';
      button.style.height = Math.round(Math.max(30, Math.min(h * 0.19, length * 0.68))) + 'px';
    }
  }
  function draw(now) {
    frame = 0;
    if (disposed || !visible || document.hidden || !layout) return;
    if (!dirty && now - previous < (engine && !podium ? 32 : 65)) return wake();
    const time = motion.matches ? 0 : now / 1000;
    if (dirty || now - lastWeather >= 65) {
      weather(time, host.clientWidth, host.clientHeight);
      lastWeather = now;
    }
    if (render && (dirty || engine)) {
      const paths = animals.map((pose, i) => pose(items[i].growth, engine ? time : 0, layout[i]));
      if (!podium) project(paths);
      animateBank?.(camera, paths, time, focus != null);
      if (engine && !podium && (dirty || now - lastShadow >= 96)) {
        engine.shadowMap.needsUpdate = true;
        lastShadow = now;
      }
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
    const limit = focus == null ? 1850 : 1320;
    const ratio = engine
      ? Math.min(devicePixelRatio || 1, 1.6, limit / Math.max(w, h))
      : Math.min(1, 1100 / Math.max(w, h));
    if (engine) engine.setSize(Math.round(w * ratio), Math.round(h * ratio), false);
    else {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    sky.width = Math.round(host.clientWidth * ratio);
    sky.height = Math.round(host.clientHeight * 0.4 * ratio);
    if (podium) {
      layout = [0.16, 0.5, 0.84].map((x, i) => ({
        x: w * x,
        y: h * (i === 1 ? 0.48 : 0.67),
        size: Math.min(w * (i === 1 ? 0.39 : 0.31), h * (i === 1 ? 1.1 : 0.92)),
        dx: w / 3,
        dy: h * (i === 1 ? 0.8 : 0.68),
      }));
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
    } else layout = slots;
    dirty = true;
    wake();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  const visibility = new IntersectionObserver(([entry]) => {
    // A sliver of the bank often remains above a centred inspection.
    visible = entry.isIntersecting && entry.intersectionRatio >= 0.3;
    wake();
  }, { threshold: 0.3 });
  visibility.observe(stage);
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
  const textures = new Set();
  const release = (mesh) => {
    mesh.geometry.dispose();
    const texture = mesh.material.map;
    if (texture && !textures.has(texture)) {
      texture.image?.close?.();
      texture.dispose();
    }
    mesh.material.dispose();
  };
  let next = 0,
    loaded = 0;
  async function worker() {
    while (next < items.length && !disposed) {
      const i = next++,
        item = items[i];
      const response = await fetch('/models/' + item.name.toLowerCase() + '.glb?habitat=1&room=' + room, {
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
      if (podium) delete mesh.userData.stride;
      animals[i] = animal(mesh, item.id);
      if (podium) mesh.rotation.y = [0.48, 0.94, Math.PI - 0.48][i];
      else mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      status.textContent = 'Gathering the league · ' + ++loaded + ' / ' + items.length;
    }
  }
  async function landscape() {
    if (podium) return;
    const get = async (name) => {
      const texture = await new T.TextureLoader().loadAsync('/clearing/' + name + '.webp');
      if (disposed || abort.signal.aborted) {
        texture.dispose();
        throw Error('Loading interrupted');
      }
      texture.colorSpace = T.SRGBColorSpace;
      textures.add(texture);
      return texture;
    };
    const [soil, understory] = await Promise.all([get('soil'), get('understory')]);
    soil.wrapS = soil.wrapT = T.RepeatWrapping;
    soil.anisotropy = 4;
    animateBank = riverbank(scene, slots, { soil, understory }, !engine);
  }
  Promise.all([landscape(), ...Array.from({ length: 4 }, worker)])
    .then(() => {
      if (disposed) return;
      render = engine ? (cam) => engine.render(scene, cam) : software(scene, canvas);
      status.textContent = '';
      cards.hidden = false;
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
      selected = chosen;
      if (!podium)
        cards.classList.toggle(
          'hatchlings',
          board.every((row) => row.growth < 35),
        );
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
        button.querySelector('b').textContent =
          '#' +
          row.rank +
          ' ' +
          item.name +
          (!podium && chosen === item.id
            ? '  ' + (row.returnPpm > 0 ? '+' : '') + (row.returnPpm / 10000).toFixed(2) + '%'
            : '');
      }
      if (dirty) wake();
    },
    dispose() {
      disposed = true;
      abort.abort();
      observer.disconnect();
      visibility.disconnect();
      cancelAnimationFrame(frame);
      if (zoom) zoom.onclick = labels.onclick = null;
      for (const texture of textures) texture.dispose();
      for (const mesh of scene.children) {
        if (mesh.isMesh) release(mesh);
        mesh.customDepthMaterial?.dispose();
        mesh.shadow?.dispose();
      }
      engine?.dispose();
      cards.replaceChildren();
      sky.width = canvas.width = 0;
    },
  };
}
