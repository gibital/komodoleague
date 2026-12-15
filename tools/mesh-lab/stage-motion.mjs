import {openMonitor,vertexStride as stride} from './monitor.mjs';
import {createHash} from 'node:crypto';
import {deserialize} from 'node:v8';
import {readFileSync} from 'node:fs';
import {stageLimit,stageProgress} from '../../mobile/src/stageProgress.ts';
import {meshObservation} from '../../mobile/src/meshObservation.ts';
import {replayMonitor} from './replay.mjs';

export async function pathFor(id){
 const run=id?await replayMonitor(id):null;
 const returns=run?run.history.map(h=>h.signals.portfolio.returnBps):Array(720).fill(0);
 return stageProgress(returns).map((progress,i)=>{
  const hour=run?meshObservation(run.history[i],run.forms[i]):{};
  // Age is already in the three authored meshes. Apply trading effects only.
  if(hour.build)hour.riggedStage=true;
  return {hour,progress,bps:returns[i]};
 });
}
export async function openStages(name){
 const maps=deserialize(readFileSync('artifacts/trio/'+name+'.morph'));
 const stages=[];
 for(const [i,age] of ['young','juvenile','adult'].entries()){
  const model=await openMonitor('artifacts/trio/'+name+'-'+age+'-body.glb',true);
  const rest=model.frame({},0,'still').data.slice();
  if(createHash('sha256').update(rest).digest('hex')!==maps[i].hash)throw Error('Regenerate surface maps');
  stages.push({model,rest,buffer:new Float32Array(rest.length)});
 }
 function pose({hour,progress:p},seconds,mode='idle'){
  if(!Number.isFinite(p)||p<0||p>stageLimit)throw Error('Invalid progress');
  const a=p<1?0:1,b=a+1,t=Math.min(1,p-a),excess=Math.max(0,p-2);
  const left=t<1?stages[a].model.frame(hour,seconds,mode):null;
  const right=t>0?stages[b].model.frame(hour,seconds,mode):null;
  function shift(i,j,weight,src,dst){
   const {map,delta,excess:extra}=maps[i][j];
   const {buffer:out,rest}=stages[i],other=stages[j].rest;
   out.set(src);
   // Interpolate the registered bind displacement AND the two independent
   // skinning solutions. At each integer the exact respective rig owns the pose.
   for(let v=0;v<map.length;v++){
    const x=stride*v,y=stride*map[v];
    for(let k=0;k<3;k++){
     const change=weight?delta[v*3+k]+(dst[y+k]-other[y+k])-(src[x+k]-rest[x+k]):0;
     out[x+k]+=weight*change-excess*extra[v*3+k];
    }
    if(weight)for(let k=3;k<6;k++)out[x+k]+=(dst[y+k]-out[x+k])*weight;
   }
   // The fixed-topology ornament stream follows its paired anchors.
   const size=src.length-map.length*stride;
   if(weight&&size===dst.length-maps[j].indexOf.length*stride){
    for(let v=0;v<size;v+=stride)for(let k=0;k<6;k++){
     const x=src.length-size+v+k,y=dst.length-size+v+k;
     out[x]+=weight*(dst[y]-out[x]);
    }
   }
   if(excess){
    // Carry the extrapolated surface displacement through the ornament roots.
    const attachments=stages[i].attachments??=nearestRoots(stages[i].model,rest,map.length);
    for(let v=map.length;v<out.length/stride;v++){
     const root=attachments[v-map.length];
     if(root<0||out[v*stride+9]===0)continue;
     for(let k=0;k<3;k++)out[v*stride+k]-=excess*extra[root*3+k];
    }
   }
   return {index:i,out};
  }
  const layers=[];
  if(left)layers.push(shift(a,b,t,left.data,right?.data));
  if(right)layers.push(shift(b,a,1-t,right.data,left?.data));
  return {layers,t,error:Math.max(left?.error??0,right?.error??0)};
 }
 return {stages,pose,maps};
}
function nearestRoots(model,rest,count){
 // Use bind-pose skin anchors. Refresh the pose on the next request.
 model.frame({sail:1,crown:1,skin:{bands:0,chest:1,claws:0,phoenix:0,mark:0,accent:0},maturity:10000},0,'still');
 const roots=[];
 for(const {plates,mesh} of model.ornaments){
  const n=mesh.geometry.attributes.position.count/plates.length;
  for(const plate of plates){
   const p=plate.anchor(plate.length.clone());
   let best=Infinity,index=-1;
   for(let i=0;i<count;i++){
    const d=(rest[stride*i]-p.x)**2+(rest[stride*i+1]-p.y)**2+(rest[stride*i+2]-p.z)**2;
    if(d<best){best=d;index=i}
   }
   for(let j=0;j<n;j++)roots.push(index);
  }
 }
 return roots;
}
