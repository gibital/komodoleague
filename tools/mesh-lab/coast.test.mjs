import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { decode } from './surface-check.mjs';
import { growthAt, maxPercent } from './review-growth.mjs';
import { behaviour, performer, bed, radius, route } from './coast-motion.mjs';
import { headland } from './headland.mjs';

function advance(controller, age, count, dt = 1 / 60) {
  let state;
  for (let i = 0; i < count; i++) state = controller.tick(dt, growthAt(age).scale);
  return state;
}

test('walking and running traverse one continuous shelf and pause holds the entire pose', () => {
  const brain = behaviour();
  const loop = route(2 * Math.PI * radius);
  assert.ok(Math.hypot(loop.x, loop.z) < 1e-6);
  brain.choose('Walk');
  const a = advance(brain, 100, 120);
  assert.ok(a.x > 0.25);
  brain.choose('Run');
  const b = advance(brain, 100, 120);
  assert.ok(b.angle > 3 * a.angle);
  brain.choose('Pause');
  const frozen = advance(brain, 100, 1);
  assert.deepEqual(advance(brain, 100, 120), frozen);
  brain.resume();
  assert.equal(brain.active, 'Run');
  assert.ok(advance(brain, 100, 1).angle > b.angle);
});

test('scent, blink and a 25% higher jump with a ballistic landing across ages', () => {
  for (const age of [0, 50, 100, maxPercent]) {
    const brain = behaviour();
    brain.choose('Scent');
    assert.ok(advance(brain, age, 20).scent > 0.7);
    assert.equal(advance(brain, age, 45).scent, 0);
    assert.ok(advance(brain, age, 67).blink > 0.95);
    brain.choose('Jump');
    const frames = Array.from({ length: 96 }, () => advance(brain, age, 1));
    const heights = frames.map((f) => f.jumpHeight);
    const flight = frames.filter((f) => f.jumpHeight > 0);
    const scale = growthAt(age).scale;
    const peak = Math.max(...heights) / scale;
    const oldPeak = T.MathUtils.lerp(0.23, 0.066, T.MathUtils.smoothstep(scale, 0.22, 1.32));
    assert.ok(Math.abs(peak / oldPeak - 1.25) < 0.012);
    // A higher takeoff should extend the time in the air under gravity.
    assert.ok(Math.abs(flight.length / 60 - 2 * Math.sqrt((2 * peak * scale) / 9.81)) < 0.02);
    assert.ok(flight[0].tilt > 0 && flight.at(-1).tilt < 0);
    assert.ok(flight[0].pushDistance > 0 && flight.at(-1).catchDistance < 0);
    assert.ok(frames.at(-1).angle * radius > 0.34 * scale);
    assert.equal(frames.at(-1).bound, 0);
    assert.equal(heights.at(-1), 0);
    assert.equal(brain.active, 'Roam');
  }
});

test('Canter holds 85% of Run speed across growth and resumes after pausing and jumping', () => {
  for (const age of [0, 25, 50, 75, 100, maxPercent]) {
    const brain = behaviour();
    const speed = (name) => {
      brain.choose(name);
      const start = advance(brain, age, 180);
      return (advance(brain, age, 60).angle - start.angle) * radius;
    };
    const walk = speed('Walk'),
      run = speed('Run'),
      canter = speed('Canter');
    assert.ok(canter > walk && Math.abs(canter / run - 0.85) < 0.0001);
    brain.choose('Pause');
    assert.deepEqual(advance(brain, age, 1), advance(brain, age, 60));
    brain.resume();
    assert.equal(brain.active, 'Canter');
    brain.choose('Jump');
    const frames = Array.from({ length: 120 }, () => advance(brain, age, 1));
    assert.ok(frames.some((frame) => frame.jumpHeight > 0));
    assert.equal(frames.at(-1).jumpHeight, 0);
    assert.equal(brain.active, 'Canter');
    assert.ok(frames.at(-1).canter > 0.99);
    const resumed = (advance(brain, age, 60).angle - frames.at(-1).angle) * radius;
    assert.ok(Math.abs(resumed / run - 0.85) < 0.0001);
  }
});

