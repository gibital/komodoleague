import {once} from 'node:events';
import {openMonitor} from './monitor.mjs';
import {replayMonitor} from './replay.mjs';
import {meshObservation} from '../../mobile/src/meshObservation.ts';
import {meshHourSize} from '../../mobile/src/meshPreviewPose.ts';
const [label,kind='inspect',id='177']=process.argv.slice(2);
const model=await openMonitor('artifacts/trio/'+label+'-body.glb',true);
const write=async a=>{if(!process.stdout.write(Buffer.from(a.buffer,a.byteOffset,a.byteLength)))await once(process.stdout,'drain')};
await write(new Uint32Array([model.vertices,model.indices.length]));
await write(model.indices);
for(const texture of model.textures())await write(texture);
const {forms,history}=await replayMonitor(Number(id));
const hours=history.map((h,i)=>meshObservation(h,forms[i]));
let slip=0;
async function frame(hour,seconds,mode,yaw,pitch,dist,x,y,travel=0,scale=1){
 const {data,error}=model.frame(hour,seconds,mode);
 slip=Math.max(slip,error);
 if(scale!==1)for(let k=0;k<data.length;k+=15)for(let d=0;d<3;d++)data[k+d]*=scale;
 await write(new Float32Array([yaw,pitch,dist,x,y,0,travel]));
 await write(data);
}
if(kind==='inspect'){
 await frame({},0,'still',.62,.17,3.45,.13,.28);
 await frame({},0,'still',.03,-1.46,3.6,0,.28);
 await frame({},.46,'walk',2.67,.20,3.52,.10,.29);
 await frame(hours[719],0,'idle',.87,.14,3.36,.37,.33);
}
if(kind==='journey'||kind==='sample'){
 const {juvenileFit}=await import('./trio-growth.mjs');
 const juvenile=await juvenileFit(label.replace(/-adult$/,''));
 if(hours.length!==720)throw Error('Incomplete month');
 for(const [i,hour] of hours.entries()){
  if(kind==='sample'&&![0,90,360,719].includes(i))continue;
  const scale=meshHourSize(hour),t=i/719;
  await frame({...hour,juvenile},i/30,'idle',.68+.23*Math.sin(2*Math.PI*t),.18,3.18,(.17+.075*t)*scale,.34*scale,0,scale);
 }
 const final={...hours[719],juvenile},size=meshHourSize(final);
 for(let i=0;kind==='journey'&&i<150;i++){
  // Ease into the close-up from the exact same pose, view and scale.
  const t=(i+1)/150,u=t*t*(3-2*t),mix=(a,b)=>a+(b-a)*u;
  await frame(final,24+i/30,'idle',mix(.68,.37)+.37*Math.sin(t*Math.PI)**2,mix(.18,.14),
   mix(3.18,1.75),mix(.245*size,.64),mix(.34*size,.45),0,mix(size,1));
 }
}
if(kind==='compare'){
 const {juvenileFit}=await import('./trio-growth.mjs');
 const juvenile=await juvenileFit(label.replace(/-adult$/,''));
 const view=hour=>frame(hour,0,'idle',.64,.15,3.10,.23,.35);
 await view({});
 for(const strategy of process.argv.slice(4)){
  const {history,forms}=await replayMonitor(Number(strategy));
  await view({...meshObservation(history[719],forms[719]),juvenile});
 }
}
if(kind==='crown'){
 const h=hours[719];
 for(const [yaw,pitch,crown] of [[.02,.035,0],[.02,.035,h.crown],[1.05,.13,h.crown],[1.57,.24,h.crown]]){
  const pose={...h,crown};
  model.motion.apply(pose,0,'still');
  const head=model.scene.getObjectByName('head_03');
  const p=head.getWorldPosition(head.position.clone());
  await frame(pose,0,'still',yaw,pitch,1.02,p.x-.048,p.y+.044);
 }
}
console.error(label,'maximum relative IK reach error',slip);
if(kind==='origin'){
 const {juvenileFit}=await import('./trio-growth.mjs');
 const name=label.split('-')[0];
 const pose=label.endsWith('-young')?{}:{...hours[0],juvenile:await juvenileFit(name)};
 await frame(pose,0,'still',.58,.15,3.05,.14,.30);
}
