// Render the same three rig poses and shared surface as the habitat, without a browser.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../../auction/package.json', import.meta.url))('sharp');
import { fileURLToPath } from 'node:url';
import { GLTFLoader } from '../../mobile/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { MeshStandardMaterial, AnimationMixer, PerspectiveCamera, Vector3 } from '../../mobile/node_modules/three/build/three.module.js';
import { sharedSurface } from './shared-surface.mjs';
import { rasterize } from './review-cpu.mjs';
import { surfaceRigs } from './review-roster.mjs';
const [name, progress, rank] = process.argv.slice(2);
if (!surfaceRigs.includes(name) || !/^[123]$/.test(rank)) throw Error('Unknown winner');
const path = file => fileURLToPath(new URL('../../auction/' + file, import.meta.url));
const [source, surface] = readFileSync(path('review/build/'+name+'.js'),'utf8').split(';');
const parse = line => JSON.parse(line.slice(line.indexOf('=')+1));
const skin = Buffer.from(parse(surface),'base64');
const loader = new GLTFLoader().register(() => ({
  name:'geometry', loadMaterial:async()=>new MeshStandardMaterial()
}));
const rigs = [];
let jpg;
for(const data of parse(source)){
  const bytes = Buffer.from(data,'base64');
  const {scene,animations} = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  const mesh = scene.getObjectByProperty('isSkinnedMesh',true);
  const mixer = new AnimationMixer(scene);
  mixer.clipAction(animations.find(a=>a.name==='Idle')).play();
  rigs.push({scene,mixer,mesh});
  if (rigs.length < 3) continue;
  const length=bytes.readUInt32LE(12), gltf=JSON.parse(bytes.toString('utf8',20,20+length));
  const map=gltf.materials[gltf.meshes[0].primitives[0].material].pbrMetallicRoughness.baseColorTexture;
  const view=gltf.bufferViews[gltf.images[gltf.textures[map.index].source].bufferView];
  const start=28+length+(view.byteOffset??0);
  jpg=bytes.subarray(start,start+view.byteLength);
}
const rig=sharedSurface(rigs,new Float32Array(skin.buffer,skin.byteOffset,skin.length/4));
rig.pose(Number(progress),'Idle',.85);
const {mesh}=rig;
const size=1600;
const {info,data}=await sharp(jpg).ensureAlpha().raw().toBuffer({resolveWithObject:true});
const texture={width:info.width,height:info.height,data};
const camera=new PerspectiveCamera(32,1,.01,30);
const point=new Vector3(), target=new Vector3(0,.26,rig.alignment.center);
camera.position.set(2.08,.77,1.66).add(target);
camera.lookAt(target);
camera.updateMatrixWorld();
camera.userData.rim=.48;
const count=mesh.geometry.attributes.position.count;
let left=1,right=-1,low=1,high=-1;
for(let i=0;i<count;i++){
  mesh.getVertexPosition(i,point).project(camera);
  left=Math.min(left,point.x); right=Math.max(right,point.x);
  low=Math.min(low,point.y); high=Math.max(high,point.y);
}
const zoom=Math.min(1.82/(right-left),1.12/(high-low));
camera.zoom=zoom;
camera.updateProjectionMatrix();
camera.projectionMatrix.elements[8]=(left+right)*zoom/2;
camera.projectionMatrix.elements[9]=low*zoom+.65;
const image={width:size,height:size,data:new Uint8ClampedArray(size*size*4)};
rasterize(mesh,camera,texture,image,new Float32Array(size*size),new Float32Array(7*count));
const gold=['','#ffde91','#d2e4dd','#dda178'][Number(rank)];
const background=await sharp(path('public/clearing/horizon.webp')).resize(size,size)
  .blur(4).modulate({brightness:.73,saturation:.88}).png().toBuffer();
const svg=Buffer.from(`<svg width="1600" height="1600" xmlns="http://www.w3.org/2000/svg">
  <defs><radialGradient id="shade"><stop stop-color="#090f08" stop-opacity=".88"/>
  <stop offset="1" stop-color="#0a0903" stop-opacity="0"/></radialGradient>
  <linearGradient id="fade" x2="0" y2="1"><stop stop-color="#061912" stop-opacity=".72"/>
  <stop offset=".45" stop-color="#091609" stop-opacity=".08"/><stop offset="1" stop-color="#06160e" stop-opacity=".78"/></linearGradient></defs>
  <rect width="1600" height="1600" fill="url(#fade)"/>
  <ellipse cx="800" cy="1225" rx="785" ry="195" fill="url(#shade)"/>
  <rect x="44" y="44" width="1512" height="1512" stroke="${gold}" fill="none" stroke-width="2"/>
  <g font-family="serif" font-weight="bold" text-anchor="middle" fill="${gold}">
  <text x="800" y="163" font-size="60">K O M O D O   /   ${['','I','II','III'][rank]}</text>
  <text x="800" y="1470" font-size="110">${name[0].toUpperCase()+name.slice(1)}</text></g></svg>`);
const portrait=await sharp(background).composite([{input:svg},
  {input:Buffer.from(image.data.buffer),raw:{width:size,height:size,channels:4}}]).png().toBuffer();
process.stdout.write(await sharp(portrait).resize(900).png().toBuffer());
