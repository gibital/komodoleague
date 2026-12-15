// Directed nonrigid surface registration. Start with the bind skeleton,
// then fit progressively smaller normal-compatible surface neighborhoods.
// A welded adjacency graph smooths displacements across UV cuts.
import {Quaternion,Vector3} from '../../mobile/node_modules/three/build/three.module.js';
import {faceGuide} from './stage-face.mjs';
export function describe(model){
 const body=model.scene.getObjectByProperty('isSkinnedMesh',true);
 const g=body.geometry,{position,skinIndex,skinWeight,normal}=g.attributes;
 const bones=body.skeleton.bones,bind=bones.map(b=>b.getWorldPosition(new Vector3()));
 const p=[],n=[],groups=[],boneWeights=[],weld=new Map(),links=[];
 const indexOf=[],representative=[];
 for(let i=0;i<position.count;i++){
  const v=new Vector3().fromBufferAttribute(position,i);
  const key=v.toArray().map(x=>Math.round(x*100000)).join('/');
  if(!weld.has(key)){
   weld.set(key,p.length);p.push(v);representative.push(i);links.push(new Set());
   n.push(new Vector3());boneWeights.push([]);
   let dominant=0;
   for(let k=0;k<4;k++){
    const j=skinIndex.getComponent(i,k),w=skinWeight.getComponent(i,k);
    if(!w)continue;
    const name=bones[j].name;
    const leg=/^(front|rear)(?:Leg|Foot|Toe)\d?([LR])/.exec(name);
    const group=leg?leg[1]+leg[2]:name.startsWith('tail')?'tail':name.startsWith('head')?'head':'trunk';
    if(w>dominant){groups[p.length-1]=group;dominant=w}
    // Toe numbering is inconsistent across ages. Transfer the ankle instead.
    let matched=name;
    if(leg&&/Foot|Toe/.test(name))matched=(leg[1]==='front'?'frontLeg'+leg[2]+'_04':'rearFoot'+leg[2]+'_01');
    boneWeights.at(-1).push([matched,w]);
   }
  }
  const a=weld.get(key);indexOf.push(a);
  n[a].add(new Vector3().fromBufferAttribute(normal,i));
 }
 for(const v of n)v.normalize();
 const ix=g.index;
 for(let i=0;i<ix.count;i+=3)for(let k=0;k<3;k++){
  const a=indexOf[ix.getX(i+k)],b=indexOf[ix.getX(i+(k+1)%3)];
  if(a!==b){links[a].add(b);links[b].add(a)}
 }
 const joints=new Map(bones.map((b,i)=>[b.name,bind[i]]));
 return {p,n,groups,joints,boneWeights,indexOf,representative,links:links.map(a=>[...a]),model};
}
const key=(x,y,z)=>((x+256)*512+y+256)*512+z+256;
function gridOf(points,size){
 const grid=new Map();
 for(const [i,p] of points.entries()){
  const k=key(Math.floor(p.x/size),Math.floor(p.y/size),Math.floor(p.z/size));
  if(!grid.has(k))grid.set(k,[]);
  grid.get(k).push(i);
 }
 return grid;
}
function smooth(field,links,passes){
 let next=field.map(()=>new Vector3());
 for(let j=0;j<passes;j++){
  for(let i=0;i<field.length;i++){
   const v=next[i].set(0,0,0),adj=links[i];
   for(const b of adj)v.add(field[b]);
   if(adj.length)v.multiplyScalar(1/adj.length);
   v.lerp(field[i],adj.length?.27:1);
  }
  [field,next]=[next,field];
 }
 return field;
}
// Transfer pose in bone-local coordinates. The middle of a bent leg or
// tail follows the destination segment even if its length or angle changed.
function skeletonField(a,b){
 const rotations=new Map();
 const chains=[['spine_01','spine_02','spine_03'],
  ['tail_01','tail_02','tail_03','tail_04','tail_05']];
 for(const side of ['L','R'])chains.push(
  [1,2,3,4].map(i=>'frontLeg'+side+'_0'+i),
  ['rearLeg'+side+'_01','rearLeg'+side+'_02','rearFoot'+side+'_01']);
 for(const chain of chains)for(let i=0;i<chain.length;i++){
  const from=chain[Math.max(0,i-1)],to=chain[Math.min(i+1,chain.length-1)];
  const axis=stage=>stage.joints.get(to).clone().sub(stage.joints.get(from));
  const source=axis(a),target=axis(b);
  if(Math.min(source.length(),target.length())<.005)continue;
  const stretch=Math.min(.4,Math.max(-.4,target.length()/source.length()-1));
  const turn=new Quaternion().setFromUnitVectors(source.normalize(),target.normalize());
  rotations.set(chain[i],{turn,source,stretch});
 }
 return a.boneWeights.map((weights,i)=>{
  const delta=new Vector3();
  for(const [name,w] of weights){
   const joint=a.joints.get(name),local=a.p[i].clone().sub(joint);
   const segment=rotations.get(name);
   if(segment){
    const {turn,source,stretch}=segment;
    const goal=local.clone().addScaledVector(source,local.dot(source)*stretch).applyQuaternion(turn);
    // Taper influence away from the axis where skin spans multiple joints.
    delta.addScaledVector(goal.sub(local),w*.65/(1+local.lengthSq()/.025));
   }
   delta.addScaledVector(b.joints.get(name),w).addScaledVector(joint,-w);
  }
  return delta;
 });
}

