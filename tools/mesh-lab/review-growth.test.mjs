import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { GLTFLoader } from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { AnimationMixer, MeshBasicMaterial, PerspectiveCamera, Triangle, Vector3 } from '../../mobile/node_modules/three/build/three.module.js';
import { applyLayer, growthAt, maxPercent, shareMotion } from './review-growth.mjs';
import { scanFace, jawLine } from './stage-face.mjs';
import { blendLayers, rasterize } from './review-cpu.mjs';
import { openStages } from './stage-motion.mjs';
import { reviewRigs } from './review-roster.mjs';

test('software rendering blends overlapping skin and partially covered contours', () => {
  const a = new Uint8ClampedArray([100,40,20,255, 1,2,3,255, 0,0,0,0]);
  const b = new Uint8ClampedArray([200,80,60,255, 0,0,0,0, 4,5,6,255]);
  blendLayers(a,b,.25);
  assert.deepEqual([...a],[125,50,30,255, 1,2,3,191, 4,5,6,64]);
});

function checkSoftwarePose(mesh) {
  const camera = new PerspectiveCamera(27,2,.05,26);
  camera.position.set(2.5,.8,3);
  camera.lookAt(.055,.3,0);
  camera.updateMatrixWorld();
  const width=400, height=200;
  const vertices = new Float32Array(mesh.geometry.attributes.position.count*7);
  const texture = {width:1,height:1,data:[150,110,80,255]};
  const image = {width,height,data:new Uint8ClampedArray(width*height*4)};
  rasterize(mesh,camera,texture,image,new Float32Array(width*height),vertices);
  assert.ok(image.data.some((value,i) => i%4===3 && value===255));
  const point = new Vector3();
  for (let i=0; i<mesh.geometry.attributes.position.count; i+=71) {
    mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld).project(camera);
    assert.ok(Math.abs((1+point.x)*width/2 - vertices[7*i]) < .001);
    assert.ok(Math.abs((1-point.y)*height/2 - vertices[7*i+1]) < .001);
  }
}

test('the growth slider is reversible across all landmarks and stops at the solver limit', () => {
  assert.equal(maxPercent, 132.5);
  for(const [p,meters] of [[0,.4],[50,1.4],[100,2.4],[maxPercent,3.6]]){
    assert.ok(Math.abs(growthAt(p).meters-meters)<1e-10);
  }
  for (const p of [-1, NaN, Infinity, maxPercent + .1]) assert.throws(() => growthAt(p));
  const ages = [0, 50, 100, maxPercent].map(p => growthAt(p).layers.map(layer => layer.age));
  assert.deepEqual(ages, [[0],[1],[2],[2]]);
  assert.equal(growthAt(maxPercent).layers[0].beyond, 1);
  for (let i = 0; i <= maxPercent * 10; i++) {
    const state = growthAt(i/10);
    assert.ok(state.blend >= 0 && state.blend <= 1);
    if(i){
      const last=growthAt((i-1)/10);
      assert.ok(state.scale>last.scale);
      assert.ok(state.pullback>last.pullback);
      assert.ok(state.scale/state.pullback>last.scale/last.pullback);
    }
  }
});

// Follow skin points on the original triangles, independent of vertex order
// or topology. Measure the two visible surfaces before they are composited.
function trackFace(stage,mesh) {
  const {index,attributes:{position}}=mesh.geometry;
  const points=Array.from({length:position.count},(_,i)=>new Vector3().fromBufferAttribute(position,i));
  return scanFace(stage).map(view=>{
    const line=jawLine(view);
    const samples=[view.eye,...[165,210,250,285,315].map(x=>({x,y:line[x]}))];
    return samples.map(({x,y})=>{
      const p=new Vector3(view.x0+x*.001,view.y0-y*.001,view.side*view.depth[Math.round(y)*360+x]);
      const tri=new Triangle(),q=new Vector3();
      let best=Infinity,vertices,weights;
      for(let i=0;i<index.count;i+=3){
        const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
        if(points[a].x<p.x-.05)continue;
        tri.setFromPointsAndIndices(points,a,b,c);
        tri.closestPointToPoint(p,q);
        if(q.distanceTo(p)>=best)continue;
        best=q.distanceTo(p);
        vertices=[a,b,c];
        weights=tri.getBarycoord(q,new Vector3()).toArray();
      }
      assert.ok(best<.002);
      return ()=>vertices.reduce((out,i,k)=>out.addScaledVector(mesh.getVertexPosition(i,q),weights[k]),new Vector3());
    });
  });
}

