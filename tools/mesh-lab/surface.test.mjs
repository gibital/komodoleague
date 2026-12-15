import test from 'node:test';
import assert from 'node:assert/strict';
import {Box3,PerspectiveCamera,Vector3} from '../../mobile/node_modules/three/build/three.module.js';
import {anatomy,playable,inspect} from './anatomy.mjs';
import {applyLayer,drawAtScale,frameGrowth,growthAt,maxPercent} from './review-growth.mjs';
import {decode,renderCheck,mismatch} from './surface-check.mjs';
import {surfaceRigs} from './review-roster.mjs';

test('geometric sole sampling distinguishes misassigned weights from origin offset',async()=>{
  const broken=inspect(await playable('flint','adult'));
  assert.ok(broken.issues.includes('Skin weights')&&broken.issues.includes('Walk path'));
  assert.ok(broken.feet.some(f=>f.foreign.includes('head_04')));
  const offset=inspect(await playable('comet','young'));
  assert.ok(offset.issues.includes('Off center'));
  assert.ok(offset.metrics.leak<1&&offset.metrics.mismatch<2);
});
for(const name of surfaceRigs){
  test(name+' keeps one mesh and marking layout across moving age boundaries',async()=>{
    const {shared,rigs}=await decode(name);
    const {mesh,scene}=shared;
    const uv=mesh.geometry.attributes.uv;
    const indices=mesh.geometry.index;
    const adult=rigs[2].mesh;
    assert.deepEqual(indices.array,adult.geometry.index.array);
    const reference=adult.geometry.attributes;
    const feet=anatomy(adult).feet;
    const faulty=feet.filter(foot=>foot.leak>.05);
    assert.deepEqual(shared.repaired,faulty.map(foot=>foot.key));
    const corrected=new Set();
    for(const key of ['uv','skinWeight','skinIndex']){
      const attr=mesh.geometry.attributes[key];
      for(let i=0;i<attr.count;i++)for(let j=0;j<attr.itemSize;j++){
        const value=attr.getComponent(i,j),source=reference[key].getComponent(i,j);
        if(key==='skinIndex'&&value!==source){
          const joint=adult.skeleton.bones[value].name;
          assert.ok(faulty.some(f=>joint===(f.key.startsWith('front')?'frontLeg'+f.key.at(-1)+'_04':'rearFoot'+f.key.at(-1)+'_01')));
          assert.ok(reference.position.getY(i)<.15);
          corrected.add(i);
        }else assert.equal(value,source);
      }
    }
    const points=Array.from({length:uv.count},(_,i)=>[uv.getX(i),uv.getY(i)]);
    const count=uv.count;
    const p=new Vector3();
    const sample=()=>{
      const out=[];
      for(let i=0;i<count;i+=23)out.push(...mesh.getVertexPosition(i,p).toArray());
      return out;
    };
    assert.throws(()=>shared.pose(maxPercent+.01,'Still',0));
    assert.equal(scene.children.filter(o=>o.isMesh).length,1);
    for(const mode of ['Still','Idle','Walk']){
      for(const r of rigs){
        r.mixer.stopAllAction();
        if(mode!=='Still')r.mixer.clipAction(r.animations.find(a=>a.name===mode)).play();
      }
      for(const t of [.03,.51,.99,1.48]){
        shared.pose(49.99,mode,t);
        const first=sample();
        shared.pose(50.01,mode,t);
        const second=sample();
        assert.ok(first.every((v,i)=>Math.abs(v-second[i])<.00001));
        for(const pct of [0,14,25,44,50,66,75,86,100]){
          shared.pose(pct,mode,t);
          assert.equal(mesh.geometry.index,indices);
          const posed=sample();
          assert.ok(posed.every(Number.isFinite));
          for(let k=1;k<posed.length;k+=3)assert.ok(posed[k]>-.01,'ground penetration '+pct+' '+posed[k]);
        }
        applyLayer(adult,{age:2},mode);
        const target=new Vector3();
        let error=0;
        for(let i=0;i<count;i++){
          const d=mesh.getVertexPosition(i,p).distanceTo(adult.getVertexPosition(i,target));
          if(corrected.has(i)&&mode!=='Still')assert.ok(d<.22);
          else if(shared.alignment.lean&&reference.position.getX(i)>shared.alignment.start)
            assert.ok(d<=Math.abs(shared.alignment.lean)+1e-6);
          else error=Math.max(error,d);
        }
        assert.ok(error<1e-7,mode+' adult deviation '+error);
        assert.ok(mesh.geometry.attributes.color.array.every(x=>x===1));
        shared.pose(99.99,mode,t);
        const close=sample();
        shared.pose(100,mode,t);
        assert.ok(sample().every((v,i)=>Math.abs(v-close[i])<1e-5),mode+' discontinuity at 100%');
        shared.pose(49.99,mode,t);
        assert.deepEqual(sample(),first);
      }
    }
    assert.ok(points.every(([x,y],i)=>uv.getX(i)===x&&uv.getY(i)===y));
    assert.ok(mesh.geometry.attributes.color.array.every(x=>x>0&&Number.isFinite(x)));
  });
  test(name+' grows the same skull landmarks in world space and in the default view',async()=>{
    const {shared,rigs}=await decode(name);
    const camera=new PerspectiveCamera(27,1,.05,26);
    const position=rigs[2].mesh.geometry.attributes.position;
    // Select once on the adult, avoiding the forefeet below the muzzle.
    const indices=Array.from({length:position.count},(_,i)=>i);
    const tip=Math.max(...indices.map(i=>position.getX(i)));
    const skull=indices.filter(i=>position.getX(i)>tip-.2&&position.getY(i)>.31);
    assert.ok(skull.length>100);
    const point=new Vector3();
    let previous;
    for(let pct=0;pct<=100;pct++){
      const growth=growthAt(pct);
      frameGrowth(camera,growth,{yaw:.64,pitch:.17},800,430);
      shared.pose(pct,'Still',0);
      const world=new Box3(),screen=new Box3();
      drawAtScale(shared,growth.scale,()=>{
        for(const i of skull){
          shared.mesh.getVertexPosition(i,point).applyMatrix4(shared.mesh.matrixWorld);
          world.expandByPoint(point);
          screen.expandByPoint(point.project(camera));
        }
      });
      const dims=[...world.getSize(new Vector3()).toArray(),...screen.getSize(new Vector3()).toArray().slice(0,2)];
      if(previous)assert.ok(dims.every((x,i)=>x>previous[i]),'head shrank at '+pct+'%');
      previous=dims;
    }
    const frame=renderCheck({shared,rigs},480,290,false,true);
    for(const pct of [100,115,maxPercent]){
      for(const mode of ['Still','Walk']){
        const result=frame(pct,false,.64,mode,.4);
        const adjusted=shared.alignment.center||shared.alignment.lean||shared.repaired.length||
          (pct>100&&shared.guard.gain!==1);
        if(!adjusted){
          const expected=frame(pct,true,.64,mode,.4);
          assert.ok(result.every((v,i)=>v===expected[i]),'pilot adult changed at '+pct+'%');
        }else {
          // Compare with the original at 100%, then check the unscaled
          // silhouette against the repaired adult as it grows past 100%.
          const centered=renderCheck({shared,rigs},480,290);
          const error=mismatch(centered(pct,false,0,mode,.4),centered(100,pct===100,0,mode,.4));
          assert.ok(error<.16,'corrected adult outline '+error);
          assert.ok(result.some((v,i)=>i%4===3&&v===255));
        }
      }
    }
  });
  test(name+' maintains lower limb thickness on both sides',async()=>{
    const {shared}=await decode(name);
    const {mesh}=shared;
    const {position,skinIndex,skinWeight}=mesh.geometry.attributes;
    const regions=new Map();
    for(let i=0;i<position.count;i++){
      let dominant=0;
      for(let k=1;k<4;k++)if(skinWeight.getComponent(i,k)>skinWeight.getComponent(i,dominant))dominant=k;
      const bone=mesh.skeleton.bones[skinIndex.getComponent(i,dominant)].name;
      const match=/^(front|rear).*([LR])_/.exec(bone);
      if(!match)continue;
      const region=match[1]+match[2];
      if(!regions.has(region))regions.set(region,[]);
      regions.get(region).push(i);
    }
    assert.equal(regions.size,4);
    for(const pct of [0,14,25,44,50,66,75,86,100]){
      shared.pose(pct,'Still',0);
      for(const [region,indices] of regions)for(const height of [.08,.1,.12,.14]){
        const band=indices.filter(i=>Math.abs(position.getY(i)-height)<.01);
        const xs=band.map(i=>position.getX(i));
        const zs=band.map(i=>position.getZ(i));
        assert.ok(band.length>5 && Math.max(...xs)-Math.min(...xs)>.04 &&
          Math.max(...zs)-Math.min(...zs)>.028,region+' narrowed at '+height+' and '+pct+'%');
      }
    }
  });
  test(name+' draws solid intermediate outlines and retains source silhouettes',async()=>{
    const frame=renderCheck(await decode(name));
    for(const yaw of [0,.7,Math.PI/2,Math.PI]){
      for(const pct of [0,50,100]){
        const error=mismatch(frame(pct,true,yaw),frame(pct,false,yaw));
        assert.ok(error<.16,'silhouette difference '+error+' at '+pct+' yaw '+yaw);
      }
      for(const pct of [14,25,44,75,86]){
        const pixels=frame(pct,false,yaw,'Walk',.36);
        let coverage=0;
        for(let i=3;i<pixels.length;i+=4){
          if(pixels[i]===0)continue;
          assert.equal(pixels[i],255);
          coverage++;
        }
        assert.ok(coverage>1000);
      }
    }
  });
}

