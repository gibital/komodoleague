const test = require('node:test');
const assert = require('node:assert/strict');
const { PerspectiveCamera, Vector3, Scene } = require('../mobile/node_modules/three');
const { frameBank, ground, riverbank, riverWalks } = require('../tools/mesh-lab/riverbank.mjs');
const { groves } = require('../tools/mesh-lab/river-landscape.mjs');
const { growthAt, maxPercent } = require('../tools/mesh-lab/review-growth.mjs');

const herd = riverWalks(30, 'league');
test('riverbank paths stay dry and face along the walk from hatch to maximum growth', () => {
  assert.deepEqual(riverWalks(3, 'league').slots, herd.slots);
  for (const growth of [0, 50, 100, maxPercent]) {
    const { scale } = growthAt(growth);
    const { walkers, advance } = riverWalks(30, 'league');
    const origins = new Map(walkers.map((w) => [w.from, w]));
    let inherited = false;
    let paths = walkers.map((w) => w.pose(scale));
    for (let t = 0; t < 1800; t++) {
      advance(0.1);
      const next = walkers.map((w) => w.pose(scale));
      for (const [i, p] of paths.entries()) {
        const w = walkers[i],
          q = next[i];
        if (origins.has(w.from) && origins.get(w.from) !== w) inherited = true;
        assert.ok(p.y > 0 && Math.abs(ground(p.x, p.z) - p.y) < 0.04);
        for (const g of groves)
          assert.ok(Math.hypot(q.x - g.x, q.z - g.z) >= g.r - 1e-6, 'walked into a grove');
        const distance = Math.hypot(q.x - p.x, q.z - p.z);
        if (p.walking < 1 || q.walking < 1) {
          assert.equal(distance, 0);
          assert.equal(p.yaw, q.yaw);
          assert.equal(p.step, q.step);
        }
        if (distance > 0) {
          assert.ok((q.x - p.x) * Math.cos(p.yaw) - (q.z - p.z) * Math.sin(p.yaw) > 0);
          assert.ok(q.step > p.step);
        }
        assert.ok(distance < 0.1 && p.walking >= 0 && p.walking <= 1);
        for (let j = 0; j < i; j++) assert.ok(Math.hypot(p.x - paths[j].x, p.z - paths[j].z) > 1.3);
      }
      paths = next;
    }
    assert.ok(inherited, 'another Komodo should visit a vacated starting point');
    assert.ok(
      walkers.every((w) => w.last),
      'every Komodo should leave its starting point',
    );
  }
});

test('overview keeps every moving target on screen and zoom tracks the chosen animal', () => {
  const camera = new PerspectiveCamera(30, 1, 0.1, 180);
  for (const aspect of [0.43, 0.54, 0.69, 0.8, 0.95, 1.25, 1.5, 1.7]) {
    frameBank(camera, aspect);
    const { walkers, advance } = riverWalks(30, 'league');
    for (let t = 0; t < 750; t++) {
      advance(0.1);
      for (const walker of walkers) {
        const path = walker.pose(growthAt(maxPercent).scale);
        const p = new Vector3(path.x, path.y + 0.23 * path.scale, path.z).project(camera);
        assert.ok(Math.abs(p.x) < 0.97 && Math.abs(p.y) < 0.94 && Math.abs(p.z) < 1);
      }
    }
    const target = walkers[0].pose(growthAt(0).scale);
    frameBank(camera, aspect, target);
    const center = new Vector3(target.x, target.y + 0.24 * target.scale, target.z).project(camera);
    assert.ok(Math.hypot(center.x, center.y) < 0.08);
  }
});

test('moving shadows leave no trails on the riverbank in software rendering', () => {
  const scene = new Scene();
  const paint = riverbank(scene, herd, { soil: null, understory: null }, true);
  const floor = scene.children.find((m) => m.material?.isMeshStandardMaterial);
  const colors = floor.geometry.attributes.color.array;
  const original = colors.slice();
  paint(
    null,
    herd.walkers.map((w) => w.pose(1)),
    0,
  );
  assert.ok(colors.some((v, i) => v < original[i]));
  paint(null, [], 1);
  assert.deepEqual(colors, original);
});

