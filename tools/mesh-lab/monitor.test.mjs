import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {openMonitor,vertexStride} from './monitor.mjs';
import {prepareMeshPreview} from '../../mobile/src/meshPreviewPose.ts';
import {Vector3,Triangle} from '../../mobile/node_modules/three/build/three.module.js';

const file=fileURLToPath(new URL('../../mobile/.mesh-preview/candidate.glb',import.meta.url));
const options={skip:!existsSync(file)&&'Local quadruped asset absent'};
test('idle and walk wrap exactly, retain the toe pose in idle and do not accumulate rotations',options,async()=>{
 const model=await openMonitor(file);
 const tips=model.motion.joints.filter(({bone})=>/Foot[LR]_01|frontLeg[LR]_04/.test(bone.name));
 assert.equal(tips.length,4);
 for(const [mode,seconds] of [['idle',8],['walk',2]]){
  const start=model.frame({},0,mode).data.slice();
  let movement=0;
  for(let i=0;i<60;i++){
   const {error,data}=model.frame({},i*seconds/60,mode);
   assert.ok(error<.001);
   if(mode==='idle')for(const j of tips)assert.ok(j.bone.getWorldPosition(new Vector3()).distanceTo(j.point)<.00001);
   for(let k=0;k<data.length;k+=vertexStride){
    assert.ok(Number.isFinite(data[k])&&data[k+1]>-.01);
    movement=Math.max(movement,Math.abs(data[k+2]-start[k+2]));
   }
  }
  assert.ok(movement>.01);
  const end=model.frame({},seconds,mode).data;
  assert.ok(end.every((n,i)=>Math.abs(n-start[i])<1e-5));
 }
});
test('native review can revisit a saved hour with the same motion phase and exact sail geometry',options,async()=>{
 const model=await openMonitor(file);
 const prepared=prepareMeshPreview(model.scene);
 assert.ok(prepared.animated);
 const sail=model.scene.children.find(m=>m.isMesh&&!m.isSkinnedMesh);
 assert.ok(sail);
 const hour={time:7200,maturity:8000,scale:2.4,posture:{poise:.72,holdingsCurl:.11,neckPitch:.02,marketCrouch:.35},sail:.63};
 prepared.apply(hour,3,1.5,'idle');
 assert.equal(sail.visible,true);
 const first=sail.geometry.attributes.position.array.slice();
 assert.ok(first.every(Number.isFinite));
 prepared.apply({...hour,sail:0},0,4,'still');
 assert.equal(sail.visible,false);
 prepared.apply({...hour,sail:.25},1,1,'walk');
 assert.notDeepEqual(first,sail.geometry.attributes.position.array);
 prepared.apply(hour,3,1.5,'idle');
 assert.deepEqual(first,sail.geometry.attributes.position.array);
});

import {replayMonitor} from './replay.mjs';
import {meshObservation} from '../../mobile/src/meshObservation.ts';

test('hourly builds stay oriented in bind space and can be replayed in arbitrary order',options,async()=>{
 const model=await openMonitor(file);
 const body=model.scene.getObjectByProperty('isSkinnedMesh',true);
 const {index,attributes:{position}}=body.geometry;
 const a=new Vector3(),b=new Vector3(),c=new Vector3();
 function face(k){
  a.fromBufferAttribute(position,index.getX(k));
  b.fromBufferAttribute(position,index.getX(k+1));
  c.fromBufferAttribute(position,index.getX(k+2));
  return b.sub(a).cross(c.sub(a));
 }
 const source=position.array.slice();
 const normals=Array.from({length:index.count/3},(_,i)=>face(i*3).clone());
 const heights=[];
 let opening,final;
 for(const id of [0,3333,177,970,3084,4098,4273]){
  const {history,forms}=await replayMonitor(id);
  assert.equal(history.length,720);
  for(const [h,form] of forms.entries()){
   const hour=meshObservation(history[h],form);
   assert.ok(model.motion.apply(hour,h/30,'walk')<.001);
   const colors=body.geometry.attributes.color.array;
   if(!colors.every(x=>Number.isFinite(x)&&x>0&&x<5))assert.fail('Invalid pigment at '+id+'/'+h);
   if(h===0){
    assert.ok(colors.every(x=>x===1));
    opening??=position.array.slice();
    assert.deepEqual(position.array,opening);
   }
   for(let i=0;i<normals.length;i++){
    const n=normals[i];
    if(!(face(3*i).dot(n)>.1*n.lengthSq()))assert.fail('Folded or collapsed face '+i+' at '+id+'/'+h);
   }
   if(h===719){
    const {data}=model.frame(hour,0,'still');
    heights.push(body.skeleton.getBoneByName('spine_03').getWorldPosition(a).y);
    final={hour,snapshot:data.slice()};
   }
  }
 }
 assert.ok(heights[2]>heights[1]&&heights[1]>heights[0]);
 model.motion.apply({},0,'still');
 assert.deepEqual(position.array,source);
 assert.deepEqual(model.frame(final.hour,0,'still').data,final.snapshot);
});

