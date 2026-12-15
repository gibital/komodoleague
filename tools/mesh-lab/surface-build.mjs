import {writeFileSync,readFileSync,renameSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {openStages} from './stage-motion.mjs';
import {fit,landmarkStage} from './surface-fit.mjs';
import {smooth} from './stage-map.mjs';
import {Vector3} from '../../mobile/node_modules/three/build/three.module.js';
import {reviewRigs} from './review-roster.mjs';

// Keep all fine markings in a single UV space. Transfer only broad, low
// frequency pigment changes from corresponding regions in the age scans.
function pigment(a,b,map){
  const sample=(stage,index)=>{
    const pixels=stage.pixels??=stage.model.baseColor();
    const coord=d=>Math.floor(2048*stage.rest[index*15+d])&2047;
    const k=4*(coord(10)+2048*coord(11));
    return new Vector3(pixels[k],pixels[k+1],pixels[k+2]);
  };
  const color=a.representative.map(i=>sample(b,map[i]).sub(sample(a,i)));
  const gain=smooth(color,a.links,95);
  const result=new Float32Array(3*a.indexOf.length);
  for(const [v,i] of a.indexOf.entries()){
    for(let c=0;c<3;c++){
      const d=gain[i].getComponent(c);
      const tint=Math.max(.42,Math.min(1.95,1+d/75));
      result[3*v+c]=tint;
    }
  }
  return result;
}
export async function buildSurface(name,prepared){
  if(!reviewRigs.includes(name))throw Error('Unknown rig');
  const {stages,maps}=prepared??await openStages(name);
  const forms=stages.map(landmarkStage);
  const adult=forms[2];
  // Keep the original adult coordinate system, including its lateral offset.
  for(const form of forms)form.offset-=adult.offset;
  const juvenile=maps[2][1].map;
  const young=juvenile.map(i=>maps[1][0].map[i]);
  const packed=Buffer.concat([
    new Float32Array(forms.map(f=>f.offset)),
    ...[young,juvenile].flatMap((map,i)=>[fit(adult,forms[i]),pigment(adult,forms[i],map)])
  ].map(array=>Buffer.from(array.buffer)));
  return packed.toString('base64');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  for(const name of process.argv.slice(2)){
    const path='auction/review/build/'+name+'.js';
    const original=readFileSync(path,'utf8').split('\ndocument.currentScript.surface=')[0].trimEnd();
    const data=await buildSurface(name);
    writeFileSync(path+'.tmp',original+'\ndocument.currentScript.surface="'+data+'";\n');
    renameSync(path+'.tmp',path);
    console.log(name,data.length);
  }
}
