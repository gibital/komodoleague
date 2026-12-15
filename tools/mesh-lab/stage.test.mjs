import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {stageProgress} from '../../mobile/src/stageProgress.ts';
import {openStages,pathFor} from './stage-motion.mjs';
import {adultIris,eyeSamples,pigment} from './stage-iris.mjs';
import {reviewRigs} from './review-roster.mjs';

test('Mosaic keeps the hatchling orange on both adult irises and preserves the rest of the skin',
 {skip:!existsSync('artifacts/trio/mosaic.morph')},async()=>{
  const {stages}=await openStages('mosaic');
  const corrected=adultIris('mosaic',stages);
  const reference=pigment(eyeSamples(stages[0]));
  const {eyes,pixels}=eyeSamples(stages[2]);
  for(const samples of eyes){
   const color=pigment({pixels:corrected,eyes:[samples]});
   for(let c=0;c<3;c++)assert.ok(Math.abs(color[c]-reference[c])<25,
    'adult iris '+color+' differs from hatchling '+reference);
   for(const {offset,distance,light} of samples){
    if(distance<=.32||light<=28||light>=218)continue;
    pixels.set(corrected.subarray(offset,offset+3),offset);
   }
  }
  assert.ok(pixels.equals(corrected),'pupil, highlights or skin outside the iris changed');
  for(const name of ['pumice','fresco'])assert.equal(adultIris(name,stages),null);
 });
test('age continues in a drawdown, flat reaches adult and strong performance exceeds it',async()=>{
 const paths=await Promise.all([1077,0,177].map(pathFor));
 for(const path of paths){
  assert.equal(path.length,720);
  assert.equal(path[0].progress,0);
  for(let i=1;i<720;i++){
   const change=path[i].progress-path[i-1].progress;
   assert.ok(change>0&&change<.005);
  }
 }
 assert.ok(paths[0].at(-1).progress<1.3);
 assert.equal(paths[1].at(-1).progress,2);
 assert.ok(paths[2].at(-1).progress>2.5);
 assert.equal(paths[2].findIndex(x=>x.progress>=2),553);
 assert.throws(()=>stageProgress([NaN]));
 const data=paths[2].map(s=>s.bps);
 assert.deepEqual(stageProgress(data.slice(0,200)),stageProgress(data).slice(0,200));
});
for(const name of reviewRigs){
 test(name+' uses every source rig exactly, with continuous 3D motion at the juvenile boundary',
 {skip:!existsSync('artifacts/trio/'+name+'.morph')},async()=>{
  const {stages,pose}=await openStages(name);
  const frame=progress=>pose({hour:{},progress},0,'still').layers;
  for(const [i,{rest}] of stages.entries()){
   const layers=frame(i);
   assert.equal(layers.length,1);
   assert.equal(layers[0].index,i);
   assert.deepEqual(layers[0].out,rest);
  }
  for(const p of [.5,1.5]){
   const layers=frame(p);
   assert.equal(layers.length,2);
   for(const {index,out} of layers){
    const {rest}=stages[index];
    let change=0;
    for(let k=0;k<out.length;k+=15)change+=Math.abs(out[k]-rest[k]);
    assert.ok(change>50&&out.every(Number.isFinite));
   }
  }
  const before=frame(.99999)[1].out.slice(),after=frame(1.00001)[0].out;
  for(let k=0;k<before.length;k+=15)for(let d=0;d<3;d++)assert.ok(Math.abs(before[k+d]-after[k+d])<1e-5);
  const grown=frame(2.55)[0].out;
  let max=0;
  for(let i=0;i<grown.length;i+=15){
   const d=Math.abs(grown[i]-stages[2].rest[i]);
   if(stages[2].rest[i+1]<.1)assert.equal(d,0);
   max=Math.max(max,d);
  }
  assert.ok(max>.002);
 });
}
