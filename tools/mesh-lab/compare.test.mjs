import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NodeIO} from '@gltf-transform/core';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fixture} from './fixture.mjs';
import {compare,difference} from './compare.mjs';
import {reduceMaster} from './reduce.mjs';
import {clayView} from '../creature-review/mesh-clay.mjs';
import {loadReview} from '../creature-review/mesh-review.mjs';

test('static reduction keeps the source unchanged, transformed positions, normals, UVs and material',async()=>{
 const master=await fixture(),original=Buffer.from(master),io=new NodeIO();
 const reduced=await reduceMaster(master,3000);
 assert.deepEqual(master,original);
 assert.ok(reduced.report.header.triangles<=3000&&reduced.report.header.triangles>2500);
 assert.equal(reduced.report.connectivity.positionComponents,1);
 assert.ok(reduced.output.length<master.length);
 assert.deepEqual((await reduceMaster(master,3000)).output,reduced.output);
 const doc=await io.readBinary(reduced.output),node=doc.getRoot().listNodes()[0];
 assert.deepEqual(node.getTranslation(),[3,1,2]);
 const primitive=node.getMesh().listPrimitives()[0];
 assert.equal(primitive.getMaterial().getName(),'Test');
 const p=primitive.getAttribute('POSITION');
 for(const key of ['NORMAL','TEXCOORD_0'])assert.equal(primitive.getAttribute(key).getCount(),p.getCount());
 assert.ok(primitive.getIndices().getArray().every(i=>i<p.getCount()));
 const uv=primitive.getAttribute('TEXCOORD_0'),norm=primitive.getAttribute('NORMAL');
 for(let i=0;i<p.getCount();i++){
  const [u,v]=uv.getElement(i,[]),[x,y,z]=norm.getElement(i,[]);
  assert.ok(Math.abs(Math.cos(v*Math.PI)-y)<1e-5);
  assert.ok(Math.abs(Math.sin(u*Math.PI*2)*Math.sin(v*Math.PI)-z)<1e-5);
  assert.ok(Math.abs(x*x+y*y+z*z-1)<1e-5);
 }
});
test('fixed camera exposes changes that per-model autoframing hides',async()=>{
 const {geometry}=await loadReview(await fixture());
 const shifted={...geometry,positions:geometry.positions.map((p,i)=>p+(i%3===0?.5:0))};
 const a=clayView(geometry,[0,0],400,300);
 const b=clayView(shifted,[0,0],400,300,a.camera);
 assert.equal(difference(a.image,a.image).outlineChanged,0);
 assert.ok(difference(a.image,b.image).outlineChanged>.1);
});
test('independent candidates, measurements and angle switches reference the actual files',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'komodo-mesh-check-'));
 try{
  const input=join(tmp,'source.glb'),bytes=await fixture(32,16);
  await writeFile(input,bytes);
  const {folder,entries}=await compare(input,tmp,[1000,500]);
  assert.deepEqual(entries.map(e=>e.target),[null,500]);
  assert.equal(Object.keys(entries[1].views).length,8);
  assert.ok(entries[1].views.oblique.outlineChanged<.02);
  assert.deepEqual(await readFile(input),bytes);
  assert.equal((await loadReview(await readFile(join(folder,'lod500.glb')))).report.header.sha256,entries[1].sha256);
  const html=await readFile(join(folder,'index.html'),'utf8');
  assert.ok(html.includes('lod500-positiveZ-diff.png'));
  assert.ok(html.includes('data-angle="below"'));
 }finally{await rm(tmp,{recursive:true,force:true})}
});
