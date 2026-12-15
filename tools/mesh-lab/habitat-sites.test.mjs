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
