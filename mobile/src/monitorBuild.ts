import {SkinnedMesh,Vector3,type Object3D} from 'three';
import type {MeshHour} from './meshPreviewPose';

const clamp=(n:number,lo=-1,hi=1)=>Math.max(lo,Math.min(hi,n));

// Relative dimensions, before the common camera-size adjustment. Derive
// these from a recorded observation, never elapsed animation time.
export function monitorBuild(hour:MeshHour){
 const input=hour.build;
 if(!input)return null;
 const {lean,response,haunch,holdingsFlank}=input;
 if(![hour.maturity,hour.scale,lean,response,haunch,holdingsFlank].every(Number.isFinite)||hour.scale<=0)throw Error('Invalid mesh build');
 const age=clamp(hour.maturity/10000,0,1),young=hour.riggedStage?0:(1-age)**1.65;
 const fit=hour.juvenile;
 if(fit&&![fit.spine,fit.head,fit.waist,fit.shoulders].every(n=>n>=.65&&n<=1.25&&Number.isFinite(n)))throw Error('Invalid juvenile proportions');
 const stance=fit?.stance;
 if(stance&&![stance.front,stance.rear,stance.reach,stance.rise].every(n=>Number.isFinite(n)&&Math.abs(n)<=.16))throw Error('Invalid juvenile stance');
 const strength=age*clamp(response),winner=Math.max(0,strength),loss=Math.max(0,-strength);
 const exceptional=age*clamp(Math.log(hour.scale/4)/Math.log(3),0,1);
 const active=clamp(lean,0,age);
 return {
  claws:1+clamp(hour.skin?.claws??0,0,1)*.67,
  spine:1-(fit?1-fit.spine:.22)*young+.07*strength+.05*active,
  neckReach:stance&&young?stance.reach*young:0,neckRise:stance&&young?stance.rise*young:0,
  neck:1-(stance?0:.14)*young+.13*winner+.09*exceptional-.08*loss,
  tail:1-.19*young+.08*active+.035*winner,
  head:1+(fit?fit.head-1:.22)*young+.035*winner,
  waist:1-(fit?1-fit.waist:.15)*young-.15*active-.075*loss+.045*age*clamp(holdingsFlank),
  shoulders:1-(fit?1-fit.shoulders:.18)*young+.09*winner+.05*exceptional-.10*loss,
  forearm:1-.22*young-.09*active+.08*winner-.14*loss,
  thigh:1-.19*young+.06*age*clamp(haunch)+.06*winner-.12*loss,
  frontHeight:(stance?.front??-.075)*young+.085*winner+.065*exceptional-.075*loss,
  rearHeight:(stance?.rear??-.04)*young+.024*winner-.03*loss
 };
}
type Build=NonNullable<ReturnType<typeof monitorBuild>>;

