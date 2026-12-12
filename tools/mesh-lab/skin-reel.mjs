// Offline review of actual events in four selected swing-v1 histories.
// The close-up cameras are per body region. They never affect the mesh.
import {once} from 'node:events';
import {openMonitor} from './monitor.mjs';
import {filmType} from './film-type.mjs';
import {replayMonitor} from './replay.mjs';
import {meshObservation} from '../../mobile/src/meshObservation.ts';
import {leagueTraits} from '../../mobile/src/decisionTraits.ts';

const [mode,path,study]=process.argv.slice(2);
const sample=mode==='sample'||mode==='still';
const width=1280,height=720,frames=180;
const armor=study==='armor';
const shots=armor?[
 [3084,'chest','Recovering the previous peak',[1.22,.045,2.45,.835,.393,0,0]],
 [177,'sail','Holding three times the opening value for 24 hours',[.36,.27,3.43,.37,.371,0,0]],
 [177,'crown','Reaching twelve times the opening value',[.84,.11,2.13,1.018,.783,0,0]],
 [177,'crown','Final form with Sun sail and Solar crown',[.71,.11,4.84,.135,.404,0,0],true]
]:[
 [970,'bands','A sharp daily loss',[.14,.24,2.92,-.65,.21,.08,0]],
 [4273,'claws','A defensive move to cash',[.82,.25,1.68,.80,.15,.12,0]],
 [3084,'chest','A recovery to the previous peak',[1.1,.10,2.37,.815,.414,0,0]],
 [4098,'phoenix','A recovery from a deeper loss',[.94,.19,1.87,1.04,.61,.02,0]]
];
const timeline=[];
for(const [id,key,reason,camera,final] of shots){
 const {history,forms}=await replayMonitor(id);
 const unlock=forms.at(-1)[key].unlockedHour;
 if(unlock===null)throw Error('Selected run no longer earns '+key);
 for(const n of sample?[0,frames-1]:Array.from({length:frames},(_,i)=>i)){
  const h=final?719:Math.min(719,unlock-4+Math.floor(n/10));
  const lens=camera.slice();
  if(!sample&&armor){
   const t=n/(frames-1);
   if(final)lens[0]+=.39-.66*t;
   else lens[0]+=.25-.55*t;
  }
  const {strength}=forms[h][key];
  timeline.push({name:leagueTraits[key].name,id,h,reason,unlock,strength,camera:lens,final,
   hour:meshObservation(history[h],forms[h]),seconds:sample?0:n/30,motion:sample?'still':final?'walk':'idle'});
 }
}
async function write(arr){
 if(!process.stdout.write(Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength)))await once(process.stdout,'drain');
}
if(mode==='render'||mode==='sample'){
 const model=await openMonitor(path,true);
 await write(new Uint32Array([model.vertices,model.indices.length]));
 await write(model.indices);
 for(const pixels of model.textures())await write(pixels);
 for(const {camera,hour,seconds,motion} of timeline){
  const {data,error}=model.frame(hour,seconds,motion);
  if(error>.001)throw Error('Unreachable foot target');
  await write(new Float32Array(camera));
  await write(data);
 }
}else if(mode==='label'||mode==='still'){
 const {frame,label,draw,digits,ivory,gold,mint}=filmType(width,height);
 let used=0,n=0;
 for await(const chunk of process.stdin){
  let offset=0;
  while(offset<chunk.length){
   const count=Math.min(chunk.length-offset,frame.length-used);
   chunk.copy(frame,used,offset,offset+count);used+=count;offset+=count;
   if(used!==frame.length)continue;
   const {name,id,h,reason,strength,unlock,final}=timeline[n++];
   for(let y=0;y<height;y++){
    const alpha=Math.min(1,.18+y/154,.12+(height-y)/108);
    if(alpha===1)continue;
    for(let k=y*width*3;k<(y+1)*width*3;k++)frame[k]*=alpha;
   }
   draw(label('KOMODO LEAGUE     /     SIMULATION '+String(id).padStart(4,'0'),19),45,17,gold);
   draw(label(final?'Sentinel':name,46,'Georgia'),43,39,ivory);
   draw(label('HOUR',18),1074,26,ivory);
   digits(String(h).padStart(3,'0'),1146,24,ivory);
   draw(label(reason,24,'Georgia'),45,637,ivory);
   draw(label(h<unlock?'BEFORE':'EARNED AT HOUR '+unlock,18),945,645,h<unlock?ivory:mint);
   for(let x=0;x<width;x++)for(let y=height-6;y<height;y++)frame.set(x/width<strength?gold:[31,52,51],(y*width+x)*3);
   await write(frame);
   used=0;
  }
 }
 if(used||n!==timeline.length)throw Error('Incomplete frame stream');
}else throw Error('Expected render, sample, label or still');
