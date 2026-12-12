// Offline review of an untouched binary glTF. Nothing is imported into the app.
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {AnimationMixer,MeshBasicMaterial,Vector3,LoadingManager} from '../../mobile/node_modules/three/build/three.module.js';
import {GLTFLoader} from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import {inspectGlb} from '../inspect-glb.mjs';
import {createCreatureAnimation} from '../../mobile/src/creatureAnimation.ts';
import {MORPH_TARGETS} from '../../mobile/src/applyCreatureMorph.ts';
import {connectivity} from './mesh-connectivity.mjs';
import {clayView,reviewAngles} from './mesh-clay.mjs';
const {PNG}=createRequire(new URL('../../mobile/package.json',import.meta.url))('pngjs');

function checkInput(bytes){
 const header=inspectGlb(bytes);
 const json=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
 if(json.buffers?.length!==1||json.buffers[0].uri!==undefined||json.images?.some(img=>img.uri!==undefined))throw Error('Only self-contained GLBs can be reviewed');
 if(json.extensionsUsed?.some(x=>['EXT_mesh_gpu_instancing','EXT_meshopt_compression','KHR_draco_mesh_compression'].includes(x))||header.nativeExtensionIssues.length)throw Error('Export a plain uncompressed GLB without instancing');
 if(header.nodes>4096||header.primitives>512||header.triangles>3000000||header.declaredVertices>9000000||header.animations.length>128)throw Error('Model exceeds local review limits');
 let elements=0;
 for(const a of json.accessors){
  const size=({SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16})[a.type];
  if(!Number.isSafeInteger(size)||!Number.isSafeInteger(a.count)||a.count<=0||(elements+=size*a.count)>60000000)throw Error('Invalid or oversized geometry');
 }
 return {header,json};
}

// GLTFLoader normalizes weights at load. Inspect the source first, otherwise
// a vertex with no influence would silently attach to joint zero.
async function checkSkin(parser,json){
 const checked=new Set();
 for(const node of json.nodes){
  if(node.skin===undefined)continue;
  const joints=json.skins[node.skin]?.joints;
  if(!joints?.length||new Set(joints).size!==joints.length||joints.some(i=>!json.nodes[i]))throw Error('Invalid joint list');
  for(const {attributes:a} of json.meshes[node.mesh].primitives){
   if(a.WEIGHTS_1!==undefined||a.JOINTS_1!==undefined)throw Error('Only four joint influences supported');
   const key=[node.skin,a.POSITION,a.JOINTS_0,a.WEIGHTS_0].join('/');
   if(checked.has(key))continue;
   checked.add(key);
   if(a.JOINTS_0===undefined||a.WEIGHTS_0===undefined)throw Error('Missing skin attributes');
   const [indices,weights]=await Promise.all([a.JOINTS_0,a.WEIGHTS_0].map(i=>parser.getDependency('accessor',i)));
   if(indices.itemSize!==4||weights.itemSize!==4||indices.count!==weights.count||weights.count!==json.accessors[a.POSITION].count)throw Error('Inconsistent skin attributes');
   for(let i=0;i<weights.count;i++){
    let total=0;
    for(let j=0;j<4;j++){
     const w=weights.getComponent(i,j),bone=indices.getComponent(i,j);
     if(!Number.isInteger(bone)||bone<0||bone>=joints.length||!Number.isFinite(w)||w<0||w>1)throw Error('Invalid joint or weight');
     total+=w;
    }
    if(Math.abs(total-1)>.01)throw Error('Unweighted or incorrectly weighted vertex');
   }
  }
 }
}

