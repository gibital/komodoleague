import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { habitats } from './habitat-viewer.mjs';
import { behaviour } from './habitat-motion.mjs';
import { surfaceRigs } from './review-roster.mjs';
import { growthAt } from './review-growth.mjs';

test('each habitat uses a published rig and the walking route follows the rendered ground', () => {
  for (const [name, habitat] of habitats) {
    assert.ok(surfaceRigs.includes(name.toLowerCase()), name);
    const maps = Object.fromEntries(habitat.sources.map((key) => [key, null]));
    const world = habitat.build(maps, true);
    const { track, view } = habitat;
    const p = world.ground.geometry.attributes.position;
    let samples = 0;
    for (let i = 0; i < p.count; i += 11) {
      const x = p.getX(i),
        z = p.getZ(i);
      if (Math.abs(Math.hypot(x, z - track.radius) - track.radius) > 0.3) continue;
      assert.ok(Math.abs(p.getY(i) - track.bed(x, z)) < 0.002, name + ' ground mismatch');
      samples++;
    }
    assert.ok(samples > 50);
    for (const age of [0, 100]) {
      const scale = growthAt(age).scale;
      const pose = behaviour(track).tick(0, scale);
      const head = new T.Vector3(0.78 * scale, pose.y + 0.43 * scale, 0);
      world.update(pose, age, head, view, age ? 1.9 : 0.65);
      const ndc = head.project(world.camera);
      assert.ok(Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1, name + ' snout outside frame');
      // Wider framing must reveal more of each habitat even where the
      // camera hits a terrain constraint and switches to a wider lens.
      const framing = () =>
        world.camera.position.distanceTo(new T.Vector3(pose.x, pose.y + 0.277 * scale, pose.z)) *
        Math.tan((world.camera.fov * Math.PI) / 360);
      const near = framing();
      world.update(pose, age, head, { ...view, zoom: 0.25 }, age ? 1.9 : 0.65);
      assert.ok(framing() > near * 1.6, name + ' wide shot too tight');
      assert.ok(world.camera.fov <= 79 && world.camera.fov > 0, name + ' lens out of range');
      const center = new T.Vector3(pose.x, pose.y + 0.277 * scale, pose.z).project(world.camera);
      assert.ok(Math.hypot(center.x, center.y) < 0.001, name + ' lost the subject');
      for (const m of world.scene.children) {
        if (!m.isMesh || !m.visible) continue;
        for (const attr of ['position', 'color']) {
          assert.ok(m.geometry.attributes[attr].array.every(Number.isFinite), name + ' ' + attr);
        }
      }
    }
    world.water?.dispose();
    world.reflection?.dispose();
  }
});

test('ridge ledges and rocks leave room for the tail through maximum growth', () => {
  for (const [name, habitat] of habitats) {
    if (habitat.title !== 'Sky Ridge') continue;
    const { radius } = habitat.track;
    const { scene } = habitat.build({}, true);
    for (const label of ['Ledges', 'Stones', 'Quartz', 'Mossy stones']) {
      const mesh = scene.getObjectByName(label);
      if (!mesh) {
        assert.ok(label === 'Quartz' || label === 'Mossy stones');
        continue;
      }
      const p = mesh.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const distance = Math.hypot(p.getX(i), p.getZ(i) - radius);
        assert.ok(Math.abs(distance - radius) >= 1.5, name + ' ' + label);
      }
    }
  }
});

test('wet tracks, mud prints and scree only respond to landing, stay put on pause and expire', () => {
  for (const name of ['Flint', 'Slate', 'Tamarind', 'Pebble']) {
    const { track, view, build } = habitats.get(name);
    const world = build({ lookout: null, seaside_rock: null }, true);
    const marks = world.scene.getObjectByName('Footfalls');
    const feet = Array.from({ length: 4 }, () => ({ lift: 0 }));
    const actor = { feet, solePosition: (_, p) => p.set(0.07, 0, 0.15) };
    const pose = behaviour(track).tick(0, 1);
    const draw = (time, lift) => {
      feet[0].lift = lift;
      world.update({ ...pose, time }, 100, new T.Vector3(0.8, 0.4, 0), view, 1.9, actor);
    };
    draw(0, 0);
    assert.equal(marks.visible, false);
    draw(0.1, 0.05);
    draw(0.2, 0);
    assert.equal(marks.visible, true);
    const p = marks.geometry.attributes.position.array,
      contact = p.slice();
    draw(0.2, 0);
    assert.deepEqual(p, contact);
    draw(6, 0);
    assert.equal(marks.visible, false);
    world.water?.dispose();
    world.reflection?.dispose();
  }
});