test('terrain has parallax, remains rooted and restores detail after close-ups', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.1, 180);
  const draw = riverbank(scene, herd, { soil: null, understory: null }, false);
  const paths = herd.walkers.map((w) => w.pose(1));
  const falls = scene.getObjectByName('Split falls');
  const spray = falls.geometry.attributes.color.array.slice();
  const rocks = scene.getObjectByName('Basalt shelves');
  const positions = rocks.geometry.attributes.position.array.slice();
  frameBank(camera, 1.6, null, { x: 0, z: 0, zoom: 1 });
  const projected = (z) => new Vector3(0, 0, z).project(camera).x;
  const near = projected(6),
    far = projected(-18);
  frameBank(camera, 1.6, null, { x: 6, z: 0, zoom: 1 });
  draw(camera, paths, 1);
  assert.ok(Math.abs(projected(6) - near) > Math.abs(projected(-18) - far));
  assert.notEqual(projected(-18), far);
  assert.deepEqual(positions, rocks.geometry.attributes.position.array);
  assert.notDeepEqual(spray, falls.geometry.attributes.color.array);
  const meshes = scene.children.filter((m) => m.isMesh);
  const triangles = ({ geometry: g }) => {
    const indices = g.index.array;
    const keys = [];
    for (let i = 0; i < indices.length; i += 3)
      keys.push(indices[i] + ',' + indices[i + 1] + ',' + indices[i + 2]);
    return keys.sort();
  };
  const all = meshes.map(triangles);
  for (const aspect of [0.55, 1.33]) {
    frameBank(camera, aspect, paths[7]);
    draw(camera, paths, 1, true);
    const count = (m) => Math.min(m.geometry.drawRange.count, m.geometry.index.count);
    assert.ok(meshes.some((m) => count(m) > 0 && count(m) < m.geometry.index.count));
    frameBank(camera, aspect);
    draw(camera, paths, 2);
    for (const [i, m] of meshes.entries()) {
      assert.equal(count(m), m.geometry.index.count);
      assert.deepEqual(triangles(m), all[i]);
    }
  }
});

test('cameras stay low over the riverbank and lower again to follow an animal', () => {
  const camera = new PerspectiveCamera(30, 1, 0.1, 180);
  const elevation = () => (Math.asin(-camera.getWorldDirection(new Vector3()).y) * 180) / Math.PI;
  for (const aspect of [0.54, 1.33]) {
    frameBank(camera, aspect);
    const overview = elevation();
    assert.ok(overview >= 30 && overview <= (aspect < 1 ? 45 : 35));
    frameBank(camera, aspect, herd.walkers[0].pose(growthAt(100).scale));
    assert.ok(elevation() > 15 && elevation() < 25);
  }
});

test('body reservations separate turning tails and snouts through a fast forward without freezing the herd', () => {
  const { walkers, advance } = riverWalks(30, 'ba4d9d81a0d64382acbf0be2ce2adb47');
  const shape = new Float32Array([
    -1, 0, 0, -0.65, 0, 0, -0.3, 0, 0, 0, 0, -0.32, 0, 0, 0.32, 0.4, 0, 0, 0.7, 0, 0, 0.96, 0, 0,
  ]);
  const idle = new Float32Array(shape.length);
  const cycle = new Float32Array(shape.length * 2);
  cycle[2] = 0.48;
  cycle[shape.length + 2] = -0.48;
  const moved = new Set();
  function check() {
    const occupied = walkers.map((w) => {
      const c = Math.cos(w.yaw),
        s = Math.sin(w.yaw);
      return w.body.map((p) => ({ x: w.x + c * p.x + s * p.z, z: w.z - s * p.x + c * p.z, r: p.r }));
    });
    for (const [i, a] of walkers.entries()) {
      for (let j = 0; j < i; j++) {
        const b = walkers[j];
        if (Math.hypot(a.x - b.x, a.z - b.z) > a.reach + b.reach) continue;
        for (const p of occupied[i])
          for (const q of occupied[j])
            assert.ok(
              Math.hypot(p.x - q.x, p.z - q.z) >= p.r + q.r - 1e-6,
              'overlap between ' + i + ' and ' + j,
            );
      }
    }
  }
  for (const growth of [0, 50, 100, maxPercent]) {
    const scale = growthAt(growth).scale;
    for (const w of walkers) w.fit(scale, shape, idle, cycle);
    advance(0);
    check();
    assert.ok(walkers[0].body[0].r >= scale * 0.48);
    for (let n = 0; n < (growth === maxPercent ? 1800 : 450); n++) {
      advance(0.1);
      check();
      if (growth === maxPercent)
        for (const w of walkers) if (w.walking === 1 && w.distance > 0.05) moved.add(w);
    }
  }
  assert.equal(moved.size, walkers.length);
});

