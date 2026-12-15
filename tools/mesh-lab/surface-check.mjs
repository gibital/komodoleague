import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {AnimationMixer,MeshBasicMaterial,PerspectiveCamera} from '../../mobile/node_modules/three/build/three.module.js';
import {GLTFLoader} from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import {sharedSurface} from './shared-surface.mjs';
import {rasterize,blendLayers} from './review-cpu.mjs';
import {drawAtScale,frameGrowth,growthAt,maxPercent,applyLayer,shareMotion} from './review-growth.mjs';
import {execFileSync} from 'node:child_process';

export async function decode(name){
  const source=readFileSync('auction/review/build/'+name+'.js','utf8');
  const [original,extra]=source.split('\ndocument.currentScript.surface=');
  if(!extra)throw Error('Build the surface for '+name);
  const data=Buffer.from(JSON.parse(extra.trim().slice(0,-1)),'base64');
  const loader=new GLTFLoader().register(()=>({name:'geometry',loadMaterial:async()=>new MeshBasicMaterial()}));
  const rigs=await Promise.all(JSON.parse(original.slice(original.indexOf('['),original.lastIndexOf(']')+1)).map(async encoded=>{
    const raw=Buffer.from(encoded,'base64');
    const {scene,animations}=await loader.parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length),'');
    const mesh=scene.getObjectByProperty('isSkinnedMesh',true),mixer=new AnimationMixer(scene);
    return {scene,animations,mesh,mixer,raw};
  }));
  const shared=sharedSurface(rigs,new Float32Array(data.buffer,data.byteOffset,data.length/4));
  return {shared,rigs};
}

export function renderCheck({shared,rigs},width=600,height=320,skin=false,lifeSize=false){
  const camera=new PerspectiveCamera(27,width/height,.05,26);
  const skins=new Map();
  let active;
  function render(mesh){
    const n=mesh.geometry.attributes.position.count,depth=new Float32Array(width*height);
    const image={width,height,data:new Uint8ClampedArray(width*height*4)};
    const i=mesh===shared.mesh?2:rigs.findIndex(r=>r.mesh===mesh);
    if(skin&&!skins.has(i)){
      const {raw}=rigs[i],len=raw.readUInt32LE(12),json=JSON.parse(raw.subarray(20,len+20));
      const texture=json.materials[0].pbrMetallicRoughness.baseColorTexture.index;
      const view=json.bufferViews[json.images[json.textures[texture].source].bufferView];
      const offset=len+28+(view.byteOffset??0);
      // Avoid synchronous bidirectional pipes for large decoded images.
      const input='artifacts/trio/skin-'+process.pid+'-'+i+'.jpg';
      writeFileSync(input,raw.subarray(offset,offset+view.byteLength),{flag:'wx'});
      let data;
      try{
        data=execFileSync('magick',[input,'-resize','1536x1536!','-depth','8','rgba:-'],
          {timeout:20000,maxBuffer:12e6});
      }finally{unlinkSync(input)}
      skins.set(i,{width:1536,height:1536,data});
    }
    rasterize(mesh,camera,skins.get(i)??{width:1,height:1,data:[156,152,136]},image,depth,new Float32Array(n*7));
    return image.data;
  }
  return function frame(percent,original=false,yaw=0,mode='Still',time=0,centered=true,pitch=.12){
    const growth=growthAt(percent);
    const {layers,blend}=growth;
    if(mode!==active){
      for(const {mixer,animations} of rigs){
        mixer.stopAllAction();
        if(mode!=='Still')mixer.clipAction(animations.find(clip=>clip.name===mode)).play();
      }
      active=mode;
    }
    const display=lifeSize==='detail'?growthAt(100):growth;
    if(lifeSize){
      const zoom=lifeSize==='detail'&&yaw===Math.PI/2?1.45:1;
      frameGrowth(camera,lifeSize==='fixed'?growthAt(maxPercent):display,{yaw,pitch,zoom},width,height);
    }else{
      // Fixed magnification for measuring the unscaled source silhouettes.
      const distance=Math.max(2.5,4.35*height/width);
      const offset=original&&centered?shared.origins[layers[0].age]+shared.alignment.center:0;
      camera.position.set(Math.sin(yaw)*Math.cos(pitch)*distance,.3+Math.sin(pitch)*distance,offset+Math.cos(yaw)*Math.cos(pitch)*distance);
      camera.lookAt(0,.3,offset);camera.updateMatrixWorld();
    }
    const draw=rig=>drawAtScale(rig,lifeSize?display.scale:1,()=>render(rig.mesh));
    if(!original){shared.pose(percent,mode,time);return draw(shared)}
    for(const layer of layers){
      const {mesh,mixer,scene}=rigs[layer.age];
      mixer.setTime(time);
      applyLayer(mesh,layer,mode);
      scene.updateMatrixWorld(true);
    }
    const restore=mode!=='Still'&&layers.length===2?shareMotion(rigs[layers[0].age].mesh,rigs[layers[1].age].mesh,layers[0].next):null;
    const [left,right]=layers.map(l=>{const r=rigs[l.age];r.scene.updateMatrixWorld(true);return draw(r)});
    restore?.();
    if(right)blendLayers(left,right,blend);
    return left;
  };
}
export function mismatch(a,b){
  let union=0,xor=0;
  for(let i=3;i<a.length;i+=4){
    if(a[i]||b[i])union++;
    if(!!a[i]!==!!b[i])xor++;
  }
  return xor/union;
}
