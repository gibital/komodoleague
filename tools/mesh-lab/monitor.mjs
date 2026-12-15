import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {GLTFLoader} from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import {Vector3,MeshBasicMaterial,Matrix4} from '../../mobile/node_modules/three/build/three.module.js';
import {plateTexture} from '../../mobile/src/plateTexture.ts';
import {monitorOrnaments} from '../../mobile/src/monitorOrnaments.ts';
import {monitorMotion} from '../../mobile/src/monitorMotion.ts';
import {loadReview} from '../creature-review/mesh-review.mjs';
const {PNG}=createRequire(new URL('../../mobile/package.json',import.meta.url))('pngjs');
export const vertexStride=15;
export async function openMonitor(path,withOrnaments=false){
 const bytes=readFileSync(path);
 const {report}=await loadReview(bytes);
 const json=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
 const {scene}=await new GLTFLoader().register(()=>({name:'geometry',loadMaterial:async()=>new MeshBasicMaterial()})).parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
 const motion=monitorMotion(scene);
 let mesh;
 scene.traverse(o=>{if(o.isSkinnedMesh)mesh=o});
 if(!motion||!mesh||report.header.primitives!==1||!mesh.geometry.index)throw Error('Expected one Meshy quadruped');
 if(!mesh.geometry.attributes.tangent)mesh.geometry.computeTangents();
 const g=mesh.geometry,{normal,tangent,position,uv,skinWeight,skinIndex}=g.attributes;
 const readTexture=i=>{
  const v=json.bufferViews[json.images[json.textures[i].source].bufferView],o=28+bytes.readUInt32LE(12)+(v.byteOffset??0);
  const png=PNG.sync.read(bytes.subarray(o,o+v.byteLength));
  if(png.width!==2048||png.height!==2048)throw Error('Expected 2K maps');
  return png.data;
 };
 const baseColor=()=>readTexture(json.materials[0].pbrMetallicRoughness.baseColorTexture.index);
 const textures=skin=>[skin??baseColor(),readTexture(json.materials[0].normalTexture.index),readTexture(json.materials[0].pbrMetallicRoughness.metallicRoughnessTexture.index),plateTexture().image.data];
 const ornaments=withOrnaments?monitorOrnaments(scene):[];
 if(withOrnaments&&ornaments.length!==3)throw Error('Could not attach ornaments');
 let vertices=position.count;
 const indices=new Uint32Array(g.index.count+ornaments.reduce((n,o)=>n+o.mesh.geometry.index.count,0));
 indices.set(g.index.array);
 let cursor=g.index.count;
 for(const {mesh} of ornaments){
  const {index,attributes}=mesh.geometry;
  for(let i=0;i<index.count;i++)indices[cursor++]=index.getX(i)+vertices;
  vertices+=attributes.position.count;
 }
 const data=new Float32Array(vertices*vertexStride);
 const m=new Matrix4(),v=new Vector3();
 function frame(hour,t,mode){
  const error=motion.apply(hour,t,mode);
  mesh.skeleton.update();
  const matrices=mesh.skeleton.boneMatrices;
  const e=m.elements;
  for(let i=0;i<position.count;i++){
   const off=vertexStride*i;
   e.fill(0);
   for(let j=0;j<4;j++){
    const w=skinWeight.getComponent(i,j),b=16*skinIndex.getComponent(i,j);
    if(w>0)for(let k=0;k<16;k++)e[k]+=w*matrices[b+k];
   }
   m.multiply(mesh.bindMatrix).premultiply(mesh.bindMatrixInverse).premultiply(mesh.matrixWorld);
   v.fromBufferAttribute(position,i).applyMatrix4(m).toArray(data,off);
   v.fromBufferAttribute(normal,i).transformDirection(m).toArray(data,off+3);
   v.fromBufferAttribute(tangent,i).transformDirection(m).toArray(data,off+6);
   data[off+9]=tangent.getW(i);data[off+10]=uv.getX(i);data[off+11]=uv.getY(i);
   if(g.attributes.color)v.fromBufferAttribute(g.attributes.color,i).toArray(data,off+12);
   else data.fill(1,off+12,off+15);
  }
  let start=position.count;
  for(const ornament of ornaments){
   ornament.update(hour);
   const {position:p,normal:n,color:c,uv:coords}=ornament.mesh.geometry.attributes;
   if(!ornament.mesh.visible)data.fill(0,start*vertexStride,(start+p.count)*vertexStride);
   else for(let i=0;i<p.count;i++){
    const off=(start+i)*vertexStride;
    v.fromBufferAttribute(p,i).toArray(data,off);
    v.fromBufferAttribute(n,i).toArray(data,off+3);
    v.fromBufferAttribute(c,i).toArray(data,off+6);
    data[off+9]=coords?3:2;
    if(coords){data[off+10]=coords.getX(i);data[off+11]=coords.getY(i)}
   }
   start+=p.count;
  }
  return {data,error};
 }
 return {frame,textures,baseColor,scene,motion,indices,vertices,ornaments};
}
