import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { GLTFLoader } from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { growthAt, maxPercent } from './review-growth.mjs';
import { software } from './clearing-cpu.mjs';
import { riverCamera } from './river-camera.mjs';
import { riverWalks, riverbank, frameBank } from './riverbank.mjs';
import { ceremonyLights, embers, gildScales, podiumLayout } from './podium.mjs';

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
  function prepare(progress, slot) {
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
      slot.fit?.(growth.scale, shape, idle, cycle);
      last = progress;
      normalsDirty = true;
    }
  }
  let normalsDirty = true;
  function pose(progress, time, slot) {
    prepare(progress, slot);
    const { scale, pullback } = growth;
    const path = slot.size ? null : slot.pose(scale);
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
    if (normalsDirty) {
      g.computeVertexNormals();
      const normal = g.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        const k = (path ? 1.14 : 1.02) + 0.43 * Math.max(0, normal.getY(i) - normal.getX(i) * 0.36);
        color.setXYZ(i, k * 1.1, k, k * 0.91);
      }
      color.needsUpdate = true;
      normalsDirty = false;
    }
    if (path) {
      mesh.position.set(path.x, path.y, path.z);
      mesh.rotation.set(0, path.yaw, path.pitch, 'YXZ');
      mesh.scale.setScalar(scale);
      return path;
    }
    const size = (slot.size * (0.6 + (0.4 * scale) / pullback / 1.16)) / 1.9;
    mesh.scale.setScalar(size);
    mesh.position.copy(slot.origin);
    mesh.rotation.y = slot.yaw;
  }
  pose.prepare = prepare;
  return pose;
}

