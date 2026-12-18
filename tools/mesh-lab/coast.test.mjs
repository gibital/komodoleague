import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { decode } from './surface-check.mjs';
import { growthAt, maxPercent } from './review-growth.mjs';
import { behaviour, performer } from './habitat-motion.mjs';
import { habitats } from './habitat-viewer.mjs';
import { forest, rootForest } from './root-forest.mjs';
import { inlet, tidalInlet } from './tidal-inlet.mjs';
import { headland, coast } from './headland.mjs';

const { radius, route } = coast;
const pilots = [
  ['Pumice', coast],
  ['Fresco', forest],
  ['Mosaic', inlet],
];

function advance(controller, age, count, dt = 1 / 60) {
  let state;
  for (let i = 0; i < count; i++) state = controller.tick(dt, growthAt(age).scale);
  return state;
}

test('automatic Roam canters, leaps and explores at every age in every habitat', () => {
  let seed = 87, runs = 0, canters = 0;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (const [name, { track }] of habitats) {
    assert.equal(track.name, name);
    for (const age of [0, 50, 100, maxPercent]) {
      const brain = behaviour(track, random);
      const scale = growthAt(age).scale;
      const dt = age === 0 ? 0.08 : 1 / 30;
      let lastCanter = 0, lastJump = 0, sniffed = false;
      let cantering = false, running = false, jumping = false;
      for (let i = 0; i * dt < 130; i++) {
        const pose = brain.tick(dt, scale);
        const { time, fast, canter, jumpHeight } = pose;
        const inCanter = fast > 0.9 && canter > 0.9;
        const inRun = fast > 0.9 && canter < 0.1;
        if (inCanter && !cantering) {
          const gap = time - lastCanter;
          assert.ok(lastCanter ? gap >= 15 && gap <= 30 : time <= 10, name);
          lastCanter = time;
          canters++;
        }
        if (inRun && !running) runs++;
        if (jumpHeight > 0 && !jumping) {
          const gap = time - lastJump;
          assert.ok(lastJump ? gap >= 30 && gap <= 60 : time <= 11, name);
          assert.ok(inCanter);
          lastJump = time;
        }
        sniffed ||= pose.scent > 0.7;
        jumping = jumpHeight > 0;
        cantering = inCanter;
        running = inRun;
      }
      assert.ok(sniffed && lastCanter >= 100 && lastJump >= 70, name);
      assert.equal(brain.active, 'Roam');
    }
  }
  assert.ok(runs > 0 && runs < canters / 2);
});

test('settling into idle stops ground travel as the walk fades', () => {
  const brain = behaviour(coast);
  brain.choose('Walk');
  advance(brain, 100, 120);
  brain.choose('Roam');
  const stopped = advance(brain, 100, 24);
  assert.ok(stopped.move < 0.08);
  assert.equal(advance(brain, 100, 120).angle, stopped.angle);
});