export async function loadReview(bytes){
 const {header,json}=checkInput(bytes);
 const manager=new LoadingManager().setURLModifier(()=>{throw Error('External resources disabled')});
 const loader=new GLTFLoader(manager).register(parser=>({
  name:'OfflineClayReview',
  beforeRoot:()=>checkSkin(parser,json),
  loadMaterial:async()=>new MeshBasicMaterial()
 }));
 const {scene,animations}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
 const meshes=[],skeletons=new Set(),targets=new Set();
 let vertices=0,indexCount=0;
 scene.traverseVisible(mesh=>{
  if(!mesh.isMesh)return;
  const g=mesh.geometry,pos=g.attributes.position,count=g.index?.count??pos.count;
  if(pos.itemSize!==3||count%3||g.index&&g.index.itemSize!==1||mesh.isInstancedMesh)throw Error('Invalid triangle geometry');
  vertices+=pos.count;indexCount+=count;
  if(vertices>9000000||indexCount>9000000)throw Error('Scene exceeds review limits');
  if(mesh.isSkinnedMesh)skeletons.add(mesh.skeleton);
  for(const name of Object.keys(mesh.morphTargetDictionary??{}))targets.add(name);
  meshes.push(mesh);
 });
 if(!indexCount)throw Error('No visible triangles');
 const indices=new Uint32Array(indexCount);
 let offset=0,cursor=0;
 for(const {geometry:g} of meshes){
  const n=g.attributes.position.count;
  for(let i=0;i<(g.index?.count??n);i++){
   const ix=g.index?g.index.getX(i):i;
   if(!Number.isInteger(ix)||ix<0||ix>=n)throw Error('Triangle references missing vertex');
   indices[cursor++]=ix+offset;
  }
  offset+=n;
 }
 const positions=new Float32Array(vertices*3),p=new Vector3();
 function pose(){
  scene.updateMatrixWorld(true);
  let start=0;
  for(const mesh of meshes){
   for(let i=0;i<mesh.geometry.attributes.position.count;i++){
    mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
    if(!Number.isFinite(p.lengthSq())||p.lengthSq()>1e24)throw Error('Non-finite or oversized position');
    p.toArray(positions,start);start+=3;
   }
  }
  return {positions,indices};
 }
 const missingTargets=Object.values(MORPH_TARGETS).filter(n=>!targets.has(n));
 const defaults=new Map(meshes.map(m=>[m,m.morphTargetInfluences?.slice()]));
 let controllerError=null;
 try{
  const controller=createCreatureAnimation(scene,animations,{version:1,weights:Object.fromEntries(Object.keys(MORPH_TARGETS).map(k=>[k,0]))});
  controller.dispose();
 }catch(e){controllerError=e.message}
 // Reload authored default morph weights after the controller compatibility probe.
 for(const mesh of meshes){
  const ref=mesh.morphTargetInfluences;
  if(ref)ref.splice(0,ref.length,...defaults.get(mesh));
 }
 const geometry=pose();
 const rigs=[...skeletons].map(s=>{
  const bones=s.bones.map(b=>({name:b.name,parent:s.bones.indexOf(b.parent),weightedVertices:0}));
  for(const mesh of meshes){
   if(mesh.skeleton!==s)continue;
   const {skinIndex,skinWeight}=mesh.geometry.attributes;
   for(let i=0;i<skinIndex.count;i++)for(let j=0;j<4;j++){
    if(skinWeight.getComponent(i,j)>0)bones[skinIndex.getComponent(i,j)].weightedVertices++;
   }
  }
  return bones;
 });
 const report={header,connectivity:connectivity(geometry),visibleTriangles:indexCount/3,vertices,rigs,missingTargets,controllerError,clipSamples:[]};
 return {geometry,report,sampleClip(index,fraction){
  const clip=animations[index];
  if(!clip||!(clip.duration>0)||!Number.isFinite(clip.duration)||!(fraction>=0&&fraction<1))throw Error('Invalid clip sample');
  const mixer=new AnimationMixer(scene);
  try{
   mixer.clipAction(clip).play();mixer.setTime(clip.duration*fraction);
   return pose();
  }finally{mixer.stopAllAction();mixer.uncacheRoot(scene)}
 }};
}

export async function reviewFile(input,out){
 const file=await stat(input);
 if(!file.isFile()||file.size>100000000)throw Error('Expected local GLB under 100 MB');
 const {geometry,report,sampleClip}=await loadReview(await readFile(input));
 const folder=join(out,report.header.sha256.slice(0,16));
 await mkdir(folder,{recursive:true});
 async function render(name,angles){
  const {image,...measurement}=clayView(geometry,angles);
  await writeFile(join(folder,name+'.png'),PNG.sync.write(image));
  return measurement;
 }
 const views={};
 for(const [name,angles] of Object.entries(reviewAngles))views[name]=await render(name,angles);
 report.views=views;
 // Compare each sample to the first frame of that same clip. A changed
 // bind pose alone is insufficient evidence that the animation moves.
 const first=new Float32Array(geometry.positions.length);
 for(let i=0;i<Math.min(8,report.header.animations.length);i++){
  const clip=report.header.animations[i],summary={name:clip.name,samples:[]};
  report.clipSamples.push(summary);
  if(!clip.channels)continue;
  sampleClip(i,0);first.set(geometry.positions);
  for(const fraction of [0,.25,.5,.75]){
   if(fraction)sampleClip(i,fraction);
   let max=0;
   for(let j=0;j<first.length;j+=3){
    const x=first[j]-geometry.positions[j],y=first[j+1]-geometry.positions[j+1],z=first[j+2]-geometry.positions[j+2];
    max=Math.max(max,x*x+y*y+z*z);
   }
   await render('clip-'+i+'-'+fraction*100,reviewAngles.oblique);
   summary.samples.push({fraction,maxVertexDisplacement:Math.sqrt(max)});
  }
 }
 await writeFile(join(folder,'review.json'),JSON.stringify(report,null,2)+'\n');
 return {folder,triangles:report.visibleTriangles,rigs:report.rigs.length,controllerError:report.controllerError};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==4)throw Error('Usage: node tools/creature-review/mesh-review.mjs INPUT.glb OUTPUT_DIRECTORY');
 console.log(await reviewFile(process.argv[2],process.argv[3]));
}
