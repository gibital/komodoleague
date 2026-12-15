// Distances are metres. Local +X points along the snout. Only the actor's
// world transform travels. The camera stays in the same frame as the coast.
import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { growthAt } from './review-growth.mjs';
import { expressions } from './coast-face.mjs';
const { sin, cos, PI } = Math;
const smooth = (lo, hi, x) => T.MathUtils.smoothstep(x, lo, hi);
const mix = T.MathUtils.lerp;
const V = T.Vector3;
export const radius = 3.35;
export function bed(x, z) {
  return (
    0.092 * sin(0.88 * x + 0.43 * z) + 0.047 * sin(z * 1.76 - 0.77 * x) + 0.019 * cos(x * 2.9 + z * 1.35)
  );
}
export function route(distance) {
  const angle = distance / radius;
  const x = radius * sin(angle),
    z = radius * (1 - cos(angle));
  return { x, z, y: bed(x, z), angle };
}
export const commands = ['Roam', 'Walk', 'Run', 'Jump', 'Crouch', 'Lie down', 'Scent', 'Pause'];
export function behaviour() {
  let time = 0,
    active = 'Roam',
    previous = 'Roam',
    since = 0,
    travel = 0,
    cycles = 0,
    move = 0,
    fast = 0,
    low = 0,
    rest = 0;
  let jump = 0,
    duration = 0,
    apex = 0,
    push = 0,
    tongue = 0;
  function choose(action) {
    if (!commands.includes(action)) throw Error('Unknown action');
    if (action === 'Scent') {
      tongue = 0.88;
      return;
    }
    if (action === 'Jump') {
      if (!jump) jump = 0.0001;
      return;
    }
    if (action === 'Pause') previous = active;
    if (active !== action && active !== 'Pause' && action !== 'Pause') since = time;
    active = action;
  }
  function tick(dt, scale) {
    if (active === 'Pause') dt = 0;
    time += dt;
    const t = (time - since) % 31;
    const action =
      active === 'Roam'
        ? t < 4
          ? 'Idle'
          : t < 12
            ? 'Walk'
            : t < 15
              ? 'Crouch'
              : t < 18
                ? 'Run'
                : t < 24
                  ? 'Walk'
                  : t < 29
                    ? 'Lie down'
                    : 'Idle'
        : active;
    const moving = action === 'Walk' || action === 'Run';

    // Young animals clear more of their body length. A heavy adult drives
    // forward in a low bound, with the forefeet releasing before the hips.
    if (jump && !duration) {
      const adult = smooth(0.22, 1.32, scale);
      apex = 1.25 * scale * mix(0.23, 0.066, adult);
      duration = 2 * Math.sqrt((2 * apex) / 9.81);
      push = scale * mix(0.49, 0.36, adult) * (1 - 0.83 * fast);
    }
    const takeoff = 0.38;
    const previousJump = jump;
    if (jump) {
      jump += dt;
      if (jump > takeoff + duration + 0.48) {
        jump = 0;
        duration = 0;
      }
    }
    const flight = duration ? T.MathUtils.clamp((jump - takeoff) / duration, 0, 1) : 0;
    const airborne = sin(PI * flight);
    const launch = smooth(takeoff - 0.16, takeoff, jump);
    const landed = jump - takeoff - duration;
    const bound = launch * (1 - smooth(0, 0.23, landed));
    const compress =
      smooth(0, 0.2, jump) * (1 - launch) +
      0.82 * smooth(-0.03, 0.115, landed) * (1 - smooth(0.115, 0.43, landed));

    // Integrate a trapezoidal speed profile. Forward velocity stays constant
    // in flight, including when rendering at a low frame rate.
    function displacement(t) {
      const ramp = 0.12;
      const x = t - takeoff;
      const up = T.MathUtils.clamp(x + ramp, 0, ramp);
      const down = T.MathUtils.clamp(x - duration, 0, ramp);
      const distance =
        (up * up) / (2 * ramp) + T.MathUtils.clamp(x, 0, duration) + down * (1 - down / (2 * ramp));
      return (distance * push) / (duration + ramp);
    }
    const relax = (a, b, k) => mix(a, b, 1 - Math.exp(-dt * k));
    rest = relax(
      rest,
      Number(action === 'Lie down' && !jump),
      jump ? 13 : action === 'Lie down' ? 2.55 : 4.6,
    );
    low = relax(low, Number(action === 'Crouch' && !jump), jump ? 13 : 6);
    move = relax(move, Number(moving && rest < 0.35), 7);
    fast = relax(fast, Number(action === 'Run' && move > 0.45), 5);
    const stride = 0.16 + 0.205 * move + 0.6 * fast;
    const pace = (0.92 + 1.18 * fast) * Math.pow(1 / scale, 0.19);
    const step = dt * pace * move;
    cycles += step;
    travel += scale * step * stride + (duration ? displacement(jump) - displacement(previousJump) : 0);
    const jumpHeight = 4 * flight * (1 - flight) * apex;
    const blinkTime = time % 8.27;
    const blink = Math.max(
      ...[2.1, 6.71].map(
        (t) => smooth(t, t + 0.085, blinkTime) * (1 - smooth(t + 0.12, t + 0.27, blinkTime)),
      ),
    );
    tongue = Math.max(0, tongue - dt);
    const flick = (t) => smooth(0, 0.24, t) * (1 - smooth(0.57, 0.85, t)) * (0.91 + 0.09 * sin(28 * t));
    const scent = Math.max(flick(0.88 - tongue), flick((time + 4.8) % 7.35) * (1 - rest) * (1 - fast));
    const state = {
      ...route(travel),
      time,
      cycles,
      move,
      fast,
      low,
      rest,
      stride,
      airborne,
      compress,
      jumpHeight,
      bound,
      reach: bound * (2 * smooth(0, 0.68, flight) - 1),
      tilt: bound * (0.16 - 0.31 * smooth(0, 1, flight)),
      blink: Math.max(blink, smooth(0.78, 0.98, rest)),
      scent,
    };

    return state;
  }
  return {
    choose,
    tick,
    get active() {
      return active;
    },
    resume() {
      if (active === 'Pause') active = previous;
    },
  };
}