test('the four markings use recorded unlocks, scrub cleanly and only talons change the body mesh',options,async()=>{
 const model=await openMonitor(file);
 const prepared=prepareMeshPreview(model.scene);
 const mesh=model.scene.getObjectByProperty('isSkinnedMesh',true);
 const {color,position}=mesh.geometry.attributes;
 assert.ok(mesh.material.vertexColors);
 for(const [id,key,unlock] of [[970,'bands',96],[3084,'chest',231],[4273,'claws',301],[4098,'phoenix',719]]){
  const {history,forms}=await replayMonitor(id);
  const sample=h=>meshObservation(history[h],forms[h]);
  const before=sample(unlock-1),after=sample(Math.min(719,unlock+13));
  assert.equal(before.skin[key],0);
  assert.ok(sample(unlock).skin[key]>0);
  if(unlock<719)assert.ok(after.skin[key]>sample(unlock).skin[key]);
  prepared.apply(before,0);
  const earlier=color.array.slice();
  prepared.apply(after,1,1.2,'walk');
  const marked=color.array.slice(),grown=position.array.slice();
  const rev=color.version;
  prepared.apply(after,4,2.1,'idle');
  assert.equal(color.version,rev);
  assert.deepEqual(color.array,marked);
  prepared.apply({...after,skin:{...after.skin,[key]:0}},0);
  let changed=0,maxShift=0;
  for(let i=0;i<color.count;i++){
   if(color.getX(i)!==marked[3*i])changed++;
   maxShift=Math.max(maxShift,Math.abs(grown[3*i]-position.getX(i)),Math.abs(grown[3*i+2]-position.getZ(i)));
  }
  assert.ok(changed>40&&changed<color.count*.36,key+' should be local');
  assert.equal(maxShift>0,key==='claws');
  prepared.apply(before,2);
  assert.deepEqual(color.array,earlier);
  prepared.apply(after,0);
  assert.deepEqual(color.array,marked);
  assert.deepEqual(position.array,grown);
 }
});

import {monitorCamera,visibleDetails} from '../../mobile/src/monitorCamera.ts';
import {OrthographicCamera} from '../../mobile/node_modules/three/build/three.module.js';
test('close-ups track earned regions through movement and rotation, then return to the original view',options,async()=>{
 const model=await openMonitor(file),prepared=prepareMeshPreview(model.scene);
 const camera=new OrthographicCamera(-.616,.616,.56,-.56,.01,10);
 const frame=monitorCamera(camera,prepared),p=new Vector3();
 frame(null);
 const initial=camera.position.clone();
 for(const [id,key,joint] of [[970,'bands','tail_03'],[4273,'claws','frontFootR_02'],
   [3084,'chest','head_01'],[4098,'phoenix','head_04'],[177,'sail','spine_02'],[177,'crown','head_03']]){
  const {history,forms}=await replayMonitor(id);
  const unlock=forms.at(-1)[key].unlockedHour;
  const sample=h=>meshObservation(history[h],forms[h]);
  assert.ok(!visibleDetails(sample(unlock-1)).includes(key));
  const hour=sample(unlock);
  assert.ok(visibleDetails(hour).includes(key));
  for(let i=0;i<8;i++){
   prepared.apply(hour,i,i/4,'walk');
   frame(key);
   camera.updateMatrixWorld(true);
   assert.ok(camera.zoom>1);
   model.scene.getObjectByName(joint).getWorldPosition(p).project(camera);
   assert.ok(Math.abs(p.x)<.95&&Math.abs(p.y)<.95&&Math.abs(p.z)<1,key+' out of view');
  }
  frame(null);
  assert.equal(camera.zoom,1);
  assert.deepEqual(camera.position,initial);
 }
});

test('earned plates attach to the moving skin, grow from their recorded hour and replay exactly',options,async()=>{
 const model=await openMonitor(file,true);
 const body=model.scene.getObjectByProperty('isSkinnedMesh',true);
 const {index,attributes:{position}}=body.geometry;
 const skin=Array.from({length:position.count},()=>new Vector3());
 const triangle=new Triangle(),point=new Vector3(),probe=new Vector3(),other=new Vector3();
 function refreshSkin(){
  for(let i=0;i<skin.length;i++)body.getVertexPosition(i,skin[i]).applyMatrix4(body.matrixWorld);
 }
 function touchesBody(p){
  for(let i=0;i<index.count;i+=3){
   triangle.set(skin[index.getX(i)],skin[index.getX(i+1)],skin[index.getX(i+2)]);
   if(triangle.closestPointToPoint(p,probe).distanceToSquared(p)<.021**2)return true;
  }
  return false;
 }
 for(const [id,key,unlock,count] of [[3084,'chest',231,27],[177,'sail',412,37],[177,'crown',712,25]]){
  const {history,forms}=await replayMonitor(id);
  const sample=h=>meshObservation(history[h],forms[h]);
  const group=model.scene.getObjectByName(key);
  assert.equal(forms.at(-1)[key].unlockedHour,unlock);
  model.frame(sample(unlock-1),0,'still');
  assert.equal(group.visible,false);
  const {position:p,uv}=group.geometry.attributes;
  const stride=p.count/count;
  assert.equal(stride,8*14);
  assert.ok(uv.array.every(n=>n>=0&&n<=1));
  function length(){
   return point.fromBufferAttribute(p,0).distanceTo(other.fromBufferAttribute(p,stride-14));
  }
  model.frame(sample(unlock),0,'still');
  assert.equal(group.visible,true);
  const young=length();
  model.frame(sample(719),0,'still');
  const grown=p.array.slice();
  assert.ok(length()>young*1.4);
  for(const mode of ['idle','walk'])for(let k=0;k<8;k++){
   const {data}=model.frame(sample(719),mode==='idle'?k:k/4,mode);
   assert.ok(data.every(Number.isFinite));
   refreshSkin();
   for(let i=0;i<p.count;i+=stride){
    point.fromBufferAttribute(p,i).lerp(other.fromBufferAttribute(p,i+10),.5);
    assert.ok(touchesBody(point),key+' lost contact at plate '+i/stride);
   }
  }
  model.frame(sample(0),0,'still');
  for(const name of ['crown','chest','sail'])assert.equal(model.scene.getObjectByName(name).visible,false);
  model.frame(sample(719),0,'still');
  assert.deepEqual(p.array,grown);
 }
});
