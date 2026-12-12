import {readFile,writeFile} from 'node:fs/promises';
import {NodeIO} from '@gltf-transform/core';
import {openMonitor,vertexStride} from './monitor.mjs';
import {idleDuration,walkDuration} from '../../mobile/src/monitorMotion.ts';
import {loadReview} from '../creature-review/mesh-review.mjs';

import {Quaternion,Vector3} from '../../mobile/node_modules/three/build/three.module.js';
import {meshObservation} from '../../mobile/src/meshObservation.ts';
import {replayMonitor} from './replay.mjs';
import {bakePlates} from './bake-plates.mjs';

const [input,out,strategy,slot='719',juvenileName]=process.argv.slice(2);
const evolved=strategy!==undefined;
let hour={};
if(evolved){
 const {history,forms}=await replayMonitor(Number(strategy));
 if(!history[slot])throw Error('Unknown recorded hour');
 hour=meshObservation(history[slot],forms[slot]);
 if(juvenileName){
  const {juvenileFit}=await import('./trio-growth.mjs');
  hour.juvenile=await juvenileFit(juvenileName);
 }
}
if(!input||!out)throw Error('Provide source and new output GLB');
const io=new NodeIO(),model=await openMonitor(input,evolved);
const doc=await io.readBinary(await readFile(input)),root=doc.getRoot();
const buffer=root.listBuffers()[0],original=root.listAnimations();
const accessors=new Set();
for(const a of original){
 for(const s of a.listSamplers()){accessors.add(s.getInput());accessors.add(s.getOutput());s.dispose()}
 for(const c of a.listChannels())c.dispose();
 a.dispose();
}
for(const item of accessors)if(item.listParents().every(parent=>parent===root))item.dispose();
// The supplied rig has nonzero joint IDs in unused influence slots.
// Canonicalize those references on the export copy, preserving every weight.
for(const mesh of root.listMeshes())for(const primitive of mesh.listPrimitives()){
 const joints=primitive.getAttribute('JOINTS_0')?.getArray();
 const weights=primitive.getAttribute('WEIGHTS_0')?.getArray();
 if(joints&&weights)for(let i=0;i<weights.length;i++)if(weights[i]===0)joints[i]=0;
}
for(const item of root.listAccessors())if(item.listParents().every(parent=>parent===root))item.dispose();
const accessor=(type,data)=>doc.createAccessor().setType(type).setArray(new Float32Array(data)).setBuffer(buffer);
const {ranges,tracks:plateTracks}=evolved?bakePlates(doc,model,hour):{ranges:[[0,model.vertices]],tracks:[]};
const anchor=new Vector3(),rotation=new Quaternion();
for(const [name,mode,duration] of [['Idle','idle',idleDuration],['Walk','walk',walkDuration]]){
 const clip=doc.createAnimation(name),count=duration*30;
 const timeline=accessor('SCALAR',Array.from({length:count+1},(_,i)=>i/30));
 const tracks=model.motion.joints.flatMap(({bone})=>{
  const nodes=root.listNodes().filter(n=>n.getName()===(bone.userData.name??bone.name));
  if(nodes.length!==1)throw Error('Missing or ambiguous rig node '+bone.name);
  return ['rotation','translation'].map(path=>({bone,node:nodes[0],path,samples:[]}));
 });
 for(const {plate,node} of plateTracks)for(const path of ['rotation','translation'])tracks.push({plate,node,path,samples:[]});
 for(let i=0;i<=count;i++){
  model.motion.apply(hour,i/30,mode);
  for(const {bone,plate,path,samples} of tracks){
   const values=(plate?(path==='translation'?plate.anchor(anchor):plate.rotation(rotation)):
     (path==='translation'?bone.position:bone.quaternion)).toArray();
   if(path==='rotation'&&samples.length&&values.reduce((dot,n,k)=>dot+n*samples[samples.length-4+k],0)<0)for(let j=0;j<4;j++)values[j]*=-1;
   samples.push(...values);
  }
 }
 for(const {node,path,samples} of tracks){
  const stride=path==='translation'?3:4;
  if(!samples.some((v,k)=>Math.abs(v-samples[k%stride])>1e-6))continue;
  if(samples.slice(-stride).some((v,k)=>Math.abs(v-samples[k])>1e-5))throw Error('Open animation loop');
  const sampler=doc.createAnimationSampler().setInput(timeline).setOutput(accessor('VEC'+stride,samples)).setInterpolation('LINEAR');
  clip.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
 }
}
const bytes=Buffer.from(await io.writeBinary(doc));
const {report,sampleClip}=await loadReview(bytes);
if(report.header.animations.map(a=>a.name).join(',')!=='Idle,Walk')throw Error('Missing motion');
for(const [i,mode,duration] of [[0,'idle',idleDuration],[1,'walk',walkDuration]]){
 let maximum=0;
 for(const phase of [0,1/6,.25,.5,.75,29/30]){
  const {positions}=sampleClip(i,phase),{data}=model.frame(hour,duration*phase,mode);
  let cursor=0;
  for(const [offset,count] of ranges)for(let j=0;j<count*3;j++){
   const expected=data[(offset+Math.floor(j/3))*vertexStride+j%3];
   maximum=Math.max(maximum,Math.abs(positions[cursor++]-expected));
  }
  if(cursor!==positions.length||!Number.isFinite(maximum))throw Error('Invalid reimported vertex stream');
 }
 console.log({mode,maximum});
 if(maximum>1e-5)throw Error('Reimported pose mismatch');
}
await writeFile(out,bytes,{flag:'wx'});
console.log(report.header.animations,report.header.images.length,report.header.triangles);
