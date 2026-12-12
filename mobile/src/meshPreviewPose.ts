import {Box3,Group,Mesh,Vector3,type Object3D} from 'three';

import {monitorMotion,type MotionMode} from './monitorMotion.ts';
import {monitorOrnaments} from './monitorOrnaments.ts';

export type JuvenileFit={waist:number;shoulders:number;head:number;spine:number;stance?:{front:number;rear:number;reach:number;rise:number}};
export type MeshHour={riggedStage?:boolean;juvenile?:JuvenileFit;time:number;maturity:number;scale:number;build?:{lean:number;response:number;haunch:number;holdingsFlank:number};sail?:number;crown?:number;skin?:{bands:number;chest:number;claws:number;phoenix:number;mark:number;accent:number};posture?:{poise:number;marketCrouch:number;neckPitch:number;holdingsCurl:number}};
export function meshHourSize({time,maturity,scale}:MeshHour){
 if(!Number.isSafeInteger(time)||!Number.isSafeInteger(maturity)||maturity<0||maturity>10000||!(scale>0)||!Number.isFinite(scale))throw Error('Invalid recorded mesh sample');
 // Keep growth inside a single review camera. At a given age the ordering
 // of player sizes is preserved even at the extremes of tournament returns.
 const age=maturity/10000;
 return .46+.36*Math.sqrt(age)+.18*Math.tanh(Math.log(scale));
}

export function prepareMeshPreview(model:Object3D){
 model.updateMatrixWorld(true);
 const box=new Box3().setFromObject(model,true),center=box.getCenter(new Vector3());
 const extent=box.getSize(new Vector3()).length();
 if(!Number.isFinite(extent)||extent<=0)throw Error('Invalid mesh bounds');
 let faces=0;
 model.traverse(object=>{
  if(!(object instanceof Mesh))return;
  const geometry=object.geometry;
  faces+=(geometry.index?.count??geometry.attributes.position.count)/3;
  if(!geometry.attributes.normal)geometry.computeVertexNormals();
 });
 if(!Number.isSafeInteger(faces)||!faces)throw Error('No triangles to preview');
 // Keep imported transforms intact. Rotate about the footprint and grow
 // from the ground plane, with no per-model landmarks or camera adjustments.
 const juvenile=model.userData.komodoJuvenile as JuvenileFit|undefined;
 const motion=monitorMotion(model),ornaments=motion?monitorOrnaments(model):[];
 const pivot=new Group(),offset=new Group();
 offset.position.set(-center.x,-box.min.y,-center.z);
 offset.add(model);
 pivot.add(offset);
 return {pivot,faces,extent,animated:!!motion,mid:(center.y-box.min.y)/extent,apply(hour:MeshHour,turns:number,seconds=0,mode:MotionMode='still'){
  const size=meshHourSize(hour);
  if(motion){
   // Solve the rig in its imported coordinates, independent of the viewer.
   pivot.rotation.y=0;pivot.scale.setScalar(1);offset.position.set(0,0,0);
   pivot.updateMatrixWorld(true);
   motion.apply(juvenile?{...hour,juvenile}:hour,seconds,mode);
   for(const ornament of ornaments)ornament.update(hour);
   offset.position.set(-center.x,-box.min.y,-center.z);
  }
  pivot.rotation.y=turns*Math.PI/4;
  pivot.scale.setScalar(size/extent);
  pivot.updateMatrixWorld(true);
 }};
}
