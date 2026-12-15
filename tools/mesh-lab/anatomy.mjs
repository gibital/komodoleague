// Offline screening on the actual playable skins. Foot selection is geometric:
// a bad rig can assign a whole sole to the opposite ankle or even the skull.
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {GLTFLoader} from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import {AnimationMixer, MeshBasicMaterial, Vector3} from '../../mobile/node_modules/three/build/three.module.js';
import {reviewRigs} from './review-roster.mjs';
import {reportPage} from './anatomy-report.mjs';

const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const range=a=>Math.max(...a)-Math.min(...a);
const avgPoint=points=>points.reduce((p,q)=>p.add(q),new Vector3()).divideScalar(points.length);
const pct=x=>Math.round(1000*x)/10;
export const ages=['young','juvenile','adult'];
export async function playable(name,age){
  const bytes=readFileSync('artifacts/trio/playable/'+name+'-'+age+'.glb');
  const loader=new GLTFLoader().register(()=>({name:'analysis',loadMaterial:async()=>new MeshBasicMaterial()}));
  const {scene,animations}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  scene.updateMatrixWorld(true);
  const mesh=scene.getObjectByProperty('isSkinnedMesh',true);
  return {scene,animations,mesh,mixer:new AnimationMixer(scene)};
}

export function anatomy(mesh){
  const {position,skinWeight,skinIndex}=mesh.geometry.attributes;
  const bones=mesh.skeleton.bones;
  const joints=Object.fromEntries(bones.map(b=>[b.name,b.getWorldPosition(new Vector3())]));
  const hip=joints.spine_01,chest=joints.spine_03,span=chest.x-hip.x;
  const mid=(chest.z+hip.z)/2;
  const p=Array.from({length:position.count},(_,i)=>new Vector3().fromBufferAttribute(position,i));
  const points={},chains=[];
  function chain(names){
    for(const n of names)points[n]=joints[n];
    chains.push(names);
  }
  chain(['tail_05','tail_04','tail_03','tail_02','tail_01','spine_01','spine_02','spine_03','head_01','head_02','head_03','head_04']);
  const feet=[];
  for(const front of [true,false])for(const side of ['L','R']){
    const prefix=(front?'front':'rear'),leg=prefix+'Leg'+side+'_0';
    const ankle=front?leg+'4':'rearFoot'+side+'_01';
    const key=prefix+side;
    chain(front?['spine_03',leg+'2',leg+'3',ankle]:['spine_01',leg+'1',leg+'2',ankle]);
    const sign=side==='L'?-1:1;
    const pool=[];
    // Use the fore/hind and lateral half spaces, excluding the tail and belly.
    for(const [i,v] of p.entries()){
      const u=(v.x-hip.x)/span;
      if((front?u>.5:u<=.5&&u>-.48)&&sign*(v.z-mid)>.105*span&&v.y<.22*span)pool.push(i);
    }
    if(!pool.length)throw Error('Missing ground candidates for '+key);
    const floor=Math.min(...pool.map(i=>p[i].y));
    const sole=pool.filter(i=>p[i].y<floor+.024*span);
    const center=avgPoint(sole.map(i=>p[i]));
    points[key]=center;
    chains.push([ankle,key]);
    let leak=0;
    const foreign={};
    for(const i of sole)for(let k=0;k<4;k++){
      const w=skinWeight.getComponent(i,k);
      if(!w)continue;
      const bone=bones[skinIndex.getComponent(i,k)].name;
      if(!bone.startsWith(prefix)||!bone.includes(side+'_')){
        leak+=w;foreign[bone]=(foreign[bone]??0)+w;
      }
    }
    feet.push({key,sole,center,floor,leak:leak/sole.length,
      foreign:Object.keys(foreign).sort((a,b)=>foreign[b]-foreign[a]).slice(0,3)});
  }
  // Robust bilateral sections, independent of the skeleton and the tail curve.
  const sections=[];
  const end=Math.max(...p.map(v=>v.x));
  for(let i=0;i<=24;i++){
    const x=hip.x+(end-hip.x)*i/25;
    const band=p.filter(q=>Math.abs(q.x-x)<.035*span && q.y>.38*span);
    if(band.length<6)continue;
    const z=band.map(q=>q.z).sort((a,b)=>a-b);
    const top=Math.max(...band.map(q=>q.y));
    const lo=z[Math.floor(z.length*.02)],hi=z[Math.floor(z.length*.98)];
    const axis=(hi+lo)/2;
    sections.push({x,top,axis,width:hi-lo});
  }
  if(!sections.length)throw Error('No trunk sections');
  return {p,joints,feet,points,chains,sections,span,mid};
}

