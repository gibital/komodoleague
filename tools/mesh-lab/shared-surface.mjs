import {Bone, BufferAttribute, Matrix4, Quaternion, Scene, Skeleton, SkinnedMesh, Vector3}
  from '../../mobile/node_modules/three/build/three.module.js';

import {alignSkull,growthGuard,repairFeet,stance} from './surface-repair.mjs';
import {maxPercent} from './review-growth.mjs';

// Keep the adult's UVs, skin weights, material and rest pose throughout.
// Only the two younger shapes and their low-frequency tints need fitting.
export function sharedSurface(rigs,data){
  const base=rigs[2].mesh, geometry=base.geometry.clone();
  const repaired=repairFeet(geometry,base.skeleton);
  geometry.morphAttributes={position:['still','beyond'].map(key=>
    base.geometry.morphAttributes.position[base.morphTargetDictionary[key]])};
  const material=base.material.clone();
  material.vertexColors=true;
  const mesh=new SkinnedMesh(geometry,material);
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.frustumCulled=false;
  const scene=new Scene();
  scene.add(mesh);
  const source=geometry.attributes.position;
  const position=new BufferAttribute(new Float32Array(3*source.count),3);
  for(let i=0;i<position.count;i++)position.setXYZ(i,source.getX(i),source.getY(i),source.getZ(i));
  geometry.setAttribute('position',position);
  geometry.setAttribute('normal',new BufferAttribute(new Float32Array(position.array.length),3));
  const n=position.array.length;
  if(data.length!==3+4*n)throw Error('Invalid shared skin data. Rebuild the review assets.');
  const origins=data.subarray(0,3);
  const alignment=stance(base.skeleton);
  const guard=growthGuard(geometry,alignment,origins[1]);
  alignSkull(position,alignment);
  const stages=[data.subarray(3,3+n),data.subarray(3+2*n,3+3*n),position.array.slice()];
  const pigment=[data.subarray(3+n,3+2*n),data.subarray(3+3*n),new Float32Array(n).fill(1)];
  const color=new BufferAttribute(new Float32Array(n),3);
  geometry.setAttribute('color',color);
  const bones=base.skeleton.bones.map(b=>{
    const bone=new Bone();
    bone.name=b.name;
    scene.add(bone);
    return bone;
  });
  mesh.bind(new Skeleton(bones),new Matrix4());
  // Each motion matrix acts on centered world coordinates. Use the wrist
  // for digit motion since toe branches vary by age and are not animated.
  const sources=rigs.map(({mesh},age)=>{
    const s=mesh.skeleton;
    return bones.map(({name})=>{
      const front=/^frontFoot\d?([LR])/.exec(name),rear=/^rearToe\d?([LR])/.exec(name);
      const pin=age===2?name:front?'frontLeg'+front[1]+'_04':rear?'rearFoot'+rear[1]+'_01':name;
      const i=s.bones.findIndex(b=>b.name===pin);
      if(i<0)throw Error('Missing motion source '+pin);
      const inverse=s.boneInverses[i].clone().multiply(new Matrix4().makeTranslation(0,0,origins[age]));
      return {bone:s.bones[i],inverse};
    });
  });
  // A backward bend at only the middle age indicates an ankle/hock pivot
  // animated as a knee. Transfer the two compatible strides through that age.
  function bend({mesh},side){
    const {bones,boneInverses}=mesh.skeleton;
    const pivot=name=>new Vector3().setFromMatrixPosition(
      boneInverses[bones.findIndex(b=>b.name===name)].clone().invert());
    const hip=pivot('rearLeg'+side+'_01'),knee=pivot('rearLeg'+side+'_02');
    const foot=pivot('rearFoot'+side+'_01');
    const axis=hip.sub(foot);
    return knee.sub(foot).cross(axis).z/axis.lengthSq();
  }
  const transfer=new Set();
  for(const side of ['L','R']){
    const [young,mid,adult]=rigs.map(r=>bend(r,side));
    if(young>0&&adult>0&&mid<-.08){
      for(const [i,bone] of bones.entries()){
        if(bone.name.startsWith('rear')&&bone.name.includes(side+'_'))transfer.add(i);
      }
    }
  }
  const matrix=new Matrix4(),p=new Vector3(),q=new Quaternion(),scale=new Vector3();
  function sample(i,age,point,turn){
    const {bone,inverse}=sources[age][i];
    matrix.multiplyMatrices(bone.matrixWorld,inverse).decompose(point,turn,scale);
    point.z-=origins[age];
  }
  // A high knee close to the pelvis can rotate the adult thigh into
  // the belly. Transfer the stride between the fitted hip and foot anchors
  // instead of applying that younger knee rotation directly.
  const links=[];
  for(const side of ['L','R']){
    const index=name=>bones.findIndex(b=>b.name===name);
    const top=index('rearLeg'+side+'_01'),lower=index('rearLeg'+side+'_02');
    const foot=index('rearFoot'+side+'_01');
    const anchors=sources.map((source,age)=>{
      const pivot=i=>new Vector3().setFromMatrixPosition(source[i].inverse.clone().invert());
      const hip=pivot(top),knee=pivot(lower),ankle=pivot(foot);
      const height=hip.y-ankle.y;
      const ratio=height>1e-6?(knee.y-ankle.y)/height:0;
      // Fade out the correction at the adult bind pose. Below 56% of
      // leg height keep the original knee bend, above 68% use the
      // direction of the planted or swinging foot throughout the stride.
      const weight=age===2?0:Math.min(1,Math.max(0,(ratio-.56)/.12));
      return {hip,ankle,weight};
    });
    links.push({top,lower,foot,anchors});
  }
  const start=new Vector3(),end=new Vector3(),travel=new Vector3(),step=new Vector3();
  const turn=new Quaternion(),offset=new Vector3();
  function guideLeg({top,lower,foot,anchors},a,b,f){
    const strength=(1-f)*anchors[a].weight+f*anchors[b].weight;
    if(!strength)return;
    start.lerpVectors(anchors[a].hip,anchors[b].hip,f);
    end.lerpVectors(anchors[a].ankle,anchors[b].ankle,f);
    const root=bones[top],ankle=bones[foot];
    travel.copy(start).applyQuaternion(root.quaternion).add(root.position);
    step.copy(end).applyQuaternion(ankle.quaternion).add(ankle.position).sub(travel);
    turn.setFromUnitVectors(end.sub(start).normalize(),step.normalize());
    offset.copy(start).applyQuaternion(turn).negate().add(travel);
    for(const i of [top,lower]){
      bones[i].position.lerp(offset,strength);
      bones[i].quaternion.slerp(turn,strength);
    }
  }
  // Correct floor penetration with a common vertical root offset.
  // The reference pose can have a small stagger or a raised tail.
  const sole=[];
  for(let i=0;i<position.count;i++){
    if(Math.min(...stages.map(stage=>stage[i*3+1]))<.045)sole.push(i);
  }
  let last=-1;
  function pose(percent,mode,time){
    if(!Number.isFinite(percent)||percent<0||percent>maxPercent)throw Error('Outside shared surface range');
    const a=percent<50?0:1,b=a+1,t=Math.min(100,percent)/50-a;
    const f=t*t*(3-2*t);
    const maturity=a===1?f:0;
    mesh.morphTargetInfluences[0]=mode==='Still'?maturity:0;
    mesh.morphTargetInfluences[1]=guard.gain*Math.max(0,percent-100)/(maxPercent-100);
    if(Math.min(percent,100)!==last){
      const pa=stages[a],pb=stages[b],ca=pigment[a],cb=pigment[b];
      for(let i=0;i<n;i++){
        position.array[i]=pa[i]+(pb[i]-pa[i])*f;
        color.array[i]=ca[i]+(cb[i]-ca[i])*f;
      }
      position.needsUpdate=color.needsUpdate=true;
      geometry.computeVertexNormals();
      // Restore the authored smoothing across UV seams as the shape matures.
      const normal=geometry.attributes.normal,authored=base.geometry.attributes.normal;
      if(maturity>0)for(let i=0;i<normal.count;i++){
        normal.setXYZ(i,
          normal.getX(i)*(1-maturity)+authored.getX(i)*maturity,
          normal.getY(i)*(1-maturity)+authored.getY(i)*maturity,
          normal.getZ(i)*(1-maturity)+authored.getZ(i)*maturity);
      }
      last=Math.min(percent,100);
    }
    for(const age of transfer.size?[0,1,2]:[a,b]){
      rigs[age].mixer.setTime(time);
      rigs[age].scene.updateMatrixWorld(true);
    }
    for(const [i,bone] of bones.entries()){
      bone.matrixAutoUpdate=percent<100;
      if(percent>=100){
        const source=sources[2][i];
        bone.matrix.multiplyMatrices(source.bone.matrixWorld,source.inverse);
      }else if(mode==='Still'){
        bone.position.set(0,0,0);bone.quaternion.identity();
      }else{
        const bridge=transfer.has(i);
        const weight=bridge?(a+f)/2:f;
        sample(i,bridge?0:a,bone.position,bone.quaternion);
        sample(i,bridge?2:b,p,q);
        bone.position.lerp(p,weight);
        bone.quaternion.slerp(q,weight);
      }
    }
    if(mode==='Walk'&&percent<100)for(const link of links)guideLeg(link,a,b,f);
    scene.updateMatrixWorld(true);
    let floor=0;
    for(const i of sole)floor=Math.min(floor,mesh.getVertexPosition(i,p).y);
    if(floor<0&&maturity<1){
      for(const bone of bones)bone.position.y-=floor*(1-maturity);
      scene.updateMatrixWorld(true);
    }
  }
  return {scene,mesh,pose,origins,repaired,alignment,guard};
}
