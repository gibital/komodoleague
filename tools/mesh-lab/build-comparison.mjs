// Pipe the four views per hour through studio, then through the "label" pass.
import {once} from 'node:events';
import {filmType} from './film-type.mjs';
import {openMonitor} from './monitor.mjs';
import {meshObservation} from '../../mobile/src/meshObservation.ts';
import {replayMonitor} from './replay.mjs';
import {recordedEquityBps} from '../../mobile/src/recordedEquityBps.ts';

const [mode,path]=process.argv.slice(2);
const width=800,height=450;
const write=async arr=>{
 if(!process.stdout.write(Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength)))await once(process.stdout,'drain');
};
const runs=[];
for(const id of [0,3333,177]){
 const {history,forms}=await replayMonitor(id);
 if(history.length!==720)throw Error('Expected a full season');
 runs.push(history.map((sample,h)=>({
  id,ret:(recordedEquityBps(sample)-10000)/100,
  ...meshObservation(sample,forms[h])
 })));
}
const views=h=>[runs[0][0],...runs.map(run=>run[h])];
if(mode==='render'||mode==='sample'){
 const model=await openMonitor(path,true);
 await write(new Uint32Array([model.vertices,model.indices.length]));
 await write(model.indices);
 for(const pixels of model.textures())await write(pixels);
 const camera=new Float32Array([.55,.155,4.97,.055,.355,0,0]);
 for(const h of mode==='sample'?[719]:runs[0].keys()){
  for(const sample of views(h)){
   const {data,error}=model.frame(sample,h/30,'idle');
   if(error>.001)throw Error('Unreachable foot target');
   await write(camera);
   await write(data);
  }
 }
}else if(mode==='label'||mode==='still'){
 const {label,frame,draw,digits,gold,ivory,mint}=filmType(width,height);
 let n=0,used=0;
 for await(const chunk of process.stdin){
  let offset=0;
  while(offset<chunk.length){
   const count=Math.min(chunk.length-offset,frame.length-used);
   chunk.copy(frame,used,offset,offset+count);used+=count;offset+=count;
   if(used!==frame.length)continue;
   const h=mode==='still'?719:Math.floor(n/4),i=n%4;
   const {id,ret}=views(h)[i];
   draw(label(i?'SIMULATION  /  '+String(id).padStart(4,'0'):'KOMODO LEAGUE',15),27,15,gold);
   draw(label(i?'Hour':'Hatchling',24,'Georgia'),26,36,ivory);
   if(i){
    digits(String(h).padStart(3,'0'),91,39,ivory);
    digits((ret>=0?'+':'')+ret.toFixed(2)+'%',635,30,ret<0?[246,164,129]:mint);
   }else draw(label('FIXED START  /  MATCHED SCALE',14),505,23,ivory);
   for(let x=0;x<width;x++)for(let y=height-4;y<height;y++){
    frame.set(i&&x/width<(h+1)/720?gold:[36,57,56],(y*width+x)*3);
   }
   await write(frame);
   used=0;n++;
  }
 }
 if(used||n!==(mode==='still'?4:2880))throw Error('Incomplete frame stream');
}else throw Error('Expected render, label, sample or still');
