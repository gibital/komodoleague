import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {NodeIO} from '@gltf-transform/core';
import {requestFor,reserved} from './meshy.mjs';
import {reviewRigs} from './review-roster.mjs';
import {juvenileFit} from './trio-growth.mjs';
import {openMonitor} from './monitor.mjs';
import {monitorBuild} from '../../mobile/src/monitorBuild.ts';
import {prepareMeshPreview} from '../../mobile/src/meshPreviewPose.ts';
import {meshObservation} from '../../mobile/src/meshObservation.ts';
import {replayMonitor} from './replay.mjs';

const names=['pumice','fresco','mosaic'];
test('one instruction per age, with no paid requests during tests',()=>{
 for(const age of ['young','adult']){
  const plates=names.map(n=>requestFor('plate',n,age));
  assert.equal(new Set(plates.map(p=>p.prompt)).size,1);
  assert.equal(new Set(plates.map(p=>p.reference_image_urls[0])).size,3);
 }
 assert.throws(()=>requestFor('rig','fresco','adult',{id:'x',status:'PENDING'}));
 assert.throws(()=>requestFor('mesh','other','adult'));
 assert.equal(reserved([{stage:'rig',charge:10},{stage:'plate'},{stage:'mesh'}]),54);
});
test('catalog rigs use the matching creature and age without calling Meshy',()=>{
 for(const name of reviewRigs.filter(n=>!names.includes(n))){
  for(const [age,concept] of [['young','hatchling'],['juvenile','juvenile'],['adult','adult']]){
   const plate=requestFor('plate',name,age);
   const bytes=readFileSync('auction/review/stages/'+name+'-'+concept+'.webp');
   assert.ok(plate.reference_image_urls[0]==='data:image/webp;base64,'+bytes.toString('base64'),name+' '+age);
   assert.equal(requestFor('rig',name,age,{id:'local',status:'SUCCEEDED'}).animation_type,'quadruped');
  }
 }
});
test('juvenile measurements converge to adult form without changing the journal',()=>{
 const juvenile={spine:.8,shoulders:.72,head:1.2,waist:.86};
 const h={scale:1,maturity:0,build:{lean:0,haunch:0,holdingsFlank:0,response:0}};
 const initial=monitorBuild({...h,juvenile});
 for(const k of Object.keys(juvenile))assert.equal(initial[k],juvenile[k]);
 h.maturity=10000;
 assert.deepEqual(monitorBuild({...h,juvenile}),monitorBuild(h));
 assert.throws(()=>monitorBuild({...h,juvenile:{...juvenile,head:Infinity}}));
});
test('film strategies unlock the displayed traits at their recorded hours',async()=>{
 for(const [id,key,hour] of [[1077,'bands',96],[3084,'chest',231],[177,'sail',412],[177,'crown',712]]){
  const {forms,history}=await replayMonitor(id);
  assert.equal(forms.length,720);
  assert.equal(forms.findIndex(f=>f[key].strength>0),hour);
  for(const [i,h] of history.entries())assert.ok(monitorBuild(meshObservation(h,forms[i])));
 }
});
const local={skip:!existsSync('artifacts/trio/playable/mosaic-final.glb')&&'Requires local Meshy results'};
test('six body exports agree on joint names and both animations survive all nine exports',local,async()=>{
 const io=new NodeIO();
 let namesOfJoints;
 for(const n of names){
  const fit=await juvenileFit(n);
  assert.ok(fit.head>1&&fit.waist<1&&fit.shoulders<1);
  for(const stage of ['young','adult','final']){
   const r=(await io.read('artifacts/trio/playable/'+n+'-'+stage+'.glb')).getRoot();
   const joints=r.listSkins()[0].listJoints().map(j=>j.getName());
   assert.equal(new Set(joints).size,34);
   namesOfJoints??=joints;
   assert.deepEqual(joints,namesOfJoints);
   assert.deepEqual(r.listAnimations().map(a=>a.getName()),['Idle','Walk']);
  }
 }
});
test('staged local GLB carries its own measurements into the native preview controller',{skip:!existsSync('mobile/.mesh-preview/mosaic.glb')},async()=>{
 const {scene}=await openMonitor('mobile/.mesh-preview/mosaic.glb');
 assert.deepEqual(scene.userData.komodoJuvenile,await juvenileFit('mosaic'));
 const preview=prepareMeshPreview(scene);
 assert.ok(preview.animated);
 const {forms,history}=await replayMonitor(177);
 for(const i of [0,411,412,711,712,719,0])preview.apply(meshObservation(history[i],forms[i]),2,.42,'walk');
});
test('hatchling stance fades out and crown roots stay posterior to the eye region',local,async()=>{
 const {history,forms}=await replayMonitor(177);
 for(const name of names){
  const juvenile=await juvenileFit(name);
  const hour=i=>({...meshObservation(history[i],forms[i]),juvenile});
  assert.equal(monitorBuild(hour(0)).frontHeight,juvenile.stance.front);
  assert.equal(monitorBuild(hour(0)).neckRise,juvenile.stance.rise);
  const adult={...hour(719),maturity:10000};
  assert.deepEqual(monitorBuild(adult),monitorBuild({...adult,juvenile:undefined}));
  const model=await openMonitor('artifacts/trio/'+name+'-adult-body.glb',true);
  const crown=model.ornaments.find(o=>o.mesh.name==='crown');
  const skull=model.scene.getObjectByName('head_03'),nape=model.scene.getObjectByName('head_02');
  const world=node=>node.getWorldPosition(node.position.clone());
  for(const [i,mode] of [[711,'still'],[712,'idle'],[719,'walk'],[719,'idle']]){
   model.frame(hour(i),.52,mode);
   assert.equal(crown.mesh.visible,i>=712);
   if(i<712)continue;
   const eye=world(skull),back=world(nape).sub(eye);
   back.y=0;
   assert.equal(crown.plates.length,25);
   for(const plate of crown.plates){
    const anchor=plate.anchor(eye.clone());
    assert.ok(anchor.sub(eye).dot(back)>0,name+' crown root crossed skull plane at '+i);
   }
  }
 }
});
