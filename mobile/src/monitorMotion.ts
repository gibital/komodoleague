import {Bone,Quaternion,SkinnedMesh,Vector3,type Object3D} from 'three';
import {prepareMonitorSkin} from './monitorSkin.ts';
import {monitorBuild,prepareMonitorBuild} from './monitorBuild.ts';
import type {MeshHour} from './meshPreviewPose';

const tau=2*Math.PI;
export const idleDuration=8,walkDuration=2;
export type MotionMode='still'|'idle'|'walk';
const rest=(bone:Bone)=>({bone,position:bone.position.clone(),rotation:bone.quaternion.clone(),point:bone.getWorldPosition(new Vector3()),world:bone.getWorldQuaternion(new Quaternion())});
type Joint=ReturnType<typeof rest>;

// Meshy quadruped convention. A missing or ambiguous chain gets a static
// review. Directions, segment lengths and pole vectors come from the bind pose.
export function monitorMotion(root:Object3D){
 root.updateMatrixWorld(true);
 const bones=new Set<Bone>();
 root.traverse(obj=>{if(obj instanceof SkinnedMesh)for(const b of obj.skeleton.bones)bones.add(b)});
 const chain=(stem:string,n:number)=>{
  const joints:Joint[]=[];
  for(let i=1;i<=n;i++){
   const matches=[...bones].filter(b=>b.name===stem+'_'+String(i).padStart(2,'0'));
   if(matches.length!==1||i>1&&matches[0].parent!==joints[i-2].bone)return null;
   joints.push(rest(matches[0]));
  }
  return joints;
 };
 const spine=chain('spine',3),head=chain('head',4),tail=chain('tail',5);
 if(!spine||!head||!tail||head[0].bone.parent!==spine[2].bone||tail[0].bone.parent!==spine[0].bone)return null;
 const up=new Vector3(0,1,0);
 const forward=head[0].point.clone().sub(tail[0].point);forward.y=0;
 const length=forward.length();
 if(length<1e-6)return null;
 forward.normalize();
 const side=forward.clone().cross(up);
 const legs:{front:boolean;left:boolean;hip:Joint;knee:Joint;ankle:Joint;upper:Vector3;lower:Vector3;pole:Vector3;a:number;b:number}[]=[];
 for(const front of [true,false])for(const left of [true,false]){
  const suffix=left?'L':'R';
  const leg=chain((front?'frontLeg':'rearLeg')+suffix,front?4:2);
  if(!leg||leg[0].bone.parent!==spine[front?2:0].bone)return null;
  if(!front){
   const foot=chain('rearFoot'+suffix,1);
   if(!foot||foot[0].bone.parent!==leg[1].bone)return null;
   leg.push(foot[0]);
  }
  const [hip,knee,ankle]=leg.slice(-3),upper=knee.point.clone().sub(hip.point),lower=ankle.point.clone().sub(knee.point);
  const axis=ankle.point.clone().sub(hip.point).normalize();
  const pole=upper.clone().addScaledVector(axis,-axis.dot(upper));
  if(Math.min(pole.length(),upper.length(),lower.length())<length*.001)return null;
  legs.push({front,left,hip,knee,ankle,upper,lower,pole:pole.normalize(),a:upper.length(),b:lower.length()});
 }
 const joints=[...spine,...head,...tail,...legs.flatMap(l=>[l.hip,l.knee,l.ankle])];
 const applyBuild=prepareMonitorBuild(root);
 const stride=spine[2].point.clone().sub(spine[0].point).dot(forward);
 if(stride<=length*.01)return null;
 // Convert world displacements once, before any joint moves.
 const segments=[...spine.slice(1),...tail.slice(1)].map(j=>{
  const parent=j.bone.parent!,p=parent.getWorldPosition(new Vector3());
  const local=(dir:Vector3)=>parent.worldToLocal(p.clone().add(dir));
  const along=j.point.clone().sub(p).dot(forward);
  return {j,along,back:spine.includes(j),horizontal:local(forward),vertical:local(up)};
 });
 const applySkin=prepareMonitorSkin(root);
 const plane=new Quaternion();
 function orient(j:Joint,world:Quaternion){
  j.bone.parent!.getWorldQuaternion(plane).invert();
  j.bone.quaternion.copy(plane).multiply(world);
  j.bone.updateWorldMatrix(false,false);
 }
 function rotate(j:Joint,axis:Vector3,radians:number){
  const q=j.bone.getWorldQuaternion(new Quaternion());
  orient(j,q.premultiply(new Quaternion().setFromAxisAngle(axis,radians)));
 }
 function reach(l:typeof legs[number],goal:Vector3,factor:number){
  const h=l.hip.bone.getWorldPosition(new Vector3()),dir=goal.clone().sub(h),raw=dir.length();
  const a=l.a*factor,b=l.b*factor;
  const d=Math.min(a+b-1e-7*length,Math.max(Math.abs(a-b)+1e-7*length,raw));
  dir.normalize();
  const x=(a*a-b*b+d*d)/(2*d),height=Math.sqrt(Math.max(0,a*a-x*x));
  const bend=l.pole.clone().addScaledVector(dir,-dir.dot(l.pole)).normalize();
  const target=dir.clone().multiplyScalar(x).addScaledVector(bend,height);
  const joint=(j:Joint,from:Vector3,to:Vector3)=>orient(j,new Quaternion().setFromUnitVectors(from.clone().normalize(),to.normalize()).multiply(j.world));
  joint(l.hip,l.upper,target.clone());
  joint(l.knee,l.lower,dir.multiplyScalar(d).sub(target));
  orient(l.ankle,l.ankle.world);
  return Math.max(0,raw-d)/length;
 }
 return {joints,apply(hour:MeshHour,seconds:number,mode:MotionMode){
  for(const j of joints){j.bone.position.copy(j.position);j.bone.quaternion.copy(j.rotation)}
  const build=monitorBuild(hour);
  applyBuild?.(build);
  applySkin?.(hour);
  const height=build?.rearHeight??0,raise=build?.frontHeight??0;
  const extension=(build?.spine??1)-1;
  if(build){
   for(const {j,along,back,horizontal,vertical} of segments){
    const rise=back?(raise-height)*along/stride:-height/(tail.length-1);
    j.bone.position.addScaledVector(horizontal,along*(back?extension:build.tail-1)).addScaledVector(vertical,rise*length);
   }
   for(const j of head.slice(1,3)){
    j.bone.position.multiplyScalar(build.neck);
    if(build.neckReach||build.neckRise){
     const shift=forward.clone().multiplyScalar(build.neckReach).addScaledVector(up,build.neckRise).multiplyScalar(.5*length);
     j.bone.position.add(shift.applyQuaternion(j.bone.parent!.getWorldQuaternion(new Quaternion()).invert()));
    }
   }
  }
  const walking=mode==='walk',still=mode==='still',t=still?0:seconds*tau/(walking?walkDuration:idleDuration);
  const breath=still?0:Math.sin(2*t),sway=walking?Math.sin(t):0;
  const look=still?0:walking?.045*Math.sin(t-.6):.36*Math.sin(t)+.085*Math.sin(3*t-.5);
  const signal=hour.posture;
  const lift=signal?.poise??0,crouch=signal?.marketCrouch??0;
  const neck=.13*lift-(signal?.neckPitch??0)-.055*crouch;
  const bob=walking?-.024+.009*Math.sin(2*t):0;
  const hip=spine[0];
  const shift=hip.point.clone().addScaledVector(side,.034*sway*length).addScaledVector(up,(bob+height)*length);
  hip.bone.position.copy(hip.bone.parent!.worldToLocal(shift));
  hip.bone.updateWorldMatrix(false,true);
  rotate(spine[1],side,.018*breath+.024*lift-.03*crouch);
  rotate(spine[2],up,.055*sway);
  spine[2].bone.updateWorldMatrix(false,true);
  head.forEach((j,i)=>{
   rotate(j,up,look*[.25,.35,.28,.12][i]);
   const pitch=neck+.028*breath+(still?0:.052*Math.sin(2*t-.4));
   rotate(j,side,pitch*[.50,.39,.22,-.26][i]);
  });
  tail.forEach((j,i)=>{
   const wave=still?0:(walking?.102:.115)*Math.sin(t-.62*i);
   rotate(j,up,wave+(signal?.holdingsCurl??0)*i*.09);
   rotate(j,side,-(walking?.022:.006)*(1-i/5));
  });
  let reachError=0;
  for(const l of legs){
   const goal=l.ankle.point.clone().addScaledVector(forward,l.front?stride*extension:0);
   const change=l.front?raise:height;
   const factor=1+change*(change<0?.64:1)*length/(l.a+l.b);
   l.knee.bone.position.copy(l.knee.position).multiplyScalar(factor);
   l.ankle.bone.position.copy(l.ankle.position).multiplyScalar(factor);
   if(walking){
    // Lateral sequence, overlapping stance intervals and a smooth toe lift.
    const phase=((t/tau+(l.left?0:.5)+(l.front?.76:0))%1+1)%1;
    const stance=.69,step=(phase-stance)/(1-stance);
    const x=phase<stance?.5-phase/stance:-.5+step*step*(3-2*step);
    goal.addScaledVector(forward,x*.19*length);
    if(phase>=stance)goal.addScaledVector(up,.071*length*Math.sin(Math.PI*step)**2);
   }
   reachError=Math.max(reachError,reach(l,goal,factor));
  }
  root.updateMatrixWorld(true);
  return reachError;
 }};
}
