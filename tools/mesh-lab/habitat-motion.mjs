// Distances are metres. Local +X points along the snout. Only the actor's
// world transform travels. The camera stays in the same frame as the habitat.
import * as T from '../../mobile/node_modules/three/build/three.module.js';
import { growthAt } from './review-growth.mjs';
import { expressions } from './habitat-face.mjs';
const { sin, cos, PI } = Math;
const smooth = (lo, hi, x) => T.MathUtils.smoothstep(x, lo, hi);
const mix = T.MathUtils.lerp;
const V = T.Vector3;
export const commands = ['Roam', 'Walk', 'Canter', 'Run', 'Jump', 'Crouch', 'Lie down', 'Scent', 'Pause'];
// In limb order FL, FR, RL, RR. The right forefoot leads on the inside
// of the circuit. The middle beat is shared by the opposite diagonal.
const canterContact = [0.245, 0.49, 0, 0.245];
const canterStance = [0.36, 0.35, 0.37, 0.36];
// Ground speed = stride length × cadence. Keep the three-beat timing and
// lengthen the stride a little so Canter doesn't have to outstep Run.
const runStride = 0.965;
const runCadence = 2.1;
const canterStride = 0.88;
const canterCadence = (0.85 * runStride * runCadence) / canterStride;
const cadence = (fast, canter) => mix(0.92, mix(runCadence, canterCadence, canter), fast);

// Plan one outing at a time in animation seconds. Temperament persists across
// visits, while the timing and choice of breaks vary independently of frame rate.
function roamPlan(name, random, cue) {
  let hash = 2166136261;
  for (const letter of name) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  const energy = (hash >>> 0) / 2 ** 32;
  const steps = [];
  let end = 0, leap = true;
  function add(action, seconds, event, delay = 0) {
    steps.push({ action, end: end + seconds, event, at: end + delay });
    end += seconds;
  }
  add('Idle', 2.7 + random() * 0.6);
  add('Walk', 2.6 + random() * 3, 'Scent', 1.25);
  function outing() {
    // Every other canter includes a leap. Leave room for the gait to settle
    // before the hind-foot push and for the forefeet to catch the landing.
    const interval = 16 + 3 * (1 - energy) + random() * 10;
    const start = end;
    add('Canter', 3.7 + random() * 1.1, leap ? 'Jump' : null, 1.1 + random() * 0.5);
    leap = !leap;
    if (random() < 0.12 + 0.24 * energy) add('Run', 1.5 + random());
    const pause = random();
    const rest = pause < 0.42 - 0.2 * energy ? 'Lie down' : pause < 0.64 ? 'Crouch' : 'Idle';
    const seconds = (rest === 'Lie down' ? 3.4 : 1.3) + random() * 1.5;
    const walk = interval - (end - start) - seconds;
    const coolDown = walk * (0.37 + random() * 0.12);
    add('Walk', coolDown, random() < 0.55 ? 'Scent' : null, coolDown * 0.5);
    add(rest, seconds);
    add('Walk', walk - coolDown, 'Scent', (walk - coolDown) * (0.35 + random() * 0.2));
  }
  return (elapsed) => {
    while (elapsed >= steps[0].end) {
      steps.shift();
      if (!steps.length) outing();
    }
    const step = steps[0];
    if (step.event && elapsed >= step.at) {
      cue(step.event);
      step.event = null;
    }
    return step.action;
  };
}