test('the ford crosses the walking circuit and the stream ends under its banks', () => {
  const { build, track } = habitats.get('Granite');
  const world = build({ lookout: null }, true);
  const p = world.shallows.geometry.attributes.position;
  // Read the boundary edges straight from the indexed water mesh.
  const edges = new Set();
  const ix = world.shallows.geometry.index.array;
  for (let i = 0; i < ix.length; i++) {
    const a = ix[i],
      b = ix[i % 3 === 2 ? i - 2 : i + 1];
    const key = Math.min(a, b) * p.count + Math.max(a, b);
    if (!edges.delete(key)) edges.add(key);
  }
  for (const key of edges) {
    const i = key % p.count;
    assert.ok(track.bed(p.getX(i), p.getZ(i)) > 0.004, 'visible water edge');
  }
  assert.ok(track.route(0).y < 0);
  assert.ok(track.route(Math.PI * track.radius).y < 0);
  assert.ok(track.route((Math.PI * track.radius) / 2).y > 0);
  world.water.dispose();
  world.reflection.dispose();
});

test('waterfalls, lava, rushes and lilies animate with the clock and stay fixed during a paused orbit', () => {
  for (const [name, feature, attribute] of [
    ['Minnow', 'Cascade', 'color'],
    ['Basalt', 'Lava', 'color'],
    ['Sedge', 'Grasses', 'position'],
    ['Wisp', 'Lilies', 'position'],
  ]) {
    const { build, track, view } = habitats.get(name);
    const world = build({ lookout: null }, true);
    const values = world.scene.getObjectByName(feature).geometry.attributes[attribute].array;
    const f = behaviour(track).tick(0, 1);
    const draw = (time, yaw) =>
      world.update({ ...f, time }, 100, new T.Vector3(0.82, 0.42, 0), { ...view, yaw }, 1.8);
    draw(0, 0);
    const initial = values.slice();
    draw(1, 0);
    assert.ok(
      values.some((v, i) => Math.abs(v - initial[i]) > 0.0001),
      name,
    );
    const held = values.slice();
    draw(1, Math.PI);
    assert.deepEqual(values, held);
    draw(0, 0);
    assert.deepEqual(values, initial);
    world.water?.dispose();
    world.reflection?.dispose();
  }
});

test('ridge centres stay solid and the three open habitats retain long views', () => {
  for (const [name, { track, build, title }] of habitats) {
    if (!['Sky Ridge', 'Cinder Gorge', 'Reed Basin'].includes(title)) continue;
    const { radius, bed } = track;
    if (title === 'Sky Ridge') {
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        for (let r = 0; r <= radius; r += 0.3)
          assert.ok(bed(r * Math.cos(a), radius + r * Math.sin(a)) > -0.4, name);
      }
    }
    const world = build({}, true);
    // Look just above the horizon from opposite sides of the path.
    // A continuous perimeter of tall props would block most bearings.
    const rays = new T.Raycaster();
    rays.far = 30;
    const obstacles = world.scene.children.filter(
      (m) => m.isMesh && m !== world.dome && !m.material.transparent,
    );
    for (const d of [0, Math.PI * radius]) {
      const start = track.route(d);
      rays.ray.origin.set(start.x, start.y + 0.54, start.z);
      let visible = 0;
      for (let j = 0; j < 24; j++) {
        const a = (j * Math.PI) / 12;
        rays.ray.direction.set(Math.cos(a), 0.06, Math.sin(a)).normalize();
        if (!rays.intersectObjects(obstacles, false).length) visible++;
      }
      assert.ok(visible >= 12, name + ' has only ' + visible + ' open bearings');
    }
    world.water?.dispose();
    world.reflection?.dispose();
  }
});