test('walking and running traverse one continuous shelf and pause holds the entire pose', () => {
  const brain = behaviour(coast);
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
    const brain = behaviour(coast);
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

for (const [name, track] of pilots)
  test(name + ' Canter holds 85% of Run speed across growth and resumes after pausing and jumping', () => {
    for (const age of [0, 25, 50, 75, 100, maxPercent]) {
      const brain = behaviour(track);
      const speed = (name) => {
        brain.choose(name);
        const start = advance(brain, age, 180);
        return (advance(brain, age, 60).angle - start.angle) * track.radius;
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
      const resumed = (advance(brain, age, 60).angle - frames.at(-1).angle) * track.radius;
      assert.ok(Math.abs(resumed / run - 0.85) < 0.0001);
    }
  });

test('jumping during a gallop leaves on the hind push and resumes with the forefeet', () => {
  for (const age of [0, 50, 100, maxPercent])
    for (const offset of [0, 5, 12, 17]) {
      const brain = behaviour(coast);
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
  const f = advance(behaviour(coast), 100, 1),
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

test('inlet and headland share moving waves with different depths and amplitudes', () => {
  const a = tidalInlet({}),
    b = headland({ lookout: null, seaside_rock: null });
  for (const [world, track] of [
    [a, inlet],
    [b, coast],
  ]) {
    const pose = behaviour(track).tick(0, 1);
    const draw = (time) =>
      world.update(
        { ...pose, time },
        100,
        new T.Vector3(0.85, 0.6, 0),
        { yaw: 0.59, pitch: 0.16, zoom: 1 },
        1.85,
      );
    const water = world.scene.children.find((m) => m.material?.map === world.water);
    const { position, color } = water.geometry.attributes;
    draw(0);
    const base = position.array.slice();
    draw(1);
    assert.ok(color.array.every(Number.isFinite));
    assert.notDeepEqual(base, position.array);
    const frozen = position.array.slice();
    draw(1);
    assert.deepEqual(position.array, frozen);
    if (track === inlet) {
      assert.equal(color.itemSize, 4);
      assert.ok(position.array.every((n, i) => i % 3 !== 1 || Math.abs(n) < 0.008));
      assert.ok(color.array.some((value, i) => i % 4 === 3 && value < 0.5));
      assert.ok(color.array.some((value, i) => i % 4 === 3 && value > 0.85));
    } else {
      assert.equal(color.itemSize, 3);
      assert.ok(position.array.some((n, i) => i % 3 === 1 && n < -1.16));
    }
    world.water.dispose();
  }
});

test('a water step emits once, stays anchored, pauses, fades, and ignores dry land', () => {
  const world = tidalInlet({});
  const { mesh, rings, update } = world.ripples;
  const feet = Array.from({ length: 4 }, () => ({ lift: 0 }));
  const spot = new T.Vector3();
  const actor = { feet, solePosition: (_, v) => v.copy(spot) };
  const draw = (time, lift, scale = 1) => {
    feet[0].lift = lift;
    update({ time, jumpHeight: 0, fast: 0, catchFront: 0 }, scale, actor);
  };
  draw(0, 0);
  assert.ok(!mesh.visible);
  draw(0.1, 0.05);
  draw(0.2, 0);
  assert.ok(mesh.visible);
  const p = mesh.geometry.attributes.position;
  const first = p.array.slice();
  draw(0.2, 0);
  assert.deepEqual(p.array, first);
  spot.copy(inlet.route(5));
  assert.ok(inlet.bed(spot.x, spot.z) > 0.007);
  draw(0.3, 0.05);
  draw(0.4, 0);
  assert.equal(rings.filter((r) => r.start >= 0).length, 1);
  assert.equal(rings[0].x, 0);
  assert.equal(rings[0].z, 0);
  assert.ok(p.getX(0) > first[0]);
  draw(1.6, 0);
  assert.ok(!mesh.visible);
  spot.set(0, 0, 0);
  draw(1.7, 0.05);
  draw(1.8, 0);
  assert.ok(mesh.visible);
  draw(1.8, 0, 0.2);
  assert.ok(!mesh.visible);
  world.water.dispose();
});

test('forest tracking clears buttresses and boulders while the animal stays in frame', () => {
  const world = rootForest({});
  const ray = new T.Raycaster();
  const view = { yaw: 2.52, pitch: 0.095, zoom: 1.02 };
  for (const age of [0, 50, 100, maxPercent]) {
    const { scale } = growthAt(age);
    for (const i of [0, 6, 23, 40, 42, 47, 53]) {
      const f = { ...behaviour(forest).tick(0, scale), ...forest.route((forest.radius * i * Math.PI) / 30) };
      const body = new T.Vector3(f.x, f.y + 0.26 * scale, f.z);
      const head = new T.Vector3(
        f.x + 0.78 * scale * Math.cos(f.angle),
        f.y + 0.43 * scale,
        f.z + 0.78 * scale * Math.sin(f.angle),
      );
      for (const aspect of [0.65, 2.12]) {
        world.update(f, age, head, view, aspect);
        for (const target of [body, head]) {
          const ndc = target.clone().project(world.camera);
          assert.ok(
            Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) < 1,
            'target outside frame at ' + age + '%, step ' + i,
          );
          const eye = world.camera.position;
          ray.set(eye, target.clone().sub(eye).normalize());
          ray.far = eye.distanceTo(target);
          assert.equal(
            ray.intersectObjects(world.solids, false).length,
            0,
            'occlusion at ' + age + '%, step ' + i,
          );
        }
      }
    }
  }
});

test('orbit, zoom and aspect ratio cannot move or resize a plant', () => {
  const world = rootForest({});
  const frame = { ...behaviour(forest).tick(0, 1), time: 1.4 };
  const head = new T.Vector3(0.78, 0.44, 0);
  world.update(frame, 100, head, { yaw: 2.52, pitch: 0.095, zoom: 1.02 }, 1.9);
  const plants = [world.ferns, world.foliage];
  const before = plants.map((mesh) => mesh.geometry.attributes.position.array.slice());
  for (const yaw of [0, 1.4, 3.2, 4.7]) {
    world.update(frame, 100, head, { yaw, pitch: 0.36, zoom: yaw < 2 ? 3 : 0.75 }, 0.65);
    for (const [i, mesh] of plants.entries()) {
      assert.ok(mesh.visible && mesh.scale.equals(new T.Vector3(1, 1, 1)));
      assert.ok(before[i].every((value, k) => value === mesh.geometry.attributes.position.array[k]));
    }
  }
});

test('fern contact responds to the height of the body and repeats without drift', () => {
  const world = rootForest({});
  const f = behaviour(forest).tick(0, 1);
  const head = new T.Vector3(0.78, 0.44, 0);
  const positions = world.ferns.geometry.attributes.position;
  const draw = (jumpHeight) =>
    world.update({ ...f, jumpHeight }, 100, head, { yaw: 2.52, pitch: 0.095, zoom: 1 }, 1.9);
  draw(0);
  const first = positions.array.slice();
  draw(1.5);
  let bent = 0;
  for (let i = 0; i < positions.count; i++) {
    if (Math.abs(positions.getY(i) - first[3 * i + 1]) < 0.01) continue;
    assert.ok(Math.abs(positions.getX(i)) < 1.8 && Math.abs(positions.getZ(i)) < 1);
    bent++;
  }
  assert.ok(bent > 20, 'no nearby fern moved');
  draw(0);
  assert.deepEqual(positions.array, first);
});

for (const [name, { track }] of habitats) {
  const { bed, route } = track;
  const slug = name.toLowerCase();
  test(
    name + ' folds all four limbs, closes the eyes and gallops through paired contacts at every age',
    {
      skip: !existsSync('auction/review/build/' + slug + '.js'),
    },
    async () => {
      const { rigs, shared } = await decode(slug);
      const { raw } = rigs[2],
        length = raw.readUInt32LE(12);
      const gltf = JSON.parse(raw.subarray(20, 20 + length));
      const base = gltf.materials[0].pbrMetallicRoughness.baseColorTexture.index;
      const view = gltf.bufferViews[gltf.images[gltf.textures[base].source].bufferView];
      const offset = length + 28 + (view.byteOffset ?? 0);
      // Avoid stalling on simultaneous multi-megabyte input and output pipes.
      const temp = mkdtempSync(join(tmpdir(), 'komodo-skin-'));
      let data;
      try {
        const path = join(temp, 'skin.jpg');
        writeFileSync(path, raw.subarray(offset, offset + view.byteLength));
        data = execFileSync('magick', [path, '-resize', '2048x2048!', '-depth', '8', 'rgba:-'], {
          maxBuffer: 20e6,
          timeout: 30000,
        });
      } finally {
        rmSync(temp, { recursive: true });
      }
      const actor = performer(rigs, shared, { data }, track);
      const p = new T.Vector3();
      for (const age of [0, 25, 50, 75, 100, maxPercent]) {
        const brain = behaviour(track);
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
          belly = Infinity,
          chin = Infinity;
        for (let i = 0; i < skin.count; i++) {
          if (skin.getX(i) < skin.getX(tip)) tip = i;
          if (skin.getX(i) > -0.075 && skin.getX(i) < 0.55 &&
              Math.abs(skin.getZ(i) - shared.alignment.center) < 0.065) {
            const joint = shared.mesh.geometry.attributes.skinIndex.getX(i);
            if (shared.mesh.skeleton.bones[joint].name.startsWith('spine')) {
              shared.mesh.getVertexPosition(i, p).applyMatrix4(shared.mesh.matrixWorld);
              belly = Math.min(belly, (p.y - bed(p.x, p.z)) / growthAt(age).scale);
            }
          }
          if (skin.getX(i) < 0.78) continue;
          shared.mesh.getVertexPosition(i, p).applyMatrix4(shared.mesh.matrixWorld);
          chin = Math.min(chin, (p.y - bed(p.x, p.z)) / growthAt(age).scale);
        }
        shared.mesh.getVertexPosition(tip, p);
        assert.ok(
          p.z - shared.alignment.center > 0.24 && p.x > -0.35,
          'tail did not curl back at ' + age + '%',
        );
        assert.ok(chin > -0.01 && chin < 0.035, 'jaw did not settle on the ground');
        assert.ok(belly > -0.012 && belly < 0.025, 'belly clearance ' + belly + ' at ' + age + '%');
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
          assert.ok(
            p.x < -0.74 && Math.abs(p.z - shared.alignment.center) < 0.18,
            'running tail should straighten',
          );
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
        const standing = behaviour(track);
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
}

test('inlet reflection follows the waterline at every bearing and restores the main pass', () => {
  const world = tidalInlet({});
  const { camera, reflection, shallows, ripples, ground } = world;
  const pose = behaviour(inlet).tick(0, 1);
  for (let i = 0; i < 12; i++) {
    const view = { yaw: (i * Math.PI) / 6, pitch: i % 2 ? 0.16 : 0.48, zoom: 1 };
    world.update(pose, 100, new T.Vector3(0.85, 0.6, 0), view, i % 2 ? 0.54 : 1.85);
    for (const p of [new T.Vector3(0, 0, 0), new T.Vector3(0.85, 0, 0.25)]) {
      const main = p.clone().project(camera);
      const reflected = p.clone().project(reflection.camera);
      assert.ok(Math.abs(main.x - reflected.x) < 1e-6 && Math.abs(main.y + reflected.y) < 1e-6);
    }
  }
  const planes = [];
  const renderer = {
    clippingPlanes: planes,
    getDrawingBufferSize: (s) => s.set(1600, 960),
    getRenderTarget() {
      return this.target;
    },
    setRenderTarget(target) {
      this.target = target;
    },
    render(scene, eye) {
      assert.equal(eye, reflection.camera);
      assert.equal(this.target.width, 640);
      assert.equal(ground.visible || shallows.visible || ripples.mesh.visible, false);
      assert.ok(this.clippingPlanes[0].distanceToPoint(new T.Vector3(0, -1, 0)) < 0);
      throw Error('interrupted draw');
    },
  };
  assert.throws(() => reflection.draw(renderer), /interrupted draw/);
  assert.equal(renderer.target, undefined);
  assert.equal(renderer.clippingPlanes, planes);
  assert.ok(ground.visible && shallows.visible && !ripples.mesh.visible);
  reflection.dispose();
  world.water.dispose();
});