// The fitted skin uses independent world-space bone deltas. Add corrections
// AFTER sampling, never to a source rig or to the previous frame.
export function performer(rigs, shared, texture) {
  const { scene, mesh, alignment } = shared;
  const bones = mesh.skeleton.bones;
  const { position, skinIndex } = mesh.geometry.attributes;
  const tools = rigs.map((r) => {
    const action = (name) => r.mixer.clipAction(r.animations.find((a) => a.name === name)).play();
    return [action('Idle'), action('Walk')];
  });
  scene.position.set(0, 0, 0);
  scene.rotation.set(0, 0, 0);
  scene.scale.setScalar(1);
  for (const { scene } of rigs) scene.updateMatrixWorld(true);
  shared.pose(100, 'Idle', 0);
  const face = expressions(shared, rigs[2], texture);
  const p = new V(),
    matrix = new T.Matrix4();
  const temp = new V();
  const feet = Array.from({ length: 4 }, (_, i) => {
    const front = i < 2,
      side = i % 2 ? 'R' : 'L';
    const members = bones.filter(
      (b) => b.name.startsWith(front ? 'front' : 'rear') && b.name.includes(side + '_'),
    );
    const sole = [];
    for (let j = 0; j < position.count; j++) {
      if (position.getY(j) < 0.055 && members.includes(bones[skinIndex.getX(j)])) sole.push(j);
    }
    if (!sole.length) throw Error('No foot contact samples');
    // Anchor the stride to the center of the sole, not the tip of one claw.
    const center = new V();
    for (const i of sole) center.add(temp.fromBufferAttribute(position, i));
    center.divideScalar(sole.length);
    // Recover each joint from the ring of vertices shared by neighbouring
    // bones. These vertices move with the growth slider, including the
    // longer, wider juvenile forefoot.
    const rings = [[], [], []];
    const weight = mesh.geometry.attributes.skinWeight;
    const upper = front ? 1 : 0;
    for (let j = 0; j < position.count; j++) {
      if (weight.getY(j) < 0.18) continue;
      const a = members.indexOf(bones[skinIndex.getX(j)]);
      const b = members.indexOf(bones[skinIndex.getY(j)]);
      const low = Math.min(a, b),
        high = Math.max(a, b);
      if (low === -1 && high === upper) rings[0].push(j);
      if (low === upper && high === upper + 1) rings[1].push(j);
      if (low === upper + 1 && high > upper + 1) rings[2].push(j);
    }
    if (rings.some((ring) => !ring.length)) throw Error('Unable to locate limb joints');
    return { members, sole, center, front, rings, sign: i % 2 ? 1 : -1 };
  });
  const tailBones = bones.filter((b) => b.name.startsWith('tail'));
  const tailSamples = tailBones.map(() => []);
  const muzzle = [],
    jaw = [];
  const belly = [],
    chin = [],
    tail = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      z = position.getZ(i) - alignment.center;
    if (x > 0.71) {
      chin.push(i);
      (x > 0.855 ? muzzle : jaw).push(i);
    }
    const segment = tailBones.indexOf(bones[skinIndex.getX(i)]);
    if (segment >= 0) tailSamples[segment].push(i);
    if (x < -0.125 && position.getY(i) < 0.21) tail.push(i);
    if (Math.abs(z) < 0.065 && x > -0.075 && x < 0.55 && position.getY(i) < 0.24) belly.push(i);
  }
  function change(b, x, y, z, angle = 0, cx = 0, cy = 0) {
    const m = matrix.makeRotationZ(angle);
    m.setPosition(
      x + cx * (1 - cos(angle)) + cy * sin(angle),
      y + cy * (1 - cos(angle)) - cx * sin(angle),
      z,
    );
    b.matrix.premultiply(m);
    if (b.matrixAutoUpdate) b.matrix.decompose(b.position, b.quaternion, b.scale);
  }
  // World-space deltas are independent on the shared skin. Rotate each
  // successive tail section about the same joint as its neighbour.
  const pivots = tailBones.map((bone) => {
    const adult = rigs[2].mesh.skeleton;
    return new V().setFromMatrixPosition(
      adult.boneInverses[adult.bones.findIndex((b) => b.name === bone.name)].clone().invert(),
    );
  });
  const headings = pivots.map((pivot, i) => {
    const direction =
      i + 1 < pivots.length ? pivots[i + 1].clone().sub(pivot) : pivot.clone().sub(pivots[i - 1]);
    return Math.atan2(direction.z, -direction.x);
  });
  // The five rigid tail sections have narrow weight seams. Broaden these
  // only during a curl. Leave the hip transition and ordinary gait intact.
  const weights = mesh.geometry.attributes.skinWeight;
  const segments = tailBones.map((b) => bones.indexOf(b));
  const centers = tailSamples.map(
    (samples) => samples.reduce((acc, i) => acc + position.getX(i), 0) / samples.length,
  );
  const bends = [];
  for (const samples of tailSamples)
    for (const i of samples) {
      const x = position.getX(i);
      if (x >= centers[0] || x < centers.at(-1)) continue;
      const left = centers.findIndex((c) => c <= x);
      if (left < 1) continue;
      const t = (x - centers[left - 1]) / (centers[left] - centers[left - 1]);
      const original = [0, 1, 2, 3].map((k) => weights.getComponent(i, k));
      const indices = [0, 1, 2, 3].map((k) => skinIndex.getComponent(i, k));
      if (indices.some((k, j) => original[j] > 0 && !segments.includes(k))) continue;
      const desired = new Map([
        [segments[left - 1], 1 - t],
        [segments[left], t],
      ]);
      // Cubic B-spline support avoids straight sections and pointed bends.
      const u = 1 - t;
      const extra = [u ** 3 / 6, t ** 3 / 6];
      if (left > 1) {
        desired.set(segments[left - 2], extra[0]);
        desired.set(segments[left - 1], u - 2 * extra[0]);
        desired.set(segments[left], t + extra[0]);
      }
      if (left + 1 < segments.length) {
        desired.set(segments[left + 1], extra[1]);
        desired.set(segments[left], desired.get(segments[left]) - 2 * extra[1]);
        desired.set(segments[left - 1], desired.get(segments[left - 1]) + extra[1]);
      }
      for (let j = 0; j < 4; j++) if (original[j] > 0 && !desired.has(indices[j])) desired.set(indices[j], 0);
      if (desired.size > 4) continue;
      const base = [0, 0, 0, 0],
        target = [0, 0, 0, 0],
        slots = [...desired.keys()];
      for (let j = 0; j < 4; j++) if (original[j] > 0) base[slots.indexOf(indices[j])] += original[j];
      for (const [k, w] of desired) target[slots.indexOf(k)] = w;
      skinIndex.setXYZW(i, slots[0], slots[1], slots[2] ?? 0, slots[3] ?? 0);
      weights.setXYZW(i, ...base);
      bends.push({ i, base, target });
    }
  skinIndex.needsUpdate = weights.needsUpdate = true;
  let lastCurl = 0;
  const spin = new T.Matrix4(),
    arc = new T.Matrix4(),
    rotation = new T.Quaternion();
  const neutral = new T.Quaternion(),
    unit = new V(1, 1, 1);
  function swivel(b, angle, cx, cz) {
    const m = spin.makeRotationY(angle);
    m.setPosition(cx * (1 - cos(angle)) - cz * sin(angle), 0, cz * (1 - cos(angle)) + cx * sin(angle));
    b.matrix.premultiply(m);
    if (b.matrixAutoUpdate) b.matrix.decompose(b.position, b.quaternion, b.scale);
  }
  function tailPose(curl, run, bound) {
    const weight = Math.min(1, curl + run + bound);
    const blend = smooth(0, 0.8, curl);
    if (lastCurl !== blend) {
      for (const { i, base, target } of bends)
        for (let k = 0; k < 4; k++) weights.setComponent(i, k, mix(base[k], target[k], blend));
      weights.needsUpdate = true;
      lastCurl = blend;
    }
    if (!weight) return;
    arc.identity();
    for (const [i, b] of tailBones.entries()) {
      const pivot = pivots[i];
      // Remove idle tail sway before applying the bend, keeping rigid
      // transforms so the tapered sections retain their length and volume.
      b.matrix.decompose(temp, rotation, unit);
      rotation.slerp(neutral, weight);
      temp.multiplyScalar(1 - weight);
      b.matrix.compose(temp, rotation, unit);
      const turn = [0.32, 1.16, 2.14, 2.84, 3.31][i] * curl - headings[i] * weight;
      const joint = temp;
      // Smoothed sections meet between their skin centroids.
      const x = i ? mix(pivot.x, (centers[i - 1] + centers[i]) * 0.5, blend) : pivot.x;
      joint.set(x, pivot.y, pivot.z).applyMatrix4(arc);
      arc.makeRotationY(turn);
      arc.setPosition(
        joint.x - x * cos(turn) - pivot.z * sin(turn),
        0,
        joint.z + x * sin(turn) - pivot.z * cos(turn),
      );
      b.matrix.premultiply(arc);
      if (b.matrixAutoUpdate) b.matrix.decompose(b.position, b.quaternion, b.scale);
    }
  }
  let frame, scale;
  const height = (x, z) => scale * (slope * x + bank * z);
  let slope = 0,
    bank = 0;
  function ground(x, z) {
    const c = cos(frame.angle),
      s = sin(frame.angle);
    return (
      (bed(frame.x + scale * (x * c - z * s), frame.z + scale * (x * s + z * c)) - frame.y - height(x, z)) /
      scale
    );
  }
  function minClearance(indices) {
    let y = Infinity;
    for (const index of indices) {
      mesh.getVertexPosition(index, temp);
      y = Math.min(y, temp.y - ground(temp.x, temp.z - alignment.center));
    }
    return y;
  }
  // Map a bind-space joint to a target and blend in joint space. Sharing
  // an elbow pivot prevents the skin folding over an independently moved paw.
  function link(b, start, end, target, next, amount) {
    const q = new T.Quaternion().setFromUnitVectors(
      end.clone().sub(start).normalize(),
      next.clone().sub(target).normalize(),
    );
    const from = start.clone().applyMatrix4(b.matrix);
    const to = from.lerp(target, amount);
    b.matrix.decompose(temp, rotation, unit);
    rotation.slerp(q, amount);
    // Share small residual differences over the length of the limb.
    unit.setScalar(mix(1, next.distanceTo(target) / end.distanceTo(start), amount));
    to.sub(temp.copy(start).multiply(unit).applyQuaternion(rotation));
    b.matrix.compose(to, rotation, unit);
    if (b.matrixAutoUpdate) b.matrix.decompose(b.position, b.quaternion, b.scale);
  }
  function limbPose(foot, amount, drop, reach, sideways, pitch, active) {
    const { members, rings, sign, front } = foot;
    if (foot.version !== position.version) {
      foot.joints = rings.map((indices) => {
        const center = new V();
        for (const i of indices) center.add(temp.fromBufferAttribute(position, i));
        return center.divideScalar(indices.length);
      });
      foot.version = position.version;
    }
    const [root, hinge, ankle] = foot.joints;
    const upper = root.distanceTo(hinge),
      lower = hinge.distanceTo(ankle);
    const base = root.clone();
    const floor = ground(base.x, base.z);
    base.y -= drop + (front ? 0.018 : 0);
    // Fold the knee forward and out, then bring the heel back underneath.
    // Keep the whole foot and all digits on the ankle's transform.
    const limb = front
      ? new V(-0.086, 0.082 + floor - base.y, sign * 0.112)
      : new V(0.078, 0.084 + floor - base.y, sign * 0.098);
    const joint = base.clone().add(limb.setLength(upper));
    const end = joint
      .clone()
      .add(
        front ? new V(sign > 0 ? 0.114 : 0.132, -0.062, sign * 0.051) : new V(-0.116, -0.05, sign * 0.043),
      );
    end.y = ground(end.x, end.z) + ankle.y;
    end.sub(joint).setLength(lower).add(joint);
    if (active > 0) {
      const start = root.clone();
      start.x += reach * (front ? 0.34 : 0.24);
      start.y += (front ? 0.25 : -0.23) * pitch - drop;
      const target = ankle.clone();
      target.x += reach;
      target.z += sideways;
      target.y +=
        foot.lift +
        ground(target.x, target.z) +
        frame.bound * (front ? 0.065 * frame.airborne + 0.036 * (1 - frame.reach) : 0.038 * frame.airborne);
      const axis = target.clone().sub(start);
      const distance = Math.max(axis.length(), 0.001);
      const d = T.MathUtils.clamp(distance, Math.abs(upper - lower) + 0.01, 0.983 * (upper + lower));
      axis.normalize();
      start.addScaledVector(axis, distance - d);
      const pole = new V(front ? -0.73 : 1.05, 0, sign);
      pole.addScaledVector(axis, -axis.dot(pole)).normalize();
      const along = (d * d + upper * upper - lower * lower) / (2 * d);
      const bend = Math.sqrt(Math.max(0.0001, upper * upper - along * along));
      const pivot = start.clone().addScaledVector(axis, along).addScaledVector(pole, bend);
      base.lerp(start, active);
      joint.lerp(pivot, active);
      end.lerp(target, active);
    }
    const forward = ankle.clone().add(new V(1, 0, 0));
    const turn = sign * (front ? 0.12 : mix(0.42, 0.12, active));
    const tips = end.clone().add(new V(cos(turn), 0, sin(turn)));
    const mid = front ? 2 : 1;
    for (const [i, b] of members.entries()) {
      if (i < mid) link(b, root, hinge, base, joint, amount);
      else if (i === mid) link(b, hinge, ankle, joint, end, amount);
      else link(b, ankle, forward, end, tips, amount);
    }
  }
  function pose(percent, f) {
    frame = f;
    scale = growthAt(percent).scale;
    const ahead = route(f.angle * radius + 0.32 * scale);
    const behind = route(f.angle * radius - 0.32 * scale);
    slope = (ahead.y - behind.y) / (0.64 * scale);
    bank =
      (bed(f.x - 0.22 * scale * sin(f.angle), f.z + 0.22 * scale * cos(f.angle)) -
        bed(f.x + 0.22 * scale * sin(f.angle), f.z - 0.22 * scale * cos(f.angle))) /
      (0.44 * scale);
    scene.position.set(0, 0, 0);
    scene.rotation.set(0, 0, 0);
    scene.scale.setScalar(1);
    const settle = smooth(0.24, 0.98, f.rest);
    const curl = smooth(0.36, 1, f.rest) * (1.11 - 0.17 * smooth(0.21, 1.75, scale));
    const run = f.fast * (1 - f.bound);
    // Two staggered pushes, a stretched suspension, two catches, then
    // a gathered suspension. The trunk rocks as weight crosses the hips.
    const beat = 2 * PI * (f.cycles - 0.185);
    const load = 0.5 + 0.5 * cos(2 * beat);
    const gait = f.move * (1 - f.fast) * (1 - f.bound);
    for (const [idle, walk] of tools) {
      idle.setEffectiveWeight(1 - gait);
      walk.setEffectiveWeight(gait);
      idle.setEffectiveTimeScale(f.time);
      walk.setEffectiveTimeScale(2 * f.cycles);
    }
    // AnimationMixer.setTime(1) resets the clip clocks and advances each
    // through its own time scale. This keeps idle breathing independent.
    shared.pose(percent, f.move > 0.001 ? 'Walk' : 'Idle', 1);
    const sink = Math.min(1, 0.55 * f.low + f.rest + 0.6 * f.compress + (0.09 + 0.29 * load) * run);
    const drop = Math.max(0, minClearance(belly) - 0.006) * sink - 0.035 * run * (1 - load);
    const pitch = f.tilt + (0.12 * cos(beat - 0.36) - 0.037) * run - 0.088 * settle;
    tailPose(curl, run, f.bound);
    for (const b of bones) {
      const name = b.name;
      if (name.startsWith('spine')) change(b, 0, -drop, 0, pitch, 0.23, 0.26);
      else if (name.startsWith('head')) {
        const bend = Number(name.slice(-1)) === 1 ? 0.53 : 1;
        change(
          b,
          0,
          -drop + 0.28 * pitch,
          0,
          pitch * (1 - 0.56 * run * bend) - bend * (0.16 * f.low + 0.335 * settle + 0.05 * f.fast),
          0.51,
          0.31,
        );
        if (settle) swivel(b, -0.48 * settle * bend, 0.49, alignment.center);
      } else if (name.startsWith('tail')) {
        const part = Number(name.slice(-1));
        const w = [0, 0.86, 0.29, 0.12, 0.05, 0.01][part];
        change(b, 0, -drop * w - 0.21 * pitch * w, 0, 0.105 * sink * w, -0.15, 0.2);
      }
    }
    for (const [i, foot] of feet.entries()) {
      const { members, front, sign, center, sole } = foot;
      // Blend foot paths, not phase offsets, as one pair changes lead.
      const walk = (f.cycles + (i % 2) * 0.5 + (front ? 0.03 : 0.28)) % 1;
      const walkReach = 0.625 - walk - (1 - smooth(0, 0.25, walk));
      const walkLift = walk < 0.25 ? sin(4 * PI * walk) ** 2 : 0;
      const stance = 0.28,
        recovery = 1 - stance;
      const contact = (front ? 0.5 : 0) + (i % 2) * 0.09;
      const phase = (f.cycles + 1 - contact) % 1;
      const sweep = Math.max(0, (phase - stance) / recovery);
      const gallopReach = stance / 2 - phase + smooth(0, 1, sweep);
      const winding = mix(walkReach, gallopReach, f.fast);
      // Gather the limbs promptly at toe-off so the two brief suspension
      // phases are visible even at a mobile frame rate.
      const arc = sin(PI * sweep) ** 2;
      const swing = mix(walkLift, arc * (1 + 1.9 * (1 - arc) ** 2), f.fast);
      const planted = f.move * (1 - f.bound);
      foot.lift = (0.045 + 0.074 * f.fast) * swing * planted;
      // A planted foot moves backwards by exactly one stride per cycle.
      // The inner and outer legs travel different distances on a bend.
      const turn = (winding * f.stride * scale) / radius;
      const localRadius = radius / scale - center.z;
      const anchorX = center.x * cos(turn) + localRadius * sin(turn);
      const anchorZ = center.z + center.x * sin(turn) + localRadius * (1 - cos(turn));
      p.set(0, 0, 0);
      for (let k = 0; k < sole.length; k += 12) p.add(mesh.getVertexPosition(sole[k], temp));
      p.divideScalar(Math.ceil(sole.length / 12));
      // The full gallop solves from the shared rest shape. Remove the
      // source clip's residual sway from the planted foot target.
      const reach =
        (anchorX - mix(p.x, center.x, f.fast)) * planted +
        (front ? 0.073 + 0.112 * f.reach : -0.135 + 0.048 * f.reach) * f.bound -
        (front ? 0 : 0.1) * settle;
      const sideways =
        (anchorZ - mix(p.z, center.z, f.fast)) * planted +
        sign * ((front ? 0.036 : 0.112) * run * swing + (front ? 0.04 : 0.022) * settle);
      const lift = foot.lift;
      for (const b of members) {
        const leg = b.name.includes('Leg');
        const joint = Number(b.name.slice(-1));
        const upper = leg && joint <= (front ? 2 : 1);
        const mid = leg && joint === (front ? 3 : 2);
        const tucked = (front ? -1 : 1) * 0.069 * sink;
        const x = upper ? reach * 0.27 : mid ? reach * 0.81 + tucked : reach - tucked * 0.55;
        const y = upper ? -drop * 0.87 : mid ? -drop * 0.24 + lift * 0.7 : lift;
        const z = sign * (mid ? 0.089 : upper ? 0.026 : 0.058) * sink + sideways * (upper ? 0.15 : 0.99);
        change(
          b,
          x,
          y +
            f.airborne * (upper ? 0 : front ? 0.085 : 0.038) +
            pitch * (front ? 0.25 : -0.23) * (upper ? 1 : f.bound),
          z,
          mid ? (front ? -0.26 : 0.26) * sink + 2.4 * reach * (run + f.bound) : 0,
          front ? 0.5 : 0,
          0.05,
        );
      }
      const active = Math.max(f.fast, f.bound, f.compress);
      const weight = Math.max(smooth(0.01, 0.95, f.rest), active);
      if (weight > 0.001) limbPose(foot, weight, drop, reach, sideways, pitch, active / weight);
    }
    scene.updateMatrixWorld(true);
    if (settle) {
      // Let the mandible rest along the local incline, instead of pointing
      // the snout into the rock. The throat follows part of the skull motion.
      const level = T.MathUtils.clamp((minClearance(jaw) - minClearance(muzzle)) / 0.12, -0.37, 0.47);
      for (const b of bones)
        if (b.name.startsWith('head') && !b.name.endsWith('01'))
          change(b, 0, 0, 0, level * settle, 0.82, 0.15);
      scene.updateMatrixWorld(true);
      const dy = (0.003 - minClearance(chin)) * settle;
      for (const b of bones)
        if (b.name.startsWith('head')) change(b, 0, dy * (b.name.endsWith('01') ? 0.64 : 1), 0);
      scene.updateMatrixWorld(true);
    }
    const chinClearance = minClearance(chin);
    if (chinClearance < 0.008)
      for (const b of bones) if (b.name.startsWith('head')) change(b, 0, 0.008 - chinClearance, 0);
    if (settle || run || f.bound) {
      for (const [i, b] of tailBones.entries()) {
        const weight = Math.min(1, settle + run + f.bound);
        const target = 0.004 + [0.1, 0.075, 0.067, 0.086, 0.115][i] * run;
        change(b, 0, (target - minClearance(tailSamples[i])) * weight * (i === 0 ? 0.42 : 1), 0);
      }
      scene.updateMatrixWorld(true);
    }
    const tailClearance = minClearance(tail);
    for (const b of bones)
      if (b.name.startsWith('tail') && tailClearance < 0.002)
        change(b, 0, (0.002 - tailClearance) * (b.name.endsWith('01') ? 0.21 : 1.08), 0);
    for (const { members, sole, front, lift } of feet) {
      const gap = minClearance(sole);
      const dy = (1 - f.airborne) * (0.001 - gap + lift);
      for (const b of members) {
        const n = Number(b.name.slice(-1));
        const factor =
          b.name.includes('Leg') && n < (front ? 3 : 2)
            ? 0.1 + 0.9 * Math.max(settle, f.fast, f.bound, f.compress)
            : 1;
        change(b, 0, dy * factor, 0);
      }
    }
    scene.updateMatrixWorld(true);
    const head = face.update(f);
    // One parent transform for the skeleton, skin and facial geometry.
    scene.rotation.set(-Math.atan(bank), -f.angle, Math.atan(slope), 'YZX');
    scene.scale.setScalar(scale);
    scene.position.set(f.x, f.y + f.jumpHeight, f.z);
    p.set(0, 0, -alignment.center * scale).applyQuaternion(scene.quaternion);
    scene.position.add(p);
    scene.updateMatrixWorld(true);
    return head.applyMatrix4(scene.matrixWorld);
  }
  return { pose, face, feet };
}
