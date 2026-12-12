import {Vector3,type OrthographicCamera} from 'three';
import type {MeshHour,prepareMeshPreview} from './meshPreviewPose';

type Preview=ReturnType<typeof prepareMeshPreview>;
const features={
 bands:['tail_02','tail_03','tail_04','tail_05'],
 claws:['frontLegR_04','frontFootR_02','frontFoot2R_02','frontFoot3R_02','frontFoot4R_02','frontFoot5R_02'],
 chest:['spine_03','head_01','head_02'],
 crown:['head_02','head_03','head_04'],
 phoenix:['head_03','head_04'],
 sail:['spine_01','spine_02','spine_03']
};
export type Detail=keyof typeof features;
export function visibleDetails(hour:MeshHour){
 return (Object.keys(features) as Detail[]).filter(k=>(k==='sail'||k==='crown'?hour[k]??0:hour.skin?.[k]??0)>0);
}

// Track the same body region while the pose changes. Zoom is based on the
// size of the creature, so breathing never causes the lens to pulse.
export function monitorCamera(camera:OrthographicCamera,preview:Preview){
 const targets=new Map<string,Vector3>();
 const bones=new Map(Object.values(features).flat().map(name=>[name,preview.pivot.getObjectByName(name)]));
 for(const name of bones.keys())targets.set(name,new Vector3());
 const center=new Vector3(),direction=new Vector3();
 return (detail:Detail|null)=>{
  const names=detail?features[detail]:[];
  const close=detail&&names.every(name=>bones.get(name)?.type==='Bone');
  let zoom=1;
  if(close){
   center.set(0,0,0);
   for(const name of names)center.add(bones.get(name)!.getWorldPosition(targets.get(name)!));
   center.multiplyScalar(1/names.length);
   const size=preview.pivot.scale.x*preview.extent;
   if(detail==='sail')center.y+=.085*size;
   if(detail==='crown')center.y+=.042*size;
   const fraction={crown:.295,bands:.51,claws:.19,chest:.32,phoenix:.23,sail:.42}[detail];
   zoom=Math.min(12,1/(fraction*size));
   direction.set(detail==='bands'?.04:detail==='chest'?1.9:.83,detail==='claws'?.74:.32,1.6);
  }else{
   center.set(0,preview.mid,0);
   direction.set(1.6,.78,2.1);
  }
  camera.position.copy(center).add(direction);
  camera.lookAt(center);
  if(camera.zoom!==zoom){camera.zoom=zoom;camera.updateProjectionMatrix()}
 };
}
