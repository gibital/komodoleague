import { Vector3, Quaternion, Matrix4 } from '../../mobile/node_modules/three/build/three.module.js';
import { stageLimit } from '../../mobile/src/stageProgress.ts';

export const maxPercent = stageLimit * 50;
// Nose-to-tail span in the normalized rig frame. The tail and walking
// posture change the projected span, so never resize from a live bounding box.
const rigLength = 1.9;

// Keep a positive rate through each milestone. Concentrate the remaining
// growth where the shared surface loses the most hatchling head width.
function interpolateSize(from, to, duration, t, rate) {
  const drift = duration * rate;
  return from * Math.exp(drift * t + (Math.log(to / from) - drift) * t*t*(3 - 2*t));
}

// The browser and replay use the same directed displacements and size curve.
// At an authored landmark only the corresponding original skinned mesh draws.
export function growthAt(percent) {
  if (!Number.isFinite(percent) || percent < 0 || percent > maxPercent) throw Error('Invalid growth');
  const p = percent / 50;
  const age = Math.min(2, Math.floor(p));
  const t = age === 2 ? 0 : p - age;
  const beyond = Math.max(0, p - 2);
  const duration = age === 2 ? stageLimit - 2 : 1;
  const phase = age === 2 ? beyond / duration : t;
  const lengths = [.4, 1.4, 2.4, 3.6];
  const framing = [.30, .75, 1.05, 1.16];
  const meters = interpolateSize(lengths[age], lengths[age+1], duration, phase, .4);
  const apparent = interpolateSize(framing[age], framing[age+1], duration, phase, .24);
  const scale = meters / rigLength;
  return {
    meters, scale, pullback: scale / apparent,
    blend: t * t * (3 - 2 * t),
    layers: [
      { age, next: t, beyond: beyond / (stageLimit - 2) },
      ...(t ? [{ age: age + 1, previous: 1 - t }] : []),
    ],
  };
}

// Frame the whole animal around the floor. A manual zoom changes the
// camera only. Return the projected length of 40 cm at the focal plane.
export function frameGrowth(camera, growth, {yaw, pitch, zoom = 1}, width, height) {
  camera.aspect = width/height;
  camera.updateProjectionMatrix();
  const focal = height / (2 * Math.tan(camera.fov*Math.PI/360));
  const distance = Math.max(1.6, 2.55/camera.aspect) * focal/height * growth.pullback / zoom;
  // Keep the feet near the same baseline. Recenter the body for close-ups.
  const center = Math.max(0, Math.min(1, zoom - 1));
  const target = new Vector3(.055*growth.scale,
    .30*(growth.pullback + center*(growth.scale-growth.pullback)), 0);
  camera.position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
    .multiplyScalar(distance).add(target);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  return .4*focal/distance;
}

// Scale both skeleton and skin after sampling their normalized poses.
// Restore the local frame before another surface samples the same bones.
export function drawAtScale(rig, scale, draw) {
  const {scene} = rig;
  const z=scene.position.z;
  scene.position.z=z-(rig.alignment?.center??0)*scale;
  scene.scale.setScalar(scale);
  scene.updateMatrixWorld(true);
  try { return draw(); }
  finally {
    scene.position.z=z;
    scene.scale.setScalar(1);
    scene.updateMatrixWorld(true);
  }
}

export function applyLayer(mesh, layer, mode) {
  for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) {
    mesh.morphTargetInfluences[index] = name === 'still' ? Number(mode === 'Still') : layer[name] ?? 0;
  }
}

// Blend the *motion relative to bind* in world space, since two equivalent
// joints can have different pivots, lengths and parents. Restore the sampled
// local pose after drawing so a seek or pause cannot accumulate corrections.
function interpolateMotion(l,r,t) {
  const p=new Vector3(),q=new Quaternion(),end=new Vector3(),turn=new Quaternion();
  const scale=new Vector3();
  l.decompose(p,q,scale);
  r.decompose(end,turn,scale);
  return new Matrix4().compose(p.lerp(end,t),q.slerp(turn,t),scale);
}

export function shareMotion(left,right,t) {
  const a=left.skeleton,b=right.skeleton;
  for(const skeleton of [a,b])skeleton.bones[0].updateWorldMatrix(true,true);
  const targets=new Map(b.bones.map((bone,i)=>[bone.name,i]));
  const shared=new Map();
  for(const [i,bone] of a.bones.entries()){
    const j=targets.get(bone.name);
    // Toe numbering does not correspond across Meshy exports.
    if(j===undefined || /Toe|frontFoot/.test(bone.name))continue;
    const l=bone.matrixWorld.clone().multiply(a.boneInverses[i]);
    const r=b.bones[j].matrixWorld.clone().multiply(b.boneInverses[j]);
    shared.set(bone.name,interpolateMotion(l,r,t));
  }
  // Taper the common skull rotation to zero at each authored age. The
  // weighting of the eye and snout differs even on corresponding bones.
  const skull=shared.get('head_03');
  for(const name of ['head_02','head_04']){
    if(skull && shared.has(name))shared.set(name,interpolateMotion(shared.get(name),skull,4*t*(1-t)));
  }
  const world=new Map(),restore=[];
  for(const {bones,boneInverses} of [a,b])for(const [i,bone] of bones.entries()){
    const motion=shared.get(bone.name);
    if(!motion)continue;
    world.set(bone,motion.clone().multiply(boneInverses[i].clone().invert()));
    restore.push([bone,bone.position.clone(),bone.quaternion.clone()]);
  }
  for(const [bone,goal] of world){
    const parent=world.get(bone.parent)??bone.parent.matrixWorld;
    const local=parent.clone().invert().multiply(goal);
    local.decompose(bone.position,bone.quaternion,new Vector3());
  }
  return ()=>{
    for(const [bone,position,rotation] of restore){
      bone.position.copy(position);
      bone.quaternion.copy(rotation);
    }
  };
}