export function behaviour({ route, name = '' }, random = Math.random) {
  let time = 0,
    active = 'Roam',
    previous = 'Roam',
    since = 0,
    travel = 0,
    cycles = 0,
    move = 0,
    fast = 0,
    canter = 0,
    low = 0,
    rest = 0;
  let jump = 0,
    duration = 0,
    takeoff = 0.38,
    apex = 0,
    push = 0,
    tongue = 0;
  let roam = roamPlan(name, random, choose);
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
    if (action === 'Pause' && active !== 'Pause') previous = active;
    if (action === 'Roam' && (active === 'Pause' ? previous : active) !== 'Roam') {
      since = time;
      roam = roamPlan(name, random, choose);
    }
    active = action;
  }
  function tick(dt, scale) {
    if (active === 'Pause') dt = 0;
    time += dt;
    const action = active === 'Roam' ? roam(time - since) : active;
    const running = action === 'Run' || action === 'Canter';
    const moving = action === 'Walk' || running;

    const cadenceScale = Math.pow(1 / scale, 0.19);
    // Young animals clear more of their body length. A heavy adult drives
    // forward in a low bound, with the forefeet releasing before the hips.
    if (jump && !duration) {
      // During a gallop leave the ground off the next hind-foot push.
      // A standing jump has a longer, deliberate wind-up.
      const pace = cadence(fast, canter) * cadenceScale;
      takeoff = fast > 0.92 ? 0.155 + ((1.29 - ((cycles + 0.155 * pace) % 1)) % 1) / pace : 0.38;
      const adult = smooth(0.22, 1.32, scale);
      apex = 1.25 * scale * mix(0.23, 0.066, adult);
      duration = 2 * Math.sqrt((2 * apex) / 9.81);
      push = scale * mix(0.49, 0.36, adult) * (1 - 0.83 * fast);
    }
    const preparation = Math.min(0.2, takeoff * 0.5);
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
    const launch = smooth(takeoff - preparation, takeoff, jump);
    const landed = jump - takeoff - duration;
    const bound = launch * (1 - smooth(0.04, 0.27, landed));
    const load = smooth(takeoff - 2 * preparation, takeoff - preparation, jump) * (1 - launch);
    const catchFront = smooth(-0.025, 0.085, landed) * (1 - smooth(0.085, 0.36, landed));
    const catchRear = smooth(0.035, 0.15, landed) * (1 - smooth(0.15, 0.42, landed));
    const compress = load + 0.46 * (catchFront + catchRear);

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
    // Keep the current footfall pattern through deceleration. Only blend
    // leads when switching between the two running gaits.
    if (running) canter = relax(canter, Number(action === 'Canter'), 7);
    fast = relax(fast, Number(running && move > 0.45), 5);
    const stride = mix(0.16, 0.365, move) + (mix(runStride, canterStride, canter) - 0.365) * fast;
    const pace = cadence(fast, canter) * cadenceScale;
    const step = dt * pace * move;
    // Advance from rear drive to front catch in flight. Keep forward speed
    // independent of the leg clock so neither pair runs in midair.
    const inAir = duration
      ? T.MathUtils.clamp(jump - takeoff, 0, duration) -
        T.MathUtils.clamp(previousJump - takeoff, 0, duration)
      : 0;
    cycles += step + (duration ? inAir * (0.25 / duration - pace) * fast : 0);
    // The feet blend toward the planted targets by "move". Match ground
    // travel to that reach and end the exponential coast at rest.
    const contact = move < 0.08 ? 0 : move;
    travel += scale * step * stride * contact + (duration ? displacement(jump) - displacement(previousJump) : 0);
    const jumpHeight = 4 * flight * (1 - flight) * apex;
    const blinkTime = time % 8.27;
    const blink = Math.max(
      ...[2.1, 6.71].map(
        (t) => smooth(t, t + 0.085, blinkTime) * (1 - smooth(t + 0.12, t + 0.27, blinkTime)),
      ),
    );
    tongue = Math.max(0, tongue - dt);
    const flick = (t) => smooth(0, 0.24, t) * (1 - smooth(0.57, 0.85, t)) * (0.91 + 0.09 * sin(28 * t));
    const scent = flick(0.88 - tongue);
    const state = {
      ...route(travel),
      time,
      cycles,
      move,
      fast,
      canter,
      low,
      rest,
      stride,
      airborne,
      compress,
      jumpHeight,
      bound,
      load,
      catchFront,
      catchRear,
      flight,
      launch,
      // Relative to the hind push and the first forefoot contact.
      sincePush: jump ? jump - takeoff : -1,
      sinceCatch: jump ? landed : -1,
      // The front feet land ahead of the chest and hold their ground while
      // the body travels over them. The rear feet anchor through propulsion.
      pushDistance: duration ? displacement(Math.min(jump, takeoff)) / scale : 0,
      catchDistance: duration ? (displacement(jump) - push) / scale : 0,
      tilt: bound * (0.18 - 0.33 * smooth(0, 1, flight)),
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
export function performer(rigs, shared, texture, { bed, radius, route }) {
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
    // Long front toes can reach under the jaw. Only skull-weighted vertices measure jaw clearance.
    if (x > 0.71 && bones[skinIndex.getX(i)].name.startsWith('head')) {
      chin.push(i);
      (x > 0.855 ? muzzle : jaw).push(i);
    }
    const segment = tailBones.indexOf(bones[skinIndex.getX(i)]);
    if (segment >= 0) tailSamples[segment].push(i);
    if (x < -0.125 && position.getY(i) < 0.21) tail.push(i);
    // Folded hind toes can cross the centreline. Only the torso can
    // determine how far the chest and abdomen still need to descend.
    if (Math.abs(z) < 0.065 && x > -0.075 && x < 0.55 && bones[skinIndex.getX(i)].name.startsWith('spine'))
      belly.push(i);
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
  // Some exports end with a joint whose influence is entirely secondary.
  // Keep the original vertex partition for weights and use the strongest
  // secondary influences for positional measurements at such joints.
  const weights = mesh.geometry.attributes.skinWeight;
  const samplesByJoint = tailSamples.map((samples, j) => {
    if (samples.length) return samples;
    const joint = bones.indexOf(tailBones[j]);
    const candidates = [];
    let peak = 0;
    for (let i = 0; i < position.count; i++)
      for (let slot = 1; slot < 4; slot++) {
        if (skinIndex.getComponent(i, slot) !== joint) continue;
        const weight = weights.getComponent(i, slot);
        if (weight > 0) {
          candidates.push([i, weight]);
          peak = Math.max(peak, weight);
        }
      }
    if (!peak) throw Error('No skin weights for ' + tailBones[j].name);
    return candidates.filter(([, w]) => w >= 0.8 * peak).map(([i]) => i);
  });
  const headings = pivots.map((pivot, i) => {
    const direction =
      i + 1 < pivots.length ? pivots[i + 1].clone().sub(pivot) : pivot.clone().sub(pivots[i - 1]);
    return Math.atan2(direction.z, -direction.x);
  });
  // The younger tails arc farther to one side than the adult bind pose.
  // Follow that centerline at the same stations as the tail joints.
  const stations = [
    ...pivots.map((p) => p.x),
    Math.min(...samplesByJoint.at(-1).map((i) => position.getX(i))),
  ];
  const tailVertices = tailSamples.flat();
  const sectionAt = (x) => {
    const indices = tailVertices.filter((i) => Math.abs(position.getX(i) - x) < 0.024);
    return indices.length
      ? indices
      : [
          tailVertices.reduce((a, b) =>
            Math.abs(position.getX(a) - x) < Math.abs(position.getX(b) - x) ? a : b,
          ),
        ];
  };
  const sections = stations.map(sectionAt);
  const centersAtAge = stations.map(() => new V());
  let tailVersion, trailYaw, trailGain;
  const tipIndex = tailVertices.reduce((a, b) => (position.getX(a) < position.getX(b) ? a : b));
  function fitTail() {
    if (tailVersion === position.version) return;
    for (const [i, indices] of sections.entries()) {
      const center = centersAtAge[i].set(0, 0, 0);
      for (const k of indices) center.add(temp.fromBufferAttribute(position, k));
      center.divideScalar(indices.length);
    }
    // A long, curved tail can start well off the spine axis. Aim the
    // straightened chain back at the midline and limit its lateral travel.
    let length = 0;
    for (let j = 1; j < centersAtAge.length; j++) {
      const a = centersAtAge[j - 1],
        b = centersAtAge[j];
      length += Math.hypot(a.x - b.x, a.z - b.z);
    }
    const end = centersAtAge.at(-1),
      prev = centersAtAge.at(-2);
    const angle = Math.atan2(end.z - prev.z, prev.x - end.x);
    const residual =
      (position.getZ(tipIndex) - end.z) * cos(angle) + (position.getX(tipIndex) - end.x) * sin(angle);
    trailYaw = Math.atan2(alignment.center - centersAtAge[0].z - residual, length);
    trailGain = Math.min(1, 1 / Math.max(0.01, length));
    tailVersion = position.version;
  }
  // The five rigid tail sections have narrow weight seams. Broaden these
  // only during a curl. Leave the hip transition and ordinary gait intact.
  const segments = tailBones.map((b) => bones.indexOf(b));
  const centers = samplesByJoint.map(
    (samples) => samples.reduce((acc, i) => acc + position.getX(i), 0) / samples.length,
  );
  const curlStations = stations.map((x, i) =>
    i && i < centers.length ? (centers[i - 1] + centers[i]) * 0.5 : x,
  );
  const curlSections = curlStations.map(sectionAt);
  const curlPath = curlStations.map(() => new V());
  const turns = [0.32, 1.16, 2.14, 2.84, 3.31];
  // Evaluate the fully settled pose once per growth value. Basing the fit on
  // the current animation frame would switch paths halfway through a curl.
  let curlVersion, curlFit;
  function fitCurl(fullCurl) {
    if (curlVersion === position.version && curlFit.fullCurl === fullCurl) return curlFit;
    let x = 0,
      z = 0,
      length = 0;
    for (const [i, indices] of curlSections.entries()) {
      const point = curlPath[i].set(0, 0, 0);
      for (const k of indices) point.add(temp.fromBufferAttribute(position, k));
      point.divideScalar(indices.length);
      if (i === 0) {
        x = point.x;
        z = point.z;
        continue;
      }
      const prev = curlPath[i - 1],
        dx = point.x - prev.x,
        dz = point.z - prev.z;
      const angle = turns[i - 1] * fullCurl - headings[i - 1] * Math.min(1, fullCurl);
      x += dx * cos(angle) + dz * sin(angle);
      z += dz * cos(angle) - dx * sin(angle);
      length += Math.hypot(dx, dz);
    }
    const gain = Math.max(1 - smooth(-0.32, -0.14, x), 1 - smooth(0.27, 0.39, z - alignment.center));
    curlVersion = position.version;
    return (curlFit = { gain, length, fullCurl });
  }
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
  // Express the motion as a chain of rigid transforms in the same frame
  // as the shared skin. Adjacent links always pass through the same joint.
  // The limb solver below also uses these matrices for its attachment points.
  const trunk = [0, 1, 2, 3].map(() => new T.Matrix4());
  const axes = new T.Euler(),
    origin = new V(),
    dest = new V();
  function connect(out, parent, pivot, pitch, yaw, roll) {
    dest.copy(pivot).applyMatrix4(parent);
    out.makeRotationFromEuler(axes.set(roll, yaw, pitch, 'YZX'));
    out.setPosition(dest.sub(temp.copy(pivot).applyMatrix4(out)));
  }
  function apply(b, transform) {
    b.matrix.premultiply(transform);
    if (b.matrixAutoUpdate) b.matrix.decompose(b.position, b.quaternion, b.scale);
  }
  function bodyPose(f, run, drop) {
    const phase = PI * 2 * (f.cycles - 0.185);
    // Keep the long reach but transfer weight more gradually from the
    // outside hip, across the diagonal, to the leading shoulder.
    const extend = sin(phase) * run * (1 - 0.32 * f.canter);
    const drive = cos(phase) * run * (1 - 0.28 * f.canter);
    const load = f.load;
    const brace = f.catchFront - f.catchRear;
    const gather = load + 0.62 * f.catchRear;
    const hip = 0.098 * drive - 0.108 * extend + 0.045 * load + 0.65 * f.tilt - 0.075 * f.catchRear;
    const ribs = 0.115 * drive + 0.066 * extend - 0.03 * run + f.tilt - 0.1 * brace - 0.068 * load;
    const swing = run * sin(phase + 0.5 + 0.48 * f.canter);
    const bank = 0.087 * run * cos(phase + 0.48 - 0.47 * f.canter);
    // Pelvis rolls onto the pushing foot. Opposite shoulder comes forward.
    origin.set(0.23, 0.27, 0);
    const root = matrix.makeTranslation(
      0.016 * extend - 0.054 * load * (1 - 0.65 * f.fast) + 0.026 * f.bound + 0.021 * f.catchFront,
      -drop,
      0.019 * swing,
    );
    connect(trunk[0], root, origin, hip, -0.132 * swing, bank);
    connect(trunk[1], trunk[0], origin, ribs, 0.105 * swing, -0.72 * bank);
    origin.set(0.46, 0.32, 0);
    // Neck follows the chest, then compensates to keep the eyes tracking ahead.
    const neck =
      -0.12 * run + 0.057 * drive + 0.046 * extend - 0.1 * load + 0.54 * f.tilt - 0.12 * f.catchFront;
    connect(trunk[2], trunk[1], origin, neck, 0.056 * swing, -0.51 * bank);
    origin.set(0.665, 0.414, 0);
    connect(
      trunk[3],
      trunk[2],
      origin,
      -0.086 * run - 0.068 * drive + 0.18 * f.tilt + 0.057 * gather,
      -0.034 * swing,
      0.18 * bank,
    );
  }
  function tailPose(curl, run, bound, moving, fullCurl) {
    const weight = Math.min(1, curl + run + bound);
    const blend = smooth(0, 0.8, curl);
    if (lastCurl !== blend) {
      for (const { i, base, target } of bends)
        for (let k = 0; k < 4; k++) weights.setComponent(i, k, mix(base[k], target[k], blend));
      weights.needsUpdate = true;
      lastCurl = blend;
    }
    if (!weight) return;
    if (moving) {
      fitTail();
      arc.copy(trunk[0]);
    } else arc.identity();
    const refit = !moving && curl ? fitCurl(fullCurl).gain * blend : 0;
    let arcLength = 0;
    for (const [i, b] of tailBones.entries()) {
      const pivot = pivots[i];
      // Remove idle tail sway before applying the bend, keeping rigid
      // transforms so the tapered sections retain their length and volume.
      b.matrix.decompose(temp, rotation, unit);
      rotation.slerp(neutral, weight);
      temp.multiplyScalar(1 - weight);
      b.matrix.compose(temp, rotation, unit);
      const section = centersAtAge[i],
        next = centersAtAge[i + 1];
      const heading = moving ? Math.atan2(next.z - section.z, section.x - next.x) : headings[i];
      let turn = turns[i] * curl - heading * weight + (moving ? trailYaw * weight : 0);
      const x = i ? mix(pivot.x, (centers[i - 1] + centers[i]) * 0.5, blend) : pivot.x;
      if (moving) origin.copy(section);
      else {
        origin.set(x, pivot.y, pivot.z);
        if (refit) {
          const from = curlPath[i],
            to = curlPath[i + 1];
          const len = Math.hypot(to.x - from.x, to.z - from.z);
          const midpoint = arcLength + len * 0.5;
          arcLength += len;
          const arcTurn = Math.min(3.38, 0.14 + (3.87 * midpoint) / curlFit.length);
          turn = mix(turn, arcTurn * curl - Math.atan2(to.z - from.z, from.x - to.x) * weight, refit);
          origin.lerp(from, refit);
        }
      }
      const phase = 2 * PI * (frame.cycles - 0.185) - i * 0.66;
      // Successive links trail the pelvis through propulsion and recoil.
      const delay = 0.045 * i;
      const kick =
        smooth(-0.16, 0.02, frame.sincePush - delay) * (1 - smooth(0, 0.15, frame.sinceCatch - delay));
      const sweep = -0.141 * (moving ? trailGain : 1) * run * sin(phase + 0.54 + 0.48 * frame.canter);
      const lift =
        run * (0.051 * cos(phase) - 0.054 * sin(phase) - 0.116) +
        kick * (0.054 - 0.225 * smooth(0.03, 0.29, frame.sincePush - delay)) -
        0.06 * frame.load;
      connect(arc, arc, origin, lift, turn + sweep, 0);
      apply(b, arc);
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
  function minClearance(indices, pitch = 0) {
    let y = Infinity;
    const c = cos(pitch), s = sin(pitch);
    for (const index of indices) {
      mesh.getVertexPosition(index, temp);
      if (pitch) {
        const x = temp.x - 0.23, h = temp.y - 0.26;
        temp.set(0.23 + c * x - s * h, 0.26 + s * x + c * h, temp.z);
      }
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
  function limbPose(foot, amount, drop, reach, sideways, active) {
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
      const start = root.clone().applyMatrix4(trunk[front ? 1 : 0]);
      // Allow the shoulder girdle to slide as the forelimb reaches.
      start.x += reach * (front ? 0.21 : 0.105);
      const target = ankle.clone();
      target.x += reach;
      target.z += sideways;
      target.y += foot.lift + ground(target.x, target.z);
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
    const roll = foot.roll;
    const tips = end.clone().add(new V(cos(turn) * cos(roll), sin(roll), sin(turn) * cos(roll)));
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
    const fullCurl = 1.11 - 0.17 * smooth(0.21, 1.75, scale);
    const curl = smooth(0.36, 1, f.rest) * fullCurl;
    const leaping = Math.min(1, f.load + f.bound + f.catchFront + f.catchRear);
    const run = f.fast * (1 - leaping);
    const moving = Math.max(leaping, f.fast) > 0.001 && f.rest < 0.24;
    // Run compresses twice per cycle. Canter sinks over the diagonal
    // pair once, then rises through the lead forefoot.
    const beat = 2 * PI * (f.cycles - 0.185);
    const load = mix(0.5 + 0.5 * cos(2 * beat), 0.5 + 0.5 * cos(2 * PI * (f.cycles - 0.425)), f.canter);
    const gait = f.move * (1 - f.fast) * (1 - leaping);
    for (const [idle, walk] of tools) {
      idle.setEffectiveWeight(1 - gait);
      walk.setEffectiveWeight(gait);
      idle.setEffectiveTimeScale(f.time);
      walk.setEffectiveTimeScale(2 * f.cycles);
    }
    // AnimationMixer.setTime(1) resets the clip clocks and advances each
    // through its own time scale. This keeps idle breathing independent.
    shared.pose(percent, f.move > 0.001 ? 'Walk' : 'Idle', 1);
    const sink = Math.min(1, 0.55 * f.low + f.rest + 0.6 * f.compress + (0.13 + 0.21 * load) * run);
    const pitch = -0.088 * settle;
    const clearance = belly.length ? minClearance(belly, pitch) : 0;
    const drop = Math.max(0, clearance - 0.004) * sink - 0.013 * run * (1 - load);
    if (moving) bodyPose(f, run, drop);
    tailPose(curl, run, leaping, moving, fullCurl);
    for (const b of bones) {
      const name = b.name;
      if (moving && name.startsWith('spine')) apply(b, trunk[name === 'spine_01' ? 0 : 1]);
      else if (moving && name.startsWith('head')) apply(b, trunk[name === 'head_01' ? 2 : 3]);
      else if (name.startsWith('spine')) change(b, 0, -drop, 0, pitch, 0.23, 0.26);
      else if (name.startsWith('head')) {
        const bend = Number(name.slice(-1)) === 1 ? 0.53 : 1;
        change(b, 0, -drop + 0.28 * pitch, 0, pitch - bend * (0.16 * f.low + 0.335 * settle), 0.51, 0.31);
        if (settle) swivel(b, -0.48 * settle * bend, 0.49, alignment.center);
      } else if (!moving && name.startsWith('tail')) {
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
      const stance = mix(0.28, canterStance[i], f.canter),
        recovery = 1 - stance;
      const contact = mix((front ? 0.5 : 0) + (i % 2) * 0.09, canterContact[i], f.canter);
      const phase = (f.cycles + 1 - contact) % 1;
      const sweep = Math.max(0, (phase - stance) / recovery);
      const gallopReach = stance / 2 - phase + smooth(0, 1, sweep);
      const winding = mix(walkReach, gallopReach, f.fast);
      // Gather the limbs promptly at toe-off so the two brief suspension
      // phases are visible even at a mobile frame rate.
      const arc = sin(PI * sweep) ** 2;
      const swing = mix(walkLift, arc * (1 + mix(1.9, 1.15, f.canter) * (1 - arc) ** 2), f.fast);
      // On a running jump retain each gallop anchor until the supporting
      // pair leaves the ground. Return to the stride before it lands.
      const tuck = front
        ? smooth(-0.102, 0.012, f.sincePush) * (1 - smooth(0.39, 0.98, f.flight))
        : smooth(0, 0.45, f.flight) * (1 - smooth(0.7, 1.07, f.flight));
      const leapFeet = mix(leaping, tuck, f.fast);
      const planted = f.move * (1 - leapFeet);
      // Hands lift during the push, rear feet trail until after the catch.
      const hand = smooth(-0.155, -0.002, f.sincePush) * (1 - smooth(0.4, 1, f.flight));
      const heel = smooth(0, 0.6, f.flight) * (1 - smooth(0, 0.103, f.sinceCatch));
      const off = (front ? hand : heel) * mix(1, tuck, f.fast);
      foot.lift =
        (0.045 + mix(0.054, 0.037, f.canter) * f.fast) * swing * planted + off * (front ? 0.113 : 0.083);
      const flick = smooth(0, 0.28, sweep) * (1 - smooth(0.28, 0.86, sweep));
      foot.roll = -f.fast * (1 - leapFeet) * flick * (front ? 0.39 : 0.56) - off * (front ? 0.44 : 0.51);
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
        (front
          ? mix(-0.035 * f.launch, mix(-f.catchDistance, 0.15, f.fast), smooth(0.025, 1, f.flight))
          : mix(-f.pushDistance - 0.065 * f.fast, 0.074 * f.fast, smooth(0.39, 1, f.flight)) -
            0.107 * f.airborne) *
          leapFeet -
        (front ? 0 : 0.1) * settle;
      const sideways =
        (anchorZ - mix(p.z, center.z, f.fast)) * planted +
        sign * ((front ? 0.036 : 0.112) * f.fast * (1 - leapFeet) * swing + (front ? 0.04 : 0.022) * settle);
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
      const active = moving ? Math.max(f.fast, leaping) : 0;
      const weight = Math.max(smooth(0.01, 0.95, f.rest), active);
      if (weight > 0.001) limbPose(foot, weight, drop, reach, sideways, active / weight);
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
    if (settle || moving) {
      for (const [i, b] of tailBones.entries()) {
        // Only correct penetration. Pinning to the ground erases the follow-through.
        const gap = minClearance(samplesByJoint[i]);
        const delta = moving ? Math.max(0, 0.003 - gap) : (0.004 - gap) * settle;
        change(b, 0, delta * (i === 0 ? 0.42 : 1), 0);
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
          b.name.includes('Leg') && n < (front ? 3 : 2) ? 0.1 + 0.9 * Math.max(settle, f.fast, leaping) : 1;
        change(b, 0, dy * factor, 0);
      }
    }
    scene.updateMatrixWorld(true);
    // Blended weights at the shoulders and hips can move the underside
    // again when the legs fold. Correct the measured residual on the
    // torso only, leaving the planted toes, jaw and curled tail in place.
    if (settle && belly.length) {
      const dy = T.MathUtils.clamp(0.004 - minClearance(belly), -0.035, 0.035) * settle;
      for (const b of bones) if (b.name.startsWith('spine')) change(b, 0, dy, 0);
      scene.updateMatrixWorld(true);
    }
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
  // Sample the deformed sole after the leg solver and world transform.
  function solePosition(index, out) {
    const { sole } = feet[index];
    const step = Math.max(1, Math.floor(sole.length / 32));
    out.set(0, 0, 0);
    for (let i = 0; i < sole.length; i += step) out.add(mesh.getVertexPosition(sole[i], temp));
    return out.divideScalar(Math.ceil(sole.length / step)).applyMatrix4(mesh.matrixWorld);
  }
  return { pose, face, feet, solePosition };
}
