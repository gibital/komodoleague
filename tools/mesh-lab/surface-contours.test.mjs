import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from '../../mobile/node_modules/three/build/three.module.js';
import {anatomy} from './anatomy.mjs';
import {decode} from './surface-check.mjs';
import {surfaceRigs} from './review-roster.mjs';

// Measure the visible outline independently of the fitter. Stay ahead of
// the curled tip and behind the toes, where transverse slices are reliable.
for(const name of surfaceRigs){
  test(name+' follows both younger tail silhouettes from above',async()=>{
    const {shared,rigs}=await decode(name);
    for(const age of [0,1]){
      const {p,joints}=anatomy(rigs[age].mesh);
      shared.pose(age*50,'Still',0);
      const count=shared.mesh.geometry.attributes.position.count;
      const fitted=Array.from({length:count},(_,i)=>shared.mesh.getVertexPosition(i,new Vector3()));
      const root=joints.spine_01.x,length=root-joints.tail_05.x;
      const errors=[];
      for(let i=0;i<16;i++){
        const x=root-length*(.18+.03*i);
        function edges(points,offset){
          const band=points.filter(v=>Math.abs(v.x-x)<.012).map(v=>v.z+offset);
          assert.ok(band.length>4,'missing tail section at '+x);
          return [Math.min(...band),Math.max(...band)];
        }
        const source=edges(p,0),actual=edges(fitted,shared.origins[age]);
        for(const k of [0,1])errors.push(Math.abs(actual[k]-source[k])/length);
      }
      const mean=errors.reduce((s,x)=>s+x,0)/errors.length;
      assert.ok(mean<.008&&Math.max(...errors)<.025,
        'tail at '+age*50+'% mean '+mean+' peak '+Math.max(...errors));
    }
  });
}

// Inverted triangles and bilateral stride tests both missed the shelf.
// Scan outward across the top of each thigh, in units of leg height.
for(const name of ['flint','minnow']){
  test(name+' has a descending contour from pelvis to outer thigh',async()=>{
    const {shared,rigs}=await decode(name);
    for(const age of [0,1]){
      const {joints,mid,span,p}=anatomy(rigs[age].mesh);
      shared.pose(age*50,'Still',0);
      const count=shared.mesh.geometry.attributes.position.count;
      const fitted=Array.from({length:count},(_,i)=>shared.mesh.getVertexPosition(i,new Vector3()));
      for(const side of ['L','R']){
        const hip=joints['rearLeg'+side+'_01'],foot=joints['rearFoot'+side+'_01'];
        function drop(points,offset){
          const top=t=>{
            const band=points.filter(v=>Math.abs(v.x-hip.x)<.08*span&&
              Math.abs((v.z+offset-mid)/(foot.z-mid)-t)<.05).map(v=>v.y).sort((a,b)=>a-b);
            assert.ok(band.length>10);
            return band[Math.floor(.96*band.length)];
          };
          return (top(.7)-top(1.1))/(hip.y-foot.y);
        }
        const target=drop(p,0),actual=drop(fitted,shared.origins[age]);
        assert.ok(Math.abs(actual-target)<.13,side+' at '+age*50+'% drop '+actual+' expected '+target);
      }
    }
  });
}