// Change the flesh around the skeleton in bind space. Project each vertex
// onto its own influencing bone axes, preserving the axial component. Blend
// displacement by the original skin weights, including at UV seams.
export function prepareMonitorBuild(root:Object3D){
 const meshes:SkinnedMesh[]=[];
 root.traverse(o=>{if(o instanceof SkinnedMesh)meshes.push(o)});
 if(meshes.length!==1)return null;
 const mesh=meshes[0],g=mesh.geometry,{position,skinIndex,skinWeight}=g.attributes;
 if(!position||!skinWeight||!skinIndex)return null;
 const original=new Float32Array(position.count*3);
 const keys=['head','waist','shoulders','forearm','thigh','claws'] as const;
 const delta=keys.map(()=>new Float32Array(original.length));
 const segments=mesh.skeleton.bones.map(bone=>{
  const origin=bone.getWorldPosition(new Vector3());
  const start=mesh.worldToLocal(origin);
  // Distal toe bones define the direction and origin of claw growth.
  if(/^frontFoot\d?[LR]_02$/.test(bone.name)&&bone.parent){
   const axis=start.clone().sub(mesh.worldToLocal(bone.parent.getWorldPosition(new Vector3()))).normalize();
   return {key:5,start,axis};
  }
  const head=/^head_0[34]$/.test(bone.name);
  const key=head?0:/^spine_0[12]$/.test(bone.name)?1:/^spine_03$/.test(bone.name)?2:
   /^frontLeg[LR]_0[123]$/.test(bone.name)?3:/^rearLeg[LR]_0[12]$/.test(bone.name)?4:-1;
  if(key<0)return null;
  if(head)return {key,start:mesh.worldToLocal(mesh.skeleton.getBoneByName('head_03')!.getWorldPosition(new Vector3())),axis:null};
  const child=bone.children.find(b=>b.name.startsWith('spine_')||b.name==='head_01'||b.name.startsWith('frontLeg')||b.name.startsWith('rearLeg')||b.name.startsWith('rearFoot'));
  if(!child)return null;
  const axis=mesh.worldToLocal(child.getWorldPosition(new Vector3())).sub(start).normalize();
  return {key,start,axis};
 });
 const point=new Vector3(),v=new Vector3();
 for(let i=0;i<position.count;i++){
  point.fromBufferAttribute(position,i).toArray(original,3*i);
  for(let j=0;j<4;j++){
   const w=skinWeight.getComponent(i,j),s=segments[skinIndex.getComponent(i,j)];
   if(!w||!s)continue;
   v.copy(point).sub(s.start);
   if(s.key===5&&s.axis){
    const reach=Math.max(0,v.dot(s.axis));
    v.copy(s.axis).multiplyScalar(reach);
   }else if(s.axis)v.addScaledVector(s.axis,-v.dot(s.axis));
   const d=delta[s.key];
   for(let k=0;k<3;k++)d[i*3+k]+=w*v.getComponent(k);
  }
 }
 // Smooth the displacement fields once, in bind space. Triangles may be
 // split at UV seams, so identical positions must share the same field.
 const span=mesh.skeleton.getBoneByName('head_01')!.getWorldPosition(point)
  .distanceTo(mesh.skeleton.getBoneByName('tail_01')!.getWorldPosition(v));
 const radius=span*.058/mesh.getWorldScale(v).length()*Math.sqrt(3);
 const cells=new Map<string,number[]>(),seen=new Set<string>();
 const cell=(i:number,k:number)=>Math.floor(original[3*i+k]/radius);
 for(let i=0;i<position.count;i++){
  const key=original.subarray(3*i,3*i+3).join(',');
  if(seen.has(key))continue;
  seen.add(key);
  const id=[cell(i,0),cell(i,1),cell(i,2)].join('/');
  if(!cells.has(id))cells.set(id,[]);
  cells.get(id)!.push(i);
 }
 const smoothed=delta.map(d=>new Float32Array(d.length));
 for(let i=0;i<position.count;i++){
  const x=cell(i,0),y=cell(i,1),z=cell(i,2),n=3*i;
  let total=0;
  for(let a=x-1;a<=x+1;a++)for(let b=y-1;b<=y+1;b++)for(let c=z-1;c<=z+1;c++){
   const group=cells.get(a+'/'+b+'/'+c);
   if(!group)continue;
   for(const j of group){
    const k=3*j;
    const d=((original[n]-original[k])**2+(original[n+1]-original[k+1])**2+(original[n+2]-original[k+2])**2)/(radius*radius);
    if(d>=1)continue;
    const weight=(1-d)**3;
    total+=weight;
    for(let channel=0;channel<keys.length;channel++){
     const dst=smoothed[channel],src=delta[channel];
     for(let t=0;t<3;t++)dst[n+t]+=weight*src[k+t];
    }
   }
  }
  for(const dst of smoothed)for(let t=0;t<3;t++)dst[n+t]/=total;
 }
 let previous=keys.map(()=>1);
 return (build:Build|null)=>{
  const factors=keys.map(k=>build?.[k]??1);
  if(factors.every((n,i)=>n===previous[i]))return;
  previous=factors;
  for(let i=0;i<position.count;i++){
   v.fromArray(original,i*3);
   for(let j=0;j<keys.length;j++){
    const d=smoothed[j],k=3*i,s=factors[j]-1;
    v.x+=s*d[k];v.y+=s*d[k+1];v.z+=s*d[k+2];
   }
   position.setXYZ(i,v.x,v.y,v.z);
  }
  position.needsUpdate=true;
 };
}
