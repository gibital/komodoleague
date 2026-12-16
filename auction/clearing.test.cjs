const test = require('node:test');
const assert = require('node:assert/strict');
const { layout, cameraFor, buildWorld, highlight, eggFrame, frameCamera } = require('../tools/mesh-lab/clearing-world.mjs');
const { Raycaster, Vector3 } = require('../mobile/node_modules/three');
const eggs = require('./review/catalog.js').map(({ name }, id) => ({ name, id }));

test('season layouts mix close groups and isolated eggs without overlapping tilted shells', () => {
  assert.deepEqual(layout(eggs, 'first'), layout(eggs, 'first'));
  assert.notDeepEqual(layout(eggs, 'first'), layout(eggs, 'second'));
  for (let i = 0; i < 32; i++) {
    const slots = layout(eggs, 'test' + i);
    assert.deepEqual(
      slots.map((s) => s.id),
      eggs.map((e) => e.id),
    );
    const distances = slots.map((a) => {
      let nearest = Infinity;
      for (const b of slots) {
        if (a.id === b.id) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        // Bound by the long radii even when both shells lean into the gap.
        assert.ok(d > a.ry + b.ry + 0.09, a.name + ' touching ' + b.name);
        nearest = Math.min(nearest, d);
      }
      return nearest;
    });
    assert.ok(distances.filter((d) => d < 1.86).length >= 12);
    assert.ok(distances.filter((d) => d > 2.2).length >= 3);
    assert.ok(slots.some((s) => Math.hypot(s.x / 8.75, s.z / 5.3) < 0.5));
  }
});

test('every egg remains visible and selectable through the foreground foliage', () => {
  const ray = new Raycaster();
  for (const seed of ['first', 'second', 'third']) {
    const world = buildWorld(eggs, seed, { eggs: eggs.map(() => null), understory: null, soil: null });
    const objects = world.scene.children.filter((m) => m.isMesh);
    const phone = cameraFor(world, 390 / 483);
    const xs = world.shells.map(shell => shell.position.clone().project(phone.camera).x);
    assert.ok((Math.max(...xs) - Math.min(...xs)) / 2 > 0.45, 'Clutch too narrow on a phone');
    for (const aspect of [0.55, 0.73, 0.78, 0.88, 0.94, 1, 1.6, 2.4]) {
      const { camera, skyRatio } = cameraFor(world, aspect);
      for (const shell of world.shells) {
        const p = shell.position.clone().project(camera);
        assert.ok(Math.abs(p.x) < (aspect < 0.94 ? 0.9 : 0.82) && Math.abs(p.y) < 0.92);
        const tip = shell.position
          .clone()
          .addScaledVector(camera.up.clone().applyQuaternion(camera.quaternion), shell.userData.egg.ry);
        assert.ok((1 - tip.project(camera).y) / 2 >= 0.45 * skyRatio, shell.name + ' enters the backdrop blend');
        ray.setFromCamera(p, camera);
        assert.equal(ray.intersectObjects(objects, false)[0]?.object.name, shell.name);
      }
    }
  }
});

test('the camera can visit every egg in succession and return to the exact overview', () => {
  const world = buildWorld(eggs, 'first', { eggs: eggs.map(() => null), understory: null, soil: null });
  const ray = new Raycaster();
  for (const [width, height] of [[320, 580], [390, 844], [768, 1024], [900, 900], [1440, 860]]) {
    const { camera } = cameraFor(world, width / height);
    const overview = camera.clone();
    const sheet = width <= 890;
    for (const mesh of world.shells) {
      const frame = eggFrame(overview, mesh, sheet);
      frameCamera(camera, overview.projectionMatrix, frame);
      const p = mesh.position.clone().project(camera);
      const x = (p.x + 1) / 2, y = (1 - p.y) / 2;
      assert.ok(sheet ? y > 0.15 && y < 0.28 : x > 0.22 && x < 0.57);
      ray.setFromCamera(p, camera);
      assert.equal(ray.intersectObjects(world.shells, false)[0].object, mesh);
    }
    frameCamera(camera, overview.projectionMatrix, eggFrame(overview));
    camera.projectionMatrix.elements.forEach((n, i) =>
      assert.ok(Math.abs(n - overview.projectionMatrix.elements[i]) < 1e-10));
  }
});

test('highlighting every egg in turn leaves the framing and shell positions fixed', () => {
  const world = buildWorld(eggs, 'first', { eggs: eggs.map(() => null), understory: null, soil: null });
  const { camera } = cameraFor(world, 1.4);
  const choices = new Set(eggs.map((e) => e.id));
  const project = () => world.shells.map((m) => m.position.clone().project(camera));
  const initial = project();
  const colors = world.shells.map((m) => m.geometry.attributes.color.array.slice());
  for (const { id } of eggs) {
    highlight(world, camera, id, choices);
    assert.deepEqual(project(), initial);
    assert.notDeepEqual(world.shells[id].geometry.attributes.color.array, colors[id]);
  }
  highlight(world, camera, undefined, choices);
  for (const { id } of eggs) assert.deepEqual(world.shells[id].geometry.attributes.color.array, colors[id]);
});

test('every shell rests partly below the visible soil at its lowest point', () => {
  const ray = new Raycaster();
  ray.ray.direction.set(0, -1, 0);
  const point = new Vector3();
  for (const seed of ['first', 'second', 'third']) {
    const world = buildWorld(eggs, seed, { eggs: eggs.map(() => null), understory: null, soil: null });
    for (const shell of world.shells) {
      const position = shell.geometry.attributes.position;
      const bottom = new Vector3(0, Infinity, 0);
      for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).applyMatrix4(shell.matrixWorld);
        if (point.y < bottom.y) bottom.copy(point);
      }
      ray.ray.origin.set(bottom.x, 3, bottom.z);
      const soil = ray.intersectObject(world.floor, false)[0].point;
      assert.ok(soil.y > bottom.y && soil.y < shell.position.y, shell.name + ' must meet the terrain');
    }
  }
});

test('portrait and landscape keep the vent in frame and cast shadows away from the sunrise', () => {
  const { skyFrame } = require('../tools/mesh-lab/clearing-sky.mjs');
  const { morning } = require('../tools/mesh-lab/clearing-light.mjs');
  const world = buildWorld(eggs, 'first', { eggs: eggs.map(() => null), understory: null, soil: null });
  const light = morning(world);
  for (const [w, h] of [
    [390, 560],
    [320, 670],
    [1080, 710],
    [1200, 700],
  ]) {
    const { camera, skyRatio } = cameraFor(world, w / h);
    const { x, y, scale } = skyFrame(w, h * skyRatio);
    const ventX = x + 1259 * scale,
      ventY = y + 66 * scale;
    assert.ok(ventX > 0 && ventX < w && ventY > 0 && ventY < h * skyRatio * 0.4);
    light.align(camera);
    const { position } = world.sun;
    const top = new Vector3(0, 1, 0);
    const shadow = top
      .clone()
      .addScaledVector(position, -1 / position.y)
      .project(camera);
    const foot = new Vector3().project(camera);
    assert.ok(shadow.x > foot.x && shadow.y < foot.y);
  }
});