test('jumping during a gallop leaves on the hind push and resumes with the forefeet', () => {
  for (const age of [0, 50, 100, maxPercent])
    for (const offset of [0, 5, 12, 17]) {
      const brain = behaviour();
      brain.choose('Run');
      advance(brain, age, 180 + offset);
      brain.choose('Jump');
      const flight = Array.from({ length: 100 }, () => advance(brain, age, 1)).filter(
        (f) => f.jumpHeight > 0,
      );
      assert.ok(flight.length > 0);
      assert.ok(Math.abs((flight[0].cycles % 1) - 0.29) < 0.04);
      assert.ok(Math.abs((flight.at(-1).cycles % 1) - 0.54) < 0.04);
      assert.equal(brain.active, 'Run');
    }
});

test('the camera orbits in metres without moving the cliffs, even on a narrow display', () => {
  const f = advance(behaviour(), 100, 1),
    world = headland({ lookout: null, seaside_rock: null });
  const summit = world.ground.geometry.attributes.position.array.slice();
  const target = new T.Vector3(0.8, 0.6, 0);
  for (const aspect of [0.65, 2.12]) {
    world.update(f, 100, target, { pitch: 0.17, yaw: 0.65, zoom: 1 }, aspect);
    const a = world.camera.position.clone();
    world.update(f, 100, target, { pitch: 0.17, yaw: 2, zoom: 1 }, aspect);
    assert.ok(a.distanceTo(world.camera.position) > 1);
    assert.deepEqual(summit, world.ground.geometry.attributes.position.array);
    assert.ok(world.camera.position.y > 0);
    const snout = target.clone().add(new T.Vector3(0.2, -0.02, 0));
    for (const zoom of [1, 1.25, 1.56, 1.95, 2.44, 3]) {
      world.update(f, 100, target, { pitch: 0.17, yaw: 0.32, zoom }, aspect);
      const ndc = snout.clone().project(world.camera);
      assert.ok(Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) < 1, `snout outside at ${aspect}, ${zoom}`);
    }
  }
});