function outline(p,axis){
  const bins=new Map();
  for(const v of p){
    const x=Math.round(v[axis]*240);
    const [lo,hi]=bins.get(x)??[Infinity,-Infinity];
    bins.set(x,[Math.min(lo,v.y),Math.max(hi,v.y)]);
  }
  return [...bins].sort(([x],[y])=>x-y).map(([x,[lo,hi]])=>[x/240,lo,hi].map(n=>+n.toFixed(4)));
}

export function inspect({scene,animations,mesh,mixer}){
  const {feet,mid,span,points,chains,sections,p}=anatomy(mesh);
  const clip=animations.find(a=>a.name==='Walk');
  if(!clip)throw Error('Missing Walk');
  const samples=60;
  const tracks=feet.map(()=>[]);
  mixer.clipAction(clip).play();
  for(let t=0;t<samples;t++){
    mixer.setTime(clip.duration*t/samples);
    scene.updateMatrixWorld(true);
    for(const [i,f] of feet.entries()){
      const sole=f.sole.map(k=>mesh.getVertexPosition(k,new Vector3()));
      const pos=avgPoint(sole).sub(f.center);
      tracks[i].push(pos);
    }
  }
  mixer.stopAllAction();scene.updateMatrixWorld(true);
  const strides=tracks.map(track=>range(track.map(v=>v.x)));
  const lift=tracks.map(track=>range(track.map(v=>v.y)));
  const axis=mean(feet.map(f=>f.center.z));
  const issues=[];
  const check=(label,n,limit)=>{if(n>limit)issues.push(label)};
  const leak=Math.max(...feet.map(f=>f.leak));
  const level=range(feet.map(f=>f.floor))/span;
  const offset=Math.abs(axis)/span;
  const bend=Math.max(...sections.map(s=>Math.abs(s.axis-axis)))/span;
  const stagger=Math.max(...[0,2].map(i=>Math.abs(feet[i].center.x-feet[i+1].center.x)))/span;
  const mismatch=Math.max(...[0,2].map(i=>Math.sqrt(mean(tracks[i].map((point,t)=>{
    const other=tracks[i+1][(t+samples/2)%samples];
    return (point.x-other.x)**2+(point.y-other.y)**2+(point.z+other.z)**2;
  })))/Math.max(.001,mean(strides.slice(i,i+2)))));
  const imbalance=Math.max(...[0,2].flatMap(i=>[lift,strides].map(a=>
    Math.abs(a[i]-a[i+1])/Math.max(.001,a[i],a[i+1]))));
  check('Off center',offset,.06);
  check('Body axis',bend,.035);
  check('Stagger',stagger,.065);
  check('Foot level',level,.022);
  check('Skin weights',leak,.05);
  check('Walk path',mismatch,.08);
  check('Stride or lift',imbalance,.12);
  if(Math.min(...strides)<.06*span||Math.min(...lift)<.022*span)issues.push('Short step');
  return {issues,metrics:Object.fromEntries(Object.entries({offset,bend,stagger,level,leak,mismatch,imbalance}).map(([k,x])=>[k,pct(x)])),
    feet:feet.map((f,i)=>({key:f.key,foreign:f.foreign,leak:pct(f.leak),stride:pct(strides[i]/span),lift:pct(lift[i]/span)})),
    points:Object.fromEntries(Object.entries(points).map(([k,v])=>[k,v.toArray()])),chains,mid,sections,
    side:outline(p,'x'),front:outline(p,'z')};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const results=[];
  for(const name of reviewRigs)for(const age of ages){
    try{
      const row=inspect(await playable(name,age));
      results.push({name,age,...row});
      console.log(name,age,row.issues.join(', ')||'clear');
    }catch(error){
      results.push({name,age,issues:['Inspection failed'],error:error.message});
      process.exitCode=1;
    }
  }
  writeFileSync('artifacts/trio/anatomy.json',JSON.stringify(results));
  writeFileSync('artifacts/trio/Anatomy.html',reportPage(results));
}
