import {openMonitor} from './monitor.mjs';
import {once} from 'node:events';
const [path,kind='film',fps='30']=process.argv.slice(2);
const model=await openMonitor(path),rate=Number(fps);
const write=async arr=>{if(!process.stdout.write(Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength)))await once(process.stdout,'drain')};
await write(new Uint32Array([model.vertices,model.indices.length]));
await write(model.indices);
for(const pixels of model.textures())await write(pixels);
const smooth=x=>x*x*(3-2*x);
const shots=[
 {duration:8,mode:'idle',camera:t=>[.85-.68*t,.17+.04*t,3.88+.94*t,.30-.30*t,.355,0,0]},
 {duration:6,mode:'walk',camera:t=>[2.96-.68*t,.19-.08*t,4.85-.74*t,.04+.25*t,.335,0,t*3*.19*.705/.69]},
 {duration:8,mode:'idle',camera:t=>[1.39-.78*t,.10+.10*t,1.64+.63*t,.94-.20*t,.493,-.01,0]},
];
const sample=kind==='sample';
let maxError=0;
for(const {duration,mode,camera} of shots){
 const frames=sample?3:duration*rate;
 for(let i=0;i<frames;i++){
  const progress=sample?[0,.44,.94][i]:i/frames;
  const {data,error}=model.frame({},progress*duration,mode);
  maxError=Math.max(maxError,error);
  const lens=camera(smooth(progress));
  if(mode==='walk')lens[6]=progress*3*.19*.705/.69;
  await write(new Float32Array(lens));await write(data);
 }
}
console.error('Maximum relative reach error',maxError);
