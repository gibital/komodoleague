// Convert Meshy's variable PureBind trees to the game's quadruped convention.
// Inputs must be Y-up, head toward +Z, one textured skin, translation-only bind.
import {NodeIO} from '@gltf-transform/core';
import {Vector3,Matrix4} from '../../mobile/node_modules/three/build/three.module.js';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const mean=(a,b)=>a.clone().lerp(b,.5);
const nearest=(values,score)=>values.reduce((a,b)=>score(a)<score(b)?a:b);
export function landmarks(joints){
 const pos=j=>new Vector3().fromArray(j.getWorldTranslation());
 const path=j=>{const line=[];while(j&&joints.includes(j)){line.unshift(j);j=j.getParentNode()}return line};
 const tailEnd=nearest(joints,j=>pos(j).z);
 const muzzle=nearest(joints,j=>-pos(j).z-.12*pos(j).y);
 const length=pos(muzzle).z-pos(tailEnd).z;
 if(!(length>0&&pos(muzzle).y>pos(tailEnd).y))throw Error('Unrecognized orientation');
 const midX=pos(muzzle).x;
 const legs=[];
 for(const front of [true,false])for(const left of [true,false]){
  const sign=left?1:-1;
  const pool=joints.filter(j=>{
   const p=pos(j),s=(pos(muzzle).z-p.z)/length;
   return sign*(p.x-midX)>.035*length && (front?s>.07&&s<.30:s>.32&&s<.6);
  });
  if(!pool.length)throw Error('Unresolved leg');
  const bottom=pos(nearest(pool,j=>pos(j).y)).y;
  // First low joint along a descending limb is its wrist, before any toe branches.
  const ankle=nearest(pool.filter(j=>pos(j).y<bottom+.045*length),j=>path(j).length);
  const leg=path(ankle),knee=leg.at(-2),hip=leg.at(-3);
  if(!hip||pos(knee).y<=pos(ankle).y||pos(hip).y<=pos(knee).y)throw Error('Collapsed leg chain');
  legs.push({front,left,hip,knee,ankle});
 }
 const chest=mean(pos(legs[0].hip),pos(legs[1].hip)),pelvis=mean(pos(legs[2].hip),pos(legs[3].hip));
 const span=chest.z-pelvis.z;
 if(span<.16*length||span>.4*length)throw Error('Spine outside monitor proportions');
 const cranial=path(muzzle).filter(j=>pos(j).z>chest.z+.02*span);
 const caudal=path(tailEnd).filter(j=>pos(j).z<pelvis.z-.02*span);
 if(cranial.length<2||caudal.length<5)throw Error('Short axial chain');
 const along=(chain,t)=>pos(chain[Math.round((chain.length-1)*t)]);
 // A short head chain can start directly at the skull. Keep the muzzle
 // distinct and interpolate the neck between shoulder and skull as usual.
 const skull=cranial.length===2?pos(cranial[0]):along(cranial,.7),snout=pos(muzzle);
 const neck=mean(chest,along(cranial,0));
 return {pos,legs,pelvis,chest,span,neck,skull,snout,shortNeck:cranial.length===2,tail:Array.from({length:5},(_,i)=>along(caudal,i/4))};
}
export async function canonicalize(bytes){
 const io=new NodeIO(),doc=await io.readBinary(bytes),root=doc.getRoot();
 const skin=root.listSkins()[0],joints=skin.listJoints(),arm=skin.getSkeleton();
 if(root.listSkins().length!==1||root.listAnimations().length||root.listMeshes().length!==1||
  root.listNodes().some(j=>j.getRotation()[3]!==1||j.getScale().some(s=>s!==1))||!arm||joints.includes(arm))throw Error('Unsupported rig');
 const {pos,legs,pelvis,chest,span,neck,skull,snout,shortNeck,tail}=landmarks(joints);
 const primitive=root.listMeshes()[0].listPrimitives()[0],points=primitive.getAttribute('POSITION');
 const floor=points.getMin([])[1];
 const canon=p=>new Vector3(p.z,p.y-floor,-p.x);
 const bones=[],inverse=[],anchors=new Map();
 function add(name,parent,p){
  const q=canon(p),node=doc.createNode(name);
  (parent?.node??arm).addChild(node);
  node.setTranslation(q.clone().sub(parent?.q??new Vector3()).toArray());
  inverse.push(...new Matrix4().makeTranslation(-q.x,-q.y,-q.z).toArray());
  const bone={p,q,node,id:bones.length};bones.push(bone);return bone;
 }
 const back=add('spine_01',null,pelvis),mid=add('spine_02',back,mean(pelvis,chest)),front=add('spine_03',mid,chest);
 let parent=front;
 for(const [i,p] of [neck,mean(neck,skull),skull,snout].entries())parent=add('head_0'+(i+1),parent,p);
 parent=back;
 for(const [i,p] of tail.entries())parent=add('tail_0'+(i+1),parent,p);
 for(const l of legs){
  const suffix=l.left?'L':'R',stem=(l.front?'frontLeg':'rearLeg')+suffix;
  const shoulder=l.front?add(stem+'_01',front,mean(chest,pos(l.hip))):back;
  const hip=add(stem+(l.front?'_02':'_01'),shoulder,pos(l.hip));
  const knee=add(stem+(l.front?'_03':'_02'),hip,pos(l.knee));
  const ankle=add(l.front?stem+'_04':'rearFoot'+suffix+'_01',knee,pos(l.ankle));
  anchors.set(l.hip,hip);anchors.set(l.knee,knee);anchors.set(l.ankle,ankle);
  const toes=l.ankle.listChildren();
  for(const [i,toe] of toes.entries()){
   const prefix=(l.front?'frontFoot':'rearToe')+(i?i+1:'')+suffix;
   const base=add(prefix+'_01',ankle,pos(toe)),end=add(prefix+'_02',base,pos(toe.listChildren()[0]??toe));
   anchors.set(toe,base);
   toe.traverse(n=>{if(n!==toe)anchors.set(n,end)});
  }
 }
 const remap=joints.map(j=>anchors.get(j)??nearest(bones.slice(0,12),b=>b.p.distanceToSquared(pos(j))));
 const skullId=bones.find(b=>b.node.getName()==='head_03').id;
 const indices=primitive.getAttribute('JOINTS_0').getArray(),weights=primitive.getAttribute('WEIGHTS_0').getArray();
 for(let i=0;i<indices.length;i+=4){
  const merged=new Map();
  // Sparse neck rigs can extend chest weights all the way to the eyes.
  // Transfer that influence progressively along the reconstructed neck.
  const z=points.getArray()[3*i/4+2];
  const neckBlend=shortNeck?Math.max(0,Math.min(1,(z-neck.z)/(skull.z-neck.z))):0;
  for(let k=i;k<i+4;k++)if(weights[k]>0){
   const id=remap[indices[k]].id;
   const transfer=id===front.id?weights[k]*neckBlend:0;
   if(transfer<weights[k])merged.set(id,(merged.get(id)??0)+weights[k]-transfer);
   if(transfer)merged.set(skullId,(merged.get(skullId)??0)+transfer);
  }
  if(merged.size>4){
   const sorted=[...merged].sort((a,b)=>a[1]-b[1]);
   const small=sorted[0],large=sorted.at(-1);
   merged.delete(small[0]);merged.set(large[0],large[1]+small[1]);
  }
  const sum=[...merged.values()].reduce((a,b)=>a+b,0);
  if(Math.abs(sum-1)>.01)throw Error('Invalid skin');
  weights.fill(0,i,i+4);indices.fill(0,i,i+4);
  let k=i;for(const [id,w] of merged){indices[k]=id;weights[k++]=w/sum}
 }
 for(const j of joints){skin.removeJoint(j);j.dispose()}
 for(const b of bones)skin.addJoint(b.node);
 skin.getInverseBindMatrices().setArray(new Float32Array(inverse));
 for(const attr of [points,primitive.getAttribute('NORMAL')]){
  const v=attr.getArray();
  for(let i=0;i<v.length;i+=3){const x=v[i];v[i]=v[i+2];v[i+2]=-x;if(attr===points)v[i+1]-=floor}
 }
 for(const tex of root.listTextures()){
  if(tex.getMimeType()==='image/jpeg'){
   const png=execFileSync('magick',['jpeg:-','-resize','2048x2048!','png24:-'],{input:tex.getImage(),maxBuffer:24000000});
   tex.setImage(png).setMimeType('image/png');
  }
 }
 return {bytes:await io.writeBinary(doc),span,joints:bones.length};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 await mkdir('artifacts/trio',{recursive:true});
 for(const label of process.argv.slice(2)){
  if(!/^[a-z]+-(young|juvenile|adult)$/.test(label))throw Error('Unknown rig');
  const base='artifacts/trio/'+label;
  const bytes=await readFile(base+'-rig.glb').catch(error=>{
   if(error.code!=='ENOENT')throw error;
   return readFile(new URL('./rigs/'+label+'-rig.glb',import.meta.url));
  });
  const result=await canonicalize(bytes);
  await writeFile(base+'-body.glb',result.bytes);
  console.log(label,result.joints,result.span);
 }
}
