import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from '../../mobile/node_modules/three/build/three.module.js';
import {anatomy} from './anatomy.mjs';
import {decode} from './surface-check.mjs';
import {growthAt,maxPercent} from './review-growth.mjs';
import {surfaceRigs} from './review-roster.mjs';

// A limb can have a plausible outline and stride while the surface folds
// back on itself. Track the exposed triangles on each limb individually.
for(const name of surfaceRigs){
  test(name+' keeps upper leg surfaces facing outward through growth',async()=>{
    const {shared,rigs}=await decode(name);
    const {p,joints,span,mid}=anatomy(rigs[2].mesh);
    const ix=shared.mesh.geometry.index.array;
    const a=new Vector3(),b=new Vector3();
    const facing=(points,i)=>a.subVectors(points[ix[i+1]],points[ix[i]])
      .cross(b.subVectors(points[ix[i+2]],points[ix[i]])).normalize().z;
    const patches=[],used=new Set();
    for(const limb of ['front','rear'])for(const side of ['L','R']){
      const root=joints[limb+'Leg'+side+(limb==='front'?'_02':'_01')];
      const sign=side==='R'?1:-1;
      const triangles=[];
      for(let i=0;i<ix.length;i+=3){
        const v=p[ix[i]];
        if(Math.abs(v.x-root.x)<span*.2&&v.y>root.y*.5&&v.y<root.y*1.4&&
            sign*(v.z-mid)>.18*span&&facing(p,i)*sign>.7)triangles.push(i);
      }
      assert.ok(triangles.length>100);
      for(const i of triangles)for(let j=0;j<3;j++)used.add(ix[i+j]);
      patches.push({triangles,sign,key:limb+side});
    }
    const posed=p.map(()=>new Vector3());
    function check(pct,mode,time){
      shared.pose(pct,mode,time);
      for(const i of used)shared.mesh.getVertexPosition(i,posed[i]);
      for(const {triangles,sign,key} of patches){
        const flipped=triangles.filter(i=>facing(posed,i)*sign<0).length/triangles.length;
        // Flint's juvenile hock visibly pinched at the leg/torso boundary
        // even though the wider 6% screen and stride symmetry both passed.
        const juvenile=name==='flint'&&key.startsWith('rear')&&pct>=40&&pct<=60;
        const limit=juvenile?.01:.06;
        assert.ok(flipped<limit,key+' at '+pct+'% '+mode+' '+time+'s inverted '+flipped);
      }
    }
    for(const pct of [0,14,25,44,50,75,100])check(pct,'Still',0);
    const clips=rigs.map(r=>r.animations.find(c=>c.name==='Walk'));
    rigs.forEach((r,i)=>r.mixer.clipAction(clips[i]).play());
    const times=clips[0].tracks[0].times;
    for(const clip of clips)assert.deepEqual(clip.tracks[0].times,times);
    for(const pct of [0,14,25,44,50,56,75,100,maxPercent])
      for(const t of times)check(pct,'Walk',t);
  });
}

const mean=path=>path.reduce((sum,v)=>sum.add(v),new Vector3()).divideScalar(path.length);
const range=values=>Math.max(...values)-Math.min(...values);
for(const name of surfaceRigs){
  test(name+' keeps matching steps on both sides through growth',async()=>{
    const {shared,rigs}=await decode(name);
    // Sample physical soles in the source mesh so changed weights cannot
    // change which parts of the foot we measure.
    const {feet,span}=anatomy(rigs[2].mesh);
    const clips=rigs.map(r=>r.animations.find(a=>a.name==='Walk'));
    rigs.forEach((r,i)=>r.mixer.clipAction(clips[i]).play());
    const samples=32;
    for(const pct of [0,25,50,75,100,maxPercent]){
      const paths=feet.map(()=>[]);
      for(let i=0;i<samples;i++){
        shared.pose(pct,'Walk',i*clips[2].duration/samples);
        for(const [j,f] of feet.entries()){
          paths[j].push(mean(f.sole.map(k=>shared.mesh.getVertexPosition(k,new Vector3()))));
        }
      }
      const centers=paths.map(mean);
      const stride=paths.map(path=>range(path.map(v=>v.x)));
      const lift=paths.map(path=>range(path.map(v=>v.y)));
      for(const j of [0,2]){
        const where=feet[j].key+' at '+pct+'%';
        assert.ok(stride[j]>.06*span&&lift[j]>.022*span,'short step '+where);
        for(const a of [stride,lift]){
          assert.ok(Math.abs(a[j]-a[j+1])<.12*Math.max(a[j],a[j+1]),'uneven step '+where);
        }
        const squared=paths[j].map((v,i)=>{
          const left=v.clone().sub(centers[j]);
          const right=paths[j+1][(i+samples/2)%samples].clone().sub(centers[j+1]);
          right.z*=-1;
          return left.distanceToSquared(right);
        });
        const error=Math.sqrt(squared.reduce((s,d)=>s+d,0)/samples);
        assert.ok(error<.08*(stride[j]+stride[j+1])/2,'asymmetric walk '+where);
      }
    }
  });
}

test('Vellum keeps its snout over the planted feet through adulthood',async()=>{
  const {shared,rigs}=await decode('vellum');
  const {feet,span,p}=anatomy(rigs[2].mesh);
  for(const pct of [100,115,maxPercent]){
    shared.pose(pct,'Still',0);
    const points=p.map((_,i)=>shared.mesh.getVertexPosition(i,new Vector3()));
    const tip=Math.max(...points.map(v=>v.x));
    const muzzle=points.filter(v=>v.x>tip-.035&&v.y>.35).map(v=>v.z);
    const axis=mean(feet.map(f=>mean(f.sole.map(k=>points[k])))).z;
    assert.ok(Math.abs((Math.max(...muzzle)+Math.min(...muzzle))/2-axis)<.04*span);
  }
});

test('Minnow continues growing without extrapolating the folded back',async()=>{
  const {shared}=await decode('minnow');
  const {mesh}=shared;
  const sample=pct=>{
    shared.pose(pct,'Still',0);
    return Array.from({length:mesh.geometry.attributes.position.count},(_,i)=>mesh.getVertexPosition(i,new Vector3()));
  };
  const adult=sample(100);
  for(const pct of [115,maxPercent]){
    assert.ok(growthAt(pct).scale>growthAt(100).scale);
    assert.ok(sample(pct).every((v,i)=>v.distanceTo(adult[i])<1e-7));
  }
});