test('flying translates the camera at a fixed heading and altitude, including on phones', () => {
  const camera = new PerspectiveCamera(30, 1, 0.1, 180);
  for (const aspect of [0.37, 0.48, 1.6]) {
    frameBank(camera, aspect);
    const direction = camera.getWorldDirection(new Vector3());
    assert.equal(Math.abs(direction.x), 0);
    assert.ok(direction.z < 0);
    frameBank(camera, aspect, null, { x: 0, z: 0, zoom: 1 });
    const start = camera.position.clone();
    for (const x of [-22, 22]) {
      frameBank(camera, aspect, null, { x, z: 3, zoom: 1 });
      assert.ok(
        camera.position
          .clone()
          .sub(start)
          .distanceTo(new Vector3(x, 0, 3)) < 1e-6,
      );
      assert.ok(camera.getWorldDirection(new Vector3()).distanceTo(direction) < 1e-6);
      frameBank(camera, aspect, null, { x, z: 3, zoom: 2 });
      assert.ok(camera.position.y < start.y);
      assert.ok(camera.getWorldDirection(new Vector3()).distanceTo(direction) < 1e-6);
    }
  }
});

function controlsForTest() {
  const { riverCamera } = require('../tools/mesh-lab/river-camera.mjs');
  const stage = Object.assign(new EventTarget(), { clientWidth: 1280, clientHeight: 770 });
  const controls = Object.assign(new EventTarget(), { querySelector: () => ({}) });
  const follow = new EventTarget();
  const abort = new AbortController();
  const states = [];
  const { view } = riverCamera(stage, controls, follow, abort.signal, (tracking) => states.push(tracking));
  const send = (name, data) =>
    stage.dispatchEvent(Object.assign(new Event(name, { cancelable: true }), data));
  return { send, follow, view, abort, states };
}

test('wheel, trackpad and one finger scroll the page without operating the camera', () => {
  const { send, view, states } = controlsForTest();
  const start = { ...view };
  for (const deltaX of [0, 180]) assert.ok(send('wheel', { deltaX, deltaY: 90 }));
  const touch = (clientX, clientY) => ({ clientX, clientY });
  assert.ok(send('touchstart', { touches: [touch(20, 210)] }));
  assert.ok(send('touchmove', { touches: [touch(40, 110)] }));
  assert.deepEqual(view, start);
  assert.equal(states.length, 0);
  assert.equal(send('touchstart', { touches: [touch(10, 110), touch(40, 110)] }), false);
  assert.equal(send('touchmove', { touches: [touch(30, 140), touch(60, 140)] }), false);
  assert.ok(view.x < 0 && view.z < 0);
  assert.equal(view.zoom, 1);
  send('touchmove', { touches: [touch(15, 140), touch(75, 140)] });
  assert.equal(view.zoom, 2);
  send('touchend', { touches: [] });
  assert.ok(send('wheel', { deltaY: 100 }));
  assert.equal(view.zoom, 2);
});

test('leaving Follow restores the previous camera position', () => {
  const { send, follow, view, abort, states } = controlsForTest();
  const key = (key) => send('keydown', { key });
  key('ArrowRight');
  key('ArrowUp');
  key('+');
  const before = { ...view };
  assert.ok(before.x > 0 && before.z < 0 && before.zoom > 1);
  follow.dispatchEvent(new Event('click'));
  key('ArrowLeft');
  assert.ok(view.x < 0);
  follow.dispatchEvent(new Event('click'));
  assert.deepEqual(view, before);
  assert.deepEqual(states.slice(-3), [true, true, false]);
  key('Home');
  assert.equal(view.overview, true);
  abort.abort();
  key('+');
  assert.equal(view.overview, true);
});
