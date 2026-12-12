import {openMonitor,vertexStride} from './monitor.mjs';
import {once} from 'node:events';
import {meshObservation} from '../../mobile/src/meshObservation.ts';
import {replayMonitor} from './replay.mjs';
import {meshHourSize} from '../../mobile/src/meshPreviewPose.ts';
const [path,kind='sample']=process.argv.slice(2);
const {history,forms}=await replayMonitor(Number(process.argv[5]??177));
const model=await openMonitor(path,true);
const write=async arr=>{if(!process.stdout.write(Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength)))await once(process.stdout,'drain')};
await write(new Uint32Array([model.vertices,model.indices.length]));
await write(model.indices);
for(const pixels of model.textures())await write(pixels);
const checkpoints=[0,411,412,414,420,500,600,713,719];
let maxError=0;
for(const h of kind==='sample'?checkpoints:history.keys()){
 const sample=history[h],form=forms[h],sail=form.sail.strength;
 const hour=meshObservation(sample,form);
 const {data,error}=model.frame(hour,h/30,'idle');
 maxError=Math.max(maxError,error);
 const size=meshHourSize(hour);
 for(let i=0;i<data.length;i+=vertexStride)for(let j=0;j<3;j++)data[i+j]*=size;
 if(checkpoints.includes(h))console.error({h,size,sail});
 await write(new Float32Array([.58+.22*Math.sin(h/719*2*Math.PI),.165,4.97,.055,.355,0,0]));
 await write(data);
}
console.error({maxError});