export function register(a,b){
 const {p,n,links}=a;
 let shift=smooth(skeletonField(a,b),links,22);
 const coarse=shift.map(v=>v.clone());
 const guide=faceGuide(a,b);
 function constrain(){
  for(let i=0;i<p.length;i++){
   const face=guide[i];
   if(face)shift[i].lerp(face.delta,face.weight);
  }
  // Smooth the displacements (never the authored geometry) across UV seams.
  // Silhouette samples at grazing angles have unreliable depth.
  const relaxed=smooth(shift.map(v=>v.clone()),links,9);
  for(let i=0;i<p.length;i++)if(guide[i])shift[i]=relaxed[i];
 }
 constrain();
 const match=new Int32Array(p.length).fill(-1);
 const v=new Vector3();
 for(const [size,passes] of [[.034,20],[.023,14],[.016,9],[.012,6],[.009,5]]){
  const grid=gridOf(b.p,size);
  for(let i=0;i<p.length;i++){
   v.copy(p[i]).add(shift[i]);
   const x=Math.floor(v.x/size),y=Math.floor(v.y/size),z=Math.floor(v.z/size);
   let best=Infinity,m=-1;
   for(let u=x-1;u<=x+1;u++)for(let j=y-1;j<=y+1;j++)for(let k=z-1;k<=z+1;k++){
    const candidates=grid.get(key(u,j,k));
    if(!candidates)continue;
    for(const q of candidates){
     const dot=n[i].dot(b.n[q]);
     const score=v.distanceToSquared(b.p[q])+size*size*(.42*(1-dot)+(a.groups[i]===b.groups[q]?0:.26));
     if(score<best){best=score;m=q}
    }
   }
   if(m>=0){
    match[i]=m;
    const normal=b.n[m],d=v.sub(b.p[m]);
    shift[i].addScaledVector(normal,-.73*d.dot(normal)).addScaledVector(d,-.13);
   }
  }
  shift=smooth(shift,links,passes);
  constrain();
 }
 const residual=new Float32Array(p.length*3),matched=new Int32Array(p.length);
 const broad=smooth(shift.map(v=>v.clone()),links,26);
 let misses=0,sum=0;
 for(let i=0;i<p.length;i++){
  let m=match[i];
  if(m<0){
   misses++;
   v.copy(p[i]).add(shift[i]);
   let best=Infinity;
   for(let j=0;j<b.p.length;j++){const d=v.distanceToSquared(b.p[j]);if(d<best){m=j;best=d}}
  }
  matched[i]=b.representative[m];
  v.copy(p[i]).add(shift[i]).sub(b.p[m]).toArray(residual,3*i);
  sum+=v.lengthSq();
 }
 console.error('registration',p.length,'welded vertices, RMS',Math.sqrt(sum/p.length).toFixed(5),'fallbacks',misses);
 return {matched,residual,coarse,broad};
}
