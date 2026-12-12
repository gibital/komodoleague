import {BufferAttribute,SkinnedMesh,Vector3,type Object3D} from 'three';
import type {MeshHour} from './meshPreviewPose';

const sat=(n:number)=>Math.min(1,Math.max(0,n));
function smooth(a:number,b:number,n:number){
 const x=sat((n-a)/(b-a));
 return x*x*(3-2*x);
}

// Sample the anatomical regions once on the undeformed skin. The colors
// follow vertices through both the growth deformation and the skeleton.
export function prepareMonitorSkin(root:Object3D){
 const bodies:SkinnedMesh[]=[];
 root.traverse(o=>{if(o instanceof SkinnedMesh)bodies.push(o)});
 if(bodies.length!==1)return null;
 const mesh=bodies[0],g=mesh.geometry,{position,skinIndex,skinWeight}=g.attributes;
 if(!position||!skinIndex||!skinWeight||g.attributes.color&&g.attributes.color.name!=='monitorPigment')return null;
 const joint=(name:string)=>mesh.skeleton.getBoneByName(name)?.getWorldPosition(new Vector3());
 const base=joint('tail_01'),last=joint('tail_05'),neck=joint('head_01'),jaw=joint('head_03'),nose=joint('head_04');
 if(!base||!last||!neck||!jaw||!nose)return null;
 const axis=neck.clone().sub(base);axis.y=0;
 const span=axis.length(),tailLength=last.distanceTo(base);
 if(Math.min(span,tailLength)<1e-6)return null;
 axis.normalize();
 const side=axis.clone().cross(new Vector3(0,1,0));
 const toes=mesh.skeleton.bones.map(b=>{
  if(!/^frontFoot\d?[LR]_02$/.test(b.name)||!b.parent)return null;
  const tip=b.getWorldPosition(new Vector3()),dir=tip.clone().sub(b.parent.getWorldPosition(new Vector3()));
  if(dir.length()<span*.005)return null;
  return {tip,dir:dir.normalize()};
 });
 const p=new Vector3(),v=new Vector3();
 const fields=Array.from({length:position.count},(_,i)=>{
  p.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
  v.copy(p).sub(base);
  const x=v.dot(axis)/span,z=Math.abs(v.dot(side))/span,y=(p.y-base.y)/span;
  const upper=smooth(-.23,.08,y-.14*x);
  const tail=-x*span/tailLength;
  const ring=tail*6.6+.24*Math.sin(12*tail)+.24*Math.sin(16*y+19*z);
  const ash=smooth(.04,.23,tail)*(1-smooth(.91,1.11,tail));
  const bone=smooth(-.15,.72,Math.cos(2*Math.PI*ring));
  const throat=v.copy(p).sub(neck).dot(axis)/span;
  const height=(p.y-neck.y)/span;
  // Collar tapers to a point under the throat and flares across the shoulders.
  const arch=height-.92*z+.25;
  const collar=smooth(-.42,-.03,throat)*(1-smooth(.19,.35,throat))*
   smooth(-.25,-.09,arch)*(1-smooth(.20,.39,arch));
  const edge=smooth(.065,.146,Math.abs(arch-.055+.027*Math.cos(32*z)));
  const cheek=v.copy(p).sub(jaw).dot(axis)/span;
  const brow=(p.y-jaw.y)/span+.36*cheek+.32*z;
  const mask=smooth(-.11,.02,cheek)*(1-smooth(.13,.34,v.copy(p).sub(nose).dot(axis)/span))*
   smooth(.014,.092,brow)*(1-smooth(.17,.255,brow));
  const fire=smooth(.07,.165,brow);
  let talon=0;
  for(let k=0;k<4;k++){
   const toe=toes[skinIndex.getComponent(i,k)];
   if(toe)talon+=skinWeight.getComponent(i,k)*smooth(-.052,.032,v.copy(p).sub(toe.tip).dot(toe.dir)/span);
  }
  const face=smooth(-.14,.14,cheek);
  const ripple=Math.sin(26*x+10*y+2.3*Math.sin(12*x-17*z));
  return {upper,ash,bone,collar,edge,mask,fire,talon,face,ripple};
 });
 const color=new BufferAttribute(new Float32Array(3*position.count).fill(1),3);
 color.name='monitorPigment';
 g.setAttribute('color',color);
 for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
  material.vertexColors=true;material.needsUpdate=true;
 }
 let prior:number[]=[];
 return (hour:MeshHour)=>{
  const signal=hour.skin;
  const values=signal?[hour.maturity/10000,hour.build?.holdingsFlank??0,hour.build?.lean??0,
   signal.mark,signal.accent,signal.bands,signal.chest,signal.claws,signal.phoenix]:[];
  if(prior.length===values.length&&values.every((n,i)=>n===prior[i]))return;
  if(!values.every(Number.isFinite))throw Error('Invalid mesh pigment');
  prior=values;
  if(!signal)color.array.fill(1);
  else{
   const [age,hold,lean,mark,accent,bands,chest,claws,phoenix]=values;
   const cool=sat(.39-.86*hold+.29*accent),warm=sat(.38+.86*hold-.24*accent);
   let r=1,g=1,b=1;
   function mix(f:number,x:number,y:number,z:number){
    r+=(x-r)*f;g+=(y-g)*f;b+=(z-b)*f;
   }
   for(let i=0;i<fields.length;i++){
    const {upper,ash,bone,collar,edge,mask,fire,talon,face,ripple}=fields[i];
    const pattern=(.5+.5*ripple)*(.24+.32*lean+.15*mark);
    const depth=sat(age)*(.25+.75*upper)*(1-.78*face);
    r=Math.max(.05,1-depth*(.64*cool+.43*pattern));g=1+depth*(.48*cool-.36*warm-.19*pattern);
    b=1+depth*(1.92*cool-.44*warm+.42*pattern);
    mix(sat(1.32*bands)*ash,.105+1.6*bone,.18+2.67*bone,.29+4.1*bone);
    mix(sat(.56*chest)*collar,.06+1.94*edge,1.99-.38*edge,3.05-2.4*edge);
    mix(sat(claws*1.35)*talon,.035,.067,.124);
    mix(sat(phoenix*1.4)*mask,2.23,.34+1.61*fire,.135+.46*fire);
    color.setXYZ(i,r,g,b);
   }
  }
  color.needsUpdate=true;
 };
}
