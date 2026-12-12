import {Quaternion,Vector3,type DataTexture,type Object3D} from 'three';
import type {MonitorSurface} from './monitorSurface.ts';
import {scales,type Plate} from './monitorPlates.ts';

// The tall dorsal ridge is flanked by shorter overlapping rows that ease
// the transition to the flanks. The tail tapers with the underlying body.
export function monitorSail(root:Object3D,surface:MonitorSurface,map:DataTexture){
 const {joint,cast,bone}=surface;
 const start=joint('head_01'),end=joint('tail_02');
 if(!start||!end)return null;
 const back=end.clone().sub(start);back.y=0;
 const span=back.length();
 if(span<1e-5)return null;
 back.normalize();
 const up=new Vector3(0,1,0),side=back.clone().cross(up);
 const plates:Plate[]=[];
 for(let row=-1;row<=1;row++){
  const count=row?11:15;
  for(let i=0;i<count;i++){
   const x=i/(count-1),t=row?.065+.825*x:x;
   const center=start.clone().lerp(end,t);
   const normal=up.clone().addScaledVector(side,row*.79).normalize();
   const anchor=cast(center,normal);
   const joint=bone(t<.28?'spine_03':t<.49?'spine_02':t<.72?'spine_01':'tail_01');
   if(!anchor||!joint)continue;
   const inverse=joint.getWorldQuaternion(new Quaternion()).invert();
   const f=.46+.54*Math.sin(Math.PI*x**.73)**1.5;
   const length=back.clone().multiplyScalar(f*(row?.19:.262))
    .addScaledVector(up,f*(row?.007:.16)*(i%2?.73:1)).addScaledVector(side,row*.077*f);
   plates.push({anchor,normal,length,width:length.clone().cross(normal).normalize().multiplyScalar((row?.059:.081)*Math.sqrt(f)),
    rotation:q=>joint.getWorldQuaternion(q).multiply(inverse),jade:row?i%3===1:i%4!==1,delay:row?.48+.32*x:.3*x});
  }
 }
 return scales(root,'sail',plates,span,map);
}