test('Skitter keeps both knees forward across both transitions and the entire stride',async()=>{
  const {shared,rigs}=await decode('skitter');
  for(const r of rigs)r.mixer.clipAction(r.animations.find(a=>a.name==='Walk')).play();
  // Track the same skin around each adult pivot, independent of which
  // joints (or hocks) the younger source rigs use to deform the legs.
  const {geometry,skeleton}=rigs[2].mesh;
  const position=geometry.attributes.position;
  const legs=['L','R'].map(side=>{
    return ['rearLeg'+side+'_01','rearLeg'+side+'_02','rearFoot'+side+'_01'].map(name=>{
      const j=skeleton.bones.findIndex(b=>b.name===name);
      const pivot=new Vector3().setFromMatrixPosition(skeleton.boneInverses[j].clone().invert());
      const near=[],p=new Vector3();
      for(let i=0;i<position.count;i++){
        if(p.fromBufferAttribute(position,i).distanceTo(pivot)<.074)near.push(i);
      }
      assert.ok(near.length>10);
      return ()=>near.reduce((v,i)=>v.add(shared.mesh.getVertexPosition(i,p)),new Vector3()).divideScalar(near.length);
    });
  });
  const duration=rigs[2].animations.find(a=>a.name==='Walk').duration;
  for(let pct=0;pct<=100;pct+=5)for(let frame=0;frame<24;frame++){
    shared.pose(pct,'Walk',frame*duration/24);
    for(const leg of legs){
      const [hip,knee,ankle]=leg.map(sample=>sample());
      const axis=hip.sub(ankle);
      const bend=knee.sub(ankle).cross(axis).z/axis.lengthSq();
      assert.ok(bend>.04,'knee collapsed at '+pct+'%, frame '+frame+' bend '+bend);
    }
  }
});