export function mountArena(host, room, entries, inspect, podium = false) {
  const stage = host.querySelector('.arena-field');
  const canvas = stage.querySelector('canvas');
  const status = host.querySelector('[role=status]');
  const sky = host.querySelector('.arena-sky');
  const weather = podium ? embers(sky) : null;
  const scene = new T.Scene(),
    camera = podium ? new T.OrthographicCamera() : new T.PerspectiveCamera(30, 1, 0.1, 260);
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
    } else ceremonyLights(scene);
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
  mode.hidden = podium && !!engine;
  const items = podium
    ? [entries[1], entries[0], entries[2]]
    : entries.map((row) => ({ ...row })).sort((a, b) => a.id - b.id);
  const herd = podium ? null : riverWalks(items.length, room);
  let animateBank, selected, focus, navigation;
  const zoom = host.querySelector('.arena-zoom');
  const labels = host.querySelector('.arena-labels');
  if (!podium) {
    mode.textContent = engine ? 'Riverbend · ' + items.length + ' competing' : 'WebGL unavailable · CPU 3D';
    labels.setAttribute('aria-pressed', 'false');
    cards.classList.remove('named');
    navigation = riverCamera(stage, host.querySelector('.valley-controls'), zoom, abort.signal, (follow) => {
      const next = follow ? selected : null;
      if (focus !== next) {
        focus = next;
        resize();
      }
      dirty = true;
      wake();
    });
    labels.onclick = () => {
      labels.setAttribute('aria-pressed', String(cards.classList.toggle('named')));
      dirty = true;
      wake();
    };
  }
  cards.replaceChildren();
  cards.hidden = true;
  const buttons = items.map(({ name, id, rank }) => {
    const button = document.createElement('button');
    if (podium) {
      button.dataset.rank = rank;
      button.setAttribute('aria-controls', 'medal-' + id);
      button.innerHTML = '<span aria-hidden="true"></span><b></b>';
    } else {
      button.innerHTML =
        '<span class="field-tag"><span class="place"></span><strong></strong><span class="yield"></span></span>';
      button.querySelector('strong').textContent = name;
    }
    button.setAttribute('aria-label', name);
    button.dataset.id = id;
    button.onpointerenter = (e) => {
      if (e.pointerType === 'mouse' && focus == null && !navigation?.busy) inspect(id);
    };
    button.onfocus = () => {
      if (!navigation?.busy) inspect(id);
    };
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
    const chosen = items.findIndex((item) => item.id === selected);
    const target = focus == null ? null : paths[items.findIndex((item) => item.id === focus)];
    const placed = [];
    const named = cards.classList.contains('named');
    cards.classList.toggle('zoomed', !!target);
    frameBank(camera, w / h, target, navigation.view);

    // Place the selected plaque first. Estimate the compact name bounds so
    // moving 30 labels never requires a per-frame DOM measurement.
    for (let k = 0; k < paths.length; k++) {
      const i = chosen < 0 ? k : k === 0 ? chosen : k <= chosen ? k - 1 : k;
      const path = paths[i];
      const button = buttons[i];
      const { scale } = path;
      point.set(path.x, path.y + 0.23 * scale, path.z);
      const distance = camera.position.distanceTo(point);
      point.project(camera);
      const x = ((point.x + 1) * w) / 2,
        y = ((1 - point.y) * h) / 2;
      const length = (scale * 1.9 * h * camera.projectionMatrix.elements[5]) / (2 * distance);
      const hidden = x < 0 || x > w || y < 0 || y > h || Math.abs(point.z) > 1;
      if (button.hidden !== hidden) button.hidden = hidden;
      if (hidden) continue;
      if (named || i === chosen) {
        const active = i === chosen,
          small = w <= 780;
        const half = active
          ? target
            ? 99
            : small
              ? 64
              : 80
          : (small ? 8 : 22) + (small ? 3 : 3.6) * items[i].name.length;
        const height = active ? (target ? 70 : small ? 49 : 58) : small ? 23 : 32;
        const center = T.MathUtils.clamp(x, half + 4, w - half - 4);
        const lift = Math.max(18, Math.min(length * (target ? 0.22 : 0.29), h * 0.33));
        const clear = (top) =>
          !placed.some(
            (box) => Math.abs(box.x - center) < half + box.half && top + height > box.top && top < box.bottom,
          );
        const above = y - lift - height,
          below = y + lift;
        const flip = above < 64 || (!clear(above) && below + height < h && clear(below));
        const top = flip ? below : above;
        placed.push({ x: center, half, top, bottom: top + height });
        button.style.setProperty('--label-offset', Math.round(center - x) + 'px');
        button.style.setProperty('--lift', Math.round(lift) + 'px');
        button.classList.toggle('below', flip);
      }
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
    if (weather && (dirty || now - lastWeather >= 65)) {
      weather(time, host.clientWidth, host.clientHeight);
      lastWeather = now;
    }
    if (render && (dirty || engine)) {
      if (herd) {
        for (const [i, pose] of animals.entries()) pose.prepare(items[i].growth, layout[i]);
        herd.advance(engine && !motion.matches ? Math.min(0.1, (now - previous) / 1000) : 0);
      }
      const paths = animals.map((pose, i) => pose(items[i].growth, engine ? time : 0, layout[i]));
      if (!podium) project(paths);
      animateBank?.(camera, paths, time, !navigation?.view.overview);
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
    if (sky) {
      sky.width = Math.round(host.clientWidth * ratio);
      sky.height = Math.round(host.clientHeight * ratio);
    }
    if (podium) {
      layout = podiumLayout(camera, w, h);
      for (const [i, slot] of layout.entries()) {
        const style = buttons[i].style;
        style.left = slot.x - slot.width / 2 + 'px';
        style.top = slot.y - slot.rise + 'px';
        style.width = slot.width + 'px';
        style.height = slot.rise + slot.drop + 'px';
        style.setProperty('--plinth', slot.height + 'px');
      }
    } else layout = herd.walkers;
    dirty = true;
    wake();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  const visibility = new IntersectionObserver(
    ([entry]) => {
      // A sliver of the bank often remains above a centred inspection.
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.3;
      wake();
    },
    { threshold: 0.3 },
  );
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
      if (podium) {
        delete mesh.userData.stride;
        if (engine) gildScales(mesh.material, item.rank);
      }
      animals[i] = animal(mesh, item.id);
      if (!podium) mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      status.textContent = 'Gathering the league · ' + ++loaded + ' / ' + items.length;
    }
  }
  async function landscape() {
    if (podium) return;
    const maps = {};
    const sources = [
      'clearing/soil',
      'clearing/understory',
      'forest/bark',
      'forest/moss',
      'forest/litter',
      'coast/seaside_rock',
    ];
    if (engine) sources.push('forest/litter-normal', 'coast/seaside_rock-normal');
    await Promise.all(
      sources.map(async (path) => {
        const name = path.split('/')[1];
        const texture = await new T.TextureLoader().loadAsync('/' + path + '.webp');
        if (disposed || abort.signal.aborted) {
          texture.dispose();
          throw Error('Loading interrupted');
        }
        if (!name.endsWith('-normal')) texture.colorSpace = T.SRGBColorSpace;
        texture.wrapS = texture.wrapT = T.RepeatWrapping;
        texture.anisotropy = 4;
        textures.add(texture);
        maps[name] = texture;
      }),
    );
    animateBank = riverbank(scene, herd, maps, !engine);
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
      if (selected !== chosen) dirty = true;
      selected = chosen;
      const byId = new Map(board.map((row) => [row.id, row]));
      for (const [i, item] of items.entries()) {
        const row = byId.get(item.id);
        if (item.growth !== row.growth) dirty = true;
        item.growth = row.growth;
        const button = buttons[i];
        const ppm = Math.abs(row.returnPpm) < 50 ? 0 : row.returnPpm;
        if (!podium) button.setAttribute('aria-pressed', String(chosen === item.id));
        button.setAttribute(
          'aria-label',
          item.name +
            ' · rank ' +
            row.rank +
            ' · ' +
            (ppm / 10000).toFixed(2) +
            '%' +
            (podium ? ' · Open award receipt' : ''),
        );
        if (podium) {
          button.querySelector('b').textContent = ['I', 'II', 'III'][row.rank - 1];
          continue;
        }
        button.dataset.rank = row.rank;
        button.querySelector('.place').textContent = row.rank;
        const rate = button.querySelector('.yield');
        rate.dataset.sign = Math.sign(ppm);
        rate.textContent = (ppm > 0 ? '+' : '') + (ppm / 10000).toFixed(2) + '%';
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
      if (sky) sky.width = 0;
      canvas.width = 0;
    },
  };
}
