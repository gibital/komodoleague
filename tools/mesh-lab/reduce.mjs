// Generate independent candidates from the original before rigging.
// Preserve material partitions, UV seams and per-vertex attributes.
import {NodeIO} from '@gltf-transform/core';
import {MeshoptSimplifier as simplify} from 'meshoptimizer';
import {loadReview} from '../creature-review/mesh-review.mjs';

function indicesFor(primitive){
 const source=primitive.getIndices()?.getArray();
 return source?Uint32Array.from(source):Uint32Array.from({length:primitive.getAttribute('POSITION').getCount()},(_,i)=>i);
}

function reducePrimitive(doc,primitive,ratio){
 const pos=primitive.getAttribute('POSITION'),points=pos.getArray(),count=pos.getCount();
 if(primitive.getMode()!==4||pos.getType()!=='VEC3'||!(points instanceof Float32Array))throw Error('Expected float triangle positions');
 const indices=indicesFor(primitive);
 if(!indices.length||indices.length%3||indices.some(i=>i>=count)||!points.every(Number.isFinite))throw Error('Invalid geometry');
 const attributes=primitive.listSemantics().map(key=>[key,primitive.getAttribute(key)]);
 for(const [,a] of attributes){
  if(a.getCount()!==count||!a.getArray()?.every(Number.isFinite))throw Error('Inconsistent attribute data');
 }
 const target=3*Math.max(1,Math.floor(indices.length*ratio/3));
 const guides=attributes.filter(([key])=>['NORMAL','TEXCOORD_0','COLOR_0'].includes(key));
 const weights=guides.flatMap(([key,a])=>Array(a.getElementSize()).fill(key==='NORMAL'?.25:1));
 const stride=weights.length,data=new Float32Array(count*stride);
 let offset=0;
 for(const [,a] of guides){
  const value=[];
  for(let i=0;i<count;i++){
   a.getElement(i,value);
   data.set(value,i*stride+offset);
  }
  offset+=a.getElementSize();
 }
 // Do not force the budget by erasing islands or collapsing across UV seams.
 const [result,error]=stride
  ?simplify.simplifyWithAttributes(indices,points,3,data,stride,weights,null,target,.01)
  :simplify.simplify(indices,points,3,target,.01);
 if(!result.length||result.length%3||result.some(i=>i>=count))throw Error('Invalid reduction');
 const [remap,used]=simplify.compactMesh(result);
 const compact=used<=65535?new Uint16Array(result):result;
 primitive.setIndices(doc.createAccessor().setType('SCALAR').setArray(compact).setBuffer(pos.getBuffer()));
 for(const [key,a] of attributes){
  const size=a.getElementSize(),src=a.getArray(),dest=new src.constructor(used*size);
  for(let i=0;i<remap.length;i++){
   if(remap[i]>=used)continue;
   for(let k=0;k<size;k++)dest[remap[i]*size+k]=src[i*size+k];
  }
  primitive.setAttribute(key,a.clone().setArray(dest));
 }
 return {before:indices.length/3,after:result.length/3,estimatedError:error};
}

export async function reduceMaster(bytes,target){
 if(!Number.isSafeInteger(target)||target<=0)throw Error('Invalid face target');
 const io=new NodeIO();
 const {header}= (await loadReview(bytes)).report;
 const raw=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
 if(header.skins||header.animations.length||header.morphMeshes.length)throw Error('Reduce a static master before adding rigs or animation');
 if(raw.extensionsUsed?.length||raw.extensionsRequired?.length)throw Error('Use a core glTF export to avoid losing extension data');
 if(header.triangles<=target)throw Error('Choose a target below the original count');
 const doc=await io.readBinary(bytes),root=doc.getRoot();
 await simplify.ready;
 const old=root.listAccessors(),parts=[];
 for(const mesh of root.listMeshes())for(const primitive of mesh.listPrimitives()){
  parts.push(reducePrimitive(doc,primitive,target/header.triangles));
 }
 for(const accessor of old)if(accessor.listParents().every(parent=>parent===root))accessor.dispose();
 const output=Buffer.from(await io.writeBinary(doc));
 const {geometry,report}=await loadReview(output);
 if(report.header.triangles!==parts.reduce((sum,p)=>sum+p.after,0)||report.header.materials!==header.materials||report.header.images.length!==header.images.length)throw Error('Export changed model structure');
 return {output,geometry,report,parts};
}
