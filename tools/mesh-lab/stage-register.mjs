import {openMonitor} from './monitor.mjs';
import {describe,register} from './stage-map.mjs';
import {writeFileSync} from 'node:fs';
import {serialize} from 'node:v8';
import {createHash} from 'node:crypto';
const name=process.argv[2]??'mosaic';
const stages=[];
for(const age of ['young','juvenile','adult']){
 const model=await openMonitor('artifacts/trio/'+name+'-'+age+'-body.glb',true);
 const a=describe(model);
 const rest=model.frame({},0,'still').data.slice();
 stages.push({...a,rest});
}
const buffers=stages.map(({indexOf,rest})=>({indexOf:Uint32Array.from(indexOf),hash:createHash('sha256').update(rest).digest('hex')}));
for(const [i,j] of [[0,1],[1,0],[1,2],[2,1]]){
 const a=stages[i],b=stages[j],{matched,residual,coarse,broad}=register(a,b);
 const delta=new Float32Array(3*a.indexOf.length),map=new Uint32Array(a.indexOf.length),excess=new Float32Array(delta.length);
 for(let v=0;v<map.length;v++){
  const k=a.indexOf[v],m=matched[k];
  map[v]=m;
  for(let d=0;d<3;d++){
   delta[3*v+d]=b.rest[15*m+d]+residual[3*k+d]-a.rest[15*v+d];
   // Only broad development of torso, shoulders and head continues beyond maturity.
   // Protect the ground contacts and stop fine features from inverting.
   const p=a.p[k],w=Math.max(0,Math.min(1,(p.y-.105)/.22));
   excess[3*v+d]=w*(.68*broad[k].getComponent(d)+.32*coarse[k].getComponent(d));
  }
 }
 buffers[i][j]={delta,map,excess};
}
writeFileSync('artifacts/trio/'+name+'.morph',serialize(buffers));
