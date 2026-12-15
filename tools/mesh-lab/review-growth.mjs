import { Vector3, Quaternion, Matrix4 } from '../../mobile/node_modules/three/build/three.module.js';
import { stageLimit } from '../../mobile/src/stageProgress.ts';

export const maxPercent = stageLimit * 50;

// The browser and replay use the same directed displacements and size curve.
// At an authored landmark only the corresponding original skinned mesh draws.
export function growthAt(percent) {
  if (!Number.isFinite(percent) || percent < 0 || percent > maxPercent) throw Error('Invalid growth');
  const p = percent / 50;
  const age = Math.min(2, Math.floor(p));
  const t = age === 2 ? 0 : p - age;
  const beyond = Math.max(0, p - 2);
  return {
    scale: .52 + .195 * p + .105 * beyond,
    blend: t * t * (3 - 2 * t),
    layers: [
      { age, next: t, beyond: beyond / (stageLimit - 2) },
      ...(t ? [{ age: age + 1, previous: 1 - t }] : []),
    ],
  };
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