function checkTransitions(rigs,stages) {
  const tracks=rigs.map(({mesh},i)=>trackFace(stages[i],mesh));
  for(const mode of ['Still','Idle','Walk']){
    for(const {mixer,animations} of rigs){
      mixer.stopAllAction();
      if(mode!=='Still')mixer.clipAction(animations.find(clip=>clip.name===mode)).play();
    }
    for(const pct of [15,25,36,70,75,82,86,25])for(const t of [0,.25,.75,1.5]){
      const {layers}=growthAt(pct);
      const [a,b]=layers.map(layer=>{
        const {mesh,mixer,scene}=rigs[layer.age];
        mixer.setTime(t);
        applyLayer(mesh,layer,mode);
        scene.updateMatrixWorld(true);
        return mesh;
      });
      const restore=mode==='Still'?null:shareMotion(a,b,layers[0].next);
      const [left,right]=layers.map(({age})=>{
        rigs[age].scene.updateMatrixWorld(true);
        return tracks[age].map(side=>side.map(point=>point()));
      });
      restore?.();
      for(const side of [0,1]){
        assert.ok(left[side][0].distanceTo(right[side][0])<.005,mode+' eye separation at '+pct);
        for(let k=1;k<left[side].length;k++)
          assert.ok(Math.abs(left[side][k].y-right[side][k].y)<.007,mode+' jaw separation at '+pct);
      }
    }
  }
}

for (const name of reviewRigs) {
  const file = 'auction/review/build/' + name + '.js';
  test(name + ' preview matches registered replay surfaces at rest and animates all three skeletons',
    {skip:!existsSync(file)}, async () => {
      const data = readFileSync(file,'utf8');
      const assets = JSON.parse(data.slice(data.indexOf('['),data.lastIndexOf(']')+1));
      const loader = new GLTFLoader().register(() => ({
        name:'testGeometry', loadMaterial: async () => new MeshBasicMaterial(),
      }));
      const rigs = await Promise.all(assets.map(async (asset,age) => {
        const bytes = Buffer.from(asset,'base64');
        const {scene, animations} = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
        const mesh = scene.getObjectByProperty('isSkinnedMesh',true);
        const mixer = new AnimationMixer(scene);
        assert.deepEqual(animations.map(a => a.name), ['Idle','Walk']);
        for (const clip of animations) {
          mixer.clipAction(clip).play();
          mixer.setTime(.37);
          scene.updateMatrixWorld(true);
          mesh.skeleton.update();
          applyLayer(mesh,growthAt([25,75,maxPercent][age]).layers[0],clip.name);
          checkSoftwarePose(mesh);
          assert.ok(mesh.skeleton.boneMatrices.every(Number.isFinite));
          assert.ok(mesh.skeleton.boneMatrices.some((v,i) => i%16===12 && Math.abs(v)>.001));
          mixer.stopAllAction();
        }
        scene.updateMatrixWorld(true);
        return {mesh,scene,mixer,animations};
      }));
      const {pose,stages} = await openStages(name);
      const v = new Vector3();
      for (const percent of [0,16,25,49.9,50,75,100,115,maxPercent,0]) {
        const {layers} = growthAt(percent);
        const replay = pose({hour:{},progress:percent/50},0,'still');
        for (const [i,layer] of layers.entries()) {
          const {mesh} = rigs[layer.age];
          applyLayer(mesh, layer, 'Still');
          const {out,index} = replay.layers[i];
          assert.equal(layer.age,index);
          let error = 0;
          for (let k=0;k<mesh.geometry.attributes.position.count;k+=7) {
            mesh.getVertexPosition(k,v);
            error = Math.max(error, v.distanceTo(new Vector3().fromArray(out,15*k)));
          }
          assert.ok(error < 1e-5, name+' at '+percent+'%, error '+error);
        }
      }
      checkTransitions(rigs,stages);
    });
}
