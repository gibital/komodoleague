import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Box3,BoxGeometry,Group,Mesh,MeshBasicMaterial} from 'three';
import {prepareMeshPreview,meshHourSize} from './meshPreviewPose.ts';
import {leagueFormHistory} from './leagueFormHistory.ts';
import {parseRationalDemoGrowth} from './rationalDemoGrowth.ts';
import {readFileSync} from 'node:fs';

test('hour selection changes scale from the same floor and rotating never moves the feet vertically',()=>{
 const model=new Group(),child=new Mesh(new BoxGeometry(4,1,2),new MeshBasicMaterial());
 child.position.set(300,2,-1);model.add(child);
 const preview=prepareMeshPreview(model);
 assert.equal(preview.faces,12);
 const hour={time:4,maturity:9000,scale:3};
 preview.apply(hour,3);
 const first=new Box3().setFromObject(preview.pivot,true);
 for(let i=0;i<8;i++){
  preview.apply({...hour,maturity:1000,scale:.4},i);
  const box=new Box3().setFromObject(preview.pivot,true);
  assert.ok(Math.abs(box.min.y)<1e-10&&box.max.y<first.max.y);
 }
 preview.apply(hour,3);
 assert.deepEqual(new Box3().setFromObject(preview.pivot,true),first);
 assert.throws(()=>meshHourSize({...hour,scale:Infinity}));
 assert.throws(()=>meshHourSize({...hour,maturity:10001}));
 assert.throws(()=>prepareMeshPreview(new Group()));
});
test('a real 720-observation fixture gives repeatable, bounded sizes in any playback order',()=>{
 const raw=JSON.parse(readFileSync(new URL('./synthetic-hourly-fixture.json',import.meta.url)));
 const {history,start,slotMs}=parseRationalDemoGrowth(raw,raw.entryId);
 const forms=leagueFormHistory(history,start,slotMs??3600000);
 const samples=history.map((s,i)=>({time:s.sampledAtMs,maturity:s.profile.weights.maturity,scale:forms[i].scale}));
 const sizes=samples.map(meshHourSize);
 assert.equal(sizes.length,720);
 assert.ok(new Set(sizes).size>700);
 assert.ok(sizes.every(n=>n>0&&n<=1));
 assert.deepEqual(samples.toReversed().map(meshHourSize).reverse(),sizes);
});
