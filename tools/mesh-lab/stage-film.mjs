import {growthAt} from './review-growth.mjs';
import {once} from 'node:events';
import {openStages,pathFor} from './stage-motion.mjs';
import {adultIris} from './stage-iris.mjs';
const [name,run,kind='film']=process.argv.slice(2);
const {stages,pose}=await openStages(name);
const send=async a=>{if(!process.stdout.write(Buffer.from(a.buffer,a.byteOffset,a.byteLength)))await once(process.stdout,'drain')};
const adultSkin=adultIris(name,stages);
for(const [i,{model}] of stages.entries()){
 await send(new Uint32Array([model.vertices,model.indices.length]));
 await send(model.indices);
 for(const texture of model.textures(i===2?adultSkin:null))await send(texture);
}
const path=await pathFor(Number(run));
let maxError=0;
async function frame(step,i,detail=0){
 const {layers,t,error}=pose(step,i/30,kind==='shapes'?'still':'idle');
 maxError=Math.max(error,maxError);
 const p=step.progress,{scale,pullback}=growthAt(p*50);
 const size=kind==='shapes'?1:scale;
 const distance=(3.32-1.25*detail)*(kind==='shapes'?1:pullback);
 const yaw=.58+.115*Math.sin(i*Math.PI/360)+detail*.27;
 await send(new Float32Array([yaw,.155,distance,(.14+.044*p+.34*detail)*size,(.34+.10*detail)*size,0,0,t*t*(3-2*t)]));
 await send(new Uint32Array([layers.length]));
 for(const {index,out} of layers){
  if(kind!=='shapes')for(let k=0;k<out.length;k+=15)for(let d=0;d<3;d++)out[k+d]*=size;
  await send(new Uint32Array([index]));await send(out);
 }
}
if(kind==='shapes'){
 for(const progress of [0,.25,.5,.75,1,1.25,1.5,1.75,2])await frame({hour:{},progress},0);
}else if(kind==='check'){
 for(const h of [0,100,170,307,433,553,711,712,719])await frame(path[h],h);
}else{
 for(const [i,step] of path.entries())await frame(step,i);
 for(let i=1;i<=90;i++){const u=i/90;await frame(path.at(-1),719+i,u*u*(3-2*u))}
}
console.error('Maximum relative reach error',maxError);