test(
  'Pumice folds all four limbs, closes the eyes and gallops through paired contacts at every age',
  {
    skip: !existsSync('auction/review/build/pumice.js'),
  },
  async () => {
    const { rigs, shared } = await decode('pumice');
    const { raw } = rigs[2],
      length = raw.readUInt32LE(12);
    const gltf = JSON.parse(raw.subarray(20, 20 + length));
    const base = gltf.materials[0].pbrMetallicRoughness.baseColorTexture.index;
    const view = gltf.bufferViews[gltf.images[gltf.textures[base].source].bufferView];
    const offset = length + 28 + (view.byteOffset ?? 0);
    const data = execFileSync('magick', ['jpg:-', '-resize', '2048x2048!', '-depth', '8', 'rgba:-'], {
      input: raw.subarray(offset, offset + view.byteLength),
      maxBuffer: 20e6,
    });
    const actor = performer(rigs, shared, { data });
    const p = new T.Vector3();
    for (const age of [0, 25, 50, 75, 100, maxPercent]) {
      const brain = behaviour();
      const idle = advance(brain, age, 1);
      const high = actor.pose(age, idle).y;
      brain.choose('Crouch');
      const crouch = actor.pose(age, advance(brain, age, 90)).y;
      brain.choose('Lie down');
      const low = actor.pose(age, advance(brain, age, 100)).y;
      assert.ok(high > crouch && crouch > low);
      assert.ok(actor.face.surfaces.slice(0, 4).every((m) => m.visible));
      function checkJoints() {
        for (const { members, front, joints } of actor.feet) {
          const mid = front ? 2 : 1;
          for (const [point, a, b] of [
            [joints[1], members[mid - 1], members[mid]],
            [joints[2], members[mid], members.at(-1)],
          ]) {
            const first = point.clone().applyMatrix4(a.matrix);
            const second = point.clone().applyMatrix4(b.matrix);
            assert.ok(first.distanceTo(second) < 0.001, 'separated joint at ' + b.name + ' age ' + age);
          }
          for (const bone of members) {
            const size = new T.Vector3().setFromMatrixScale(bone.matrix);
            assert.ok(Math.abs(size.x - 1) < 0.05, 'limb stretching at ' + bone.name);
          }
        }
      }
      checkJoints();
      const skin = shared.mesh.geometry.attributes.position;
      let tip = 0,
        chin = Infinity;
      for (let i = 0; i < skin.count; i++) {
        if (skin.getX(i) < skin.getX(tip)) tip = i;
        if (skin.getX(i) < 0.78) continue;
        shared.mesh.getVertexPosition(i, p).applyMatrix4(shared.mesh.matrixWorld);
        chin = Math.min(chin, (p.y - bed(p.x, p.z)) / growthAt(age).scale);
      }
      shared.mesh.getVertexPosition(tip, p);
      assert.ok(p.z > 0.24 && p.x > -0.35, 'tail did not curl back');
      assert.ok(chin > -0.01 && chin < 0.035, 'jaw did not settle on the ground');
      brain.choose('Run');
      const running = advance(brain, age, 180);
      const contacts = [];
      const spine = shared.mesh.skeleton.bones.filter((b) => b.name.startsWith('spine'));
      const flex = [],
        sweep = [];
      const axes = spine.map(() => new T.Vector3());
      // Sample one complete stride, independent of age-dependent cadence.
      for (let step = 0; step < 32; step++) {
        const phase = step / 32;
        const f = { ...running, cycles: phase, ...route(phase * running.stride * growthAt(age).scale) };
        actor.pose(age, f);
        checkJoints();
        shared.mesh.getVertexPosition(tip, p);
        sweep.push(p.z);
        for (const [i, bone] of spine.entries()) axes[i].set(1, 0, 0).transformDirection(bone.matrix);
        flex.push(axes[0].z - axes[1].z);
        assert.ok(p.x < -0.74 && Math.abs(p.z) < 0.18, 'running tail should straighten');
        let planted = 0;
        for (const foot of actor.feet) {
          let gap = Infinity;
          for (const i of foot.sole) {
            shared.mesh.getVertexPosition(i, p).applyMatrix4(shared.scene.matrixWorld);
            gap = Math.min(gap, p.y - bed(p.x, p.z));
          }
          assert.ok(gap > -0.012, 'foot below ground');
          if (gap < 0.007 * growthAt(age).scale) planted |= foot.front ? 1 : 2;
        }
        contacts.push(planted);
      }
      assert.equal(contacts[6], 2, 'rear push');
      assert.equal(contacts[14], 0, 'extended suspension');
      assert.equal(contacts[22], 1, 'foreleg catch');
      assert.equal(contacts[30], 0, 'gathered suspension');
      assert.ok(!contacts.includes(3), 'front and rear pairs should land separately');
      assert.ok(
        Math.max(...flex) - Math.min(...flex) > 0.25,
        'pelvis and chest should rotate relative to each other',
      );
      assert.ok(Math.max(...sweep) - Math.min(...sweep) > 0.1, 'tail should follow the pelvis');
      const scale = growthAt(age).scale;
      brain.choose('Canter');
      const canter = advance(brain, age, 180);
      // Verify actual skinned sole contacts. The diagonal pair shares
      // the middle beat, with a distinct trailing hind and leading fore.
      for (const [phase, expected] of [
        [0.13, [2]],
        [0.43, [0, 3]],
        [0.73, [1]],
        [0.92, []],
      ]) {
        actor.pose(age, { ...canter, cycles: phase, ...route(phase * canter.stride * scale) });
        checkJoints();
        const grounded = [];
        for (const [i, foot] of actor.feet.entries()) {
          let gap = Infinity;
          for (const k of foot.sole) {
            shared.mesh.getVertexPosition(k, p).applyMatrix4(shared.scene.matrixWorld);
            gap = Math.min(gap, (p.y - bed(p.x, p.z)) / scale);
          }
          assert.ok(gap > -0.012, 'foot below ground at the canter');
          if (gap < 0.007) grounded.push(i);
        }
        assert.deepEqual(grounded, expected, 'Canter at ' + age + '%, phase ' + phase);
      }
      const standing = behaviour();
      standing.choose('Jump');
      const support = [];
      for (let i = 0; i < 43; i++) {
        const frame = standing.tick(1 / 40, scale);
        actor.pose(age, frame);
        let contact = 0;
        for (const foot of actor.feet) {
          let gap = Infinity;
          for (const k of foot.sole) {
            shared.mesh.getVertexPosition(k, p).applyMatrix4(shared.scene.matrixWorld);
            gap = Math.min(gap, (p.y - bed(p.x, p.z)) / scale);
          }
          assert.ok(gap > -0.012, 'foot below ground on jump');
          if (gap < 0.009) contact |= foot.front ? 1 : 2;
        }
        if (contact !== support.at(-1)) support.push(contact);
      }
      assert.deepEqual(support, [3, 2, 0, 1, 3], 'push through hind feet, catch with front feet');
      brain.choose('Scent');
      actor.pose(age, advance(brain, age, 18));
      assert.ok(
        actor.face.surfaces
          .slice(-3)
          .every((m) => m.visible && m.geometry.attributes.position.array.every(Number.isFinite)),
      );
    }
  },
);
