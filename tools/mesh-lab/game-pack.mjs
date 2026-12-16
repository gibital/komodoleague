// In the game, the shared surface holds the fitted shapes for all three ages.
// The two younger GLBs only contribute skeletons and motion. Keep the skinned
// node (one triangle) so GLTFLoader still binds its full animation skeleton.
import { NodeIO } from '@gltf-transform/core';
import { readFileSync,writeFileSync } from 'node:fs';
import { surfaceRigs } from './review-roster.mjs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../../auction/package.json', import.meta.url))('sharp');
await MeshoptSimplifier.ready;
const io = new NodeIO();
async function motion(encoded) {
  const doc = await io.readBinary(Buffer.from(encoded,'base64'));
  const root = doc.getRoot();
  const mesh = root.listMeshes()[0];
  const prim = mesh.listPrimitives()[0];
  const keep = new Set(root.listSkins().map(s=>s.getInverseBindMatrices()));
  for (const anim of root.listAnimations()) for (const sample of anim.listSamplers()){
    keep.add(sample.getInput());
    keep.add(sample.getOutput());
  }
  for (const tex of root.listTextures()) tex.dispose();
  for (const mat of root.listMaterials()) mat.dispose();
  for (const target of prim.listTargets()) target.dispose();
  mesh.setWeights([]).setExtras({});
  for (const a of root.listAccessors()) if (!keep.has(a)) a.dispose();
  const attribute = (type, array)=>doc.createAccessor().setBuffer(root.listBuffers()[0]).setType(type).setArray(array);
  prim.setAttribute('POSITION',attribute('VEC3',new Float32Array(9)))
    .setAttribute('JOINTS_0',attribute('VEC4',new Uint16Array(12)))
    .setAttribute('WEIGHTS_0',attribute('VEC4',new Float32Array([1,0,0,0,1,0,0,0,1,0,0,0])));
  return Buffer.from(await io.writeBinary(doc)).toString('base64');
}
// Compact a single index set across the adult rig, two fitted surfaces,
// pigments, skinning and growth displacements, preserving UV seams.
async function pack(rigs, surface) {
  const doc = await io.readBinary(Buffer.from(rigs[2],'base64'));
  const root=doc.getRoot(), mesh=root.listMeshes()[0], prim=mesh.listPrimitives()[0];
  const position=prim.getAttribute('POSITION'), n=position.getCount();
  const [index]=MeshoptSimplifier.simplify(new Uint32Array(prim.getIndices().getArray()),
    position.getArray(),3,19000*3,.012,[]);
  const [remap,count]=MeshoptSimplifier.compactMesh(index);
  function compact(array,width,precision=0){
    const result=new array.constructor(count*width);
    for(let i=0;i<n;i++)if(remap[i]<count)for(let j=0;j<width;j++){
      const value=array[i*width+j];
      result[remap[i]*width+j]=precision?Math.round(value*precision)/precision:value;
    }
    return result;
  }
  prim.getIndices().setArray(new Uint16Array(index));
  const names=mesh.getExtras().targetNames;
  const remove=names.indexOf('previous');
  if(remove>=0) {
    const target=prim.listTargets()[remove];
    target.getAttribute('POSITION').dispose();
    target.dispose();
    mesh.setWeights(mesh.getWeights().filter((_,i)=>i!==remove));
    mesh.setExtras({targetNames:names.filter((_,i)=>i!==remove)});
  }
  for(const a of [...prim.listAttributes(),...prim.listTargets().flatMap(t=>t.listAttributes())]){
    const quant=a===prim.getAttribute('WEIGHTS_0')?0:a===prim.getAttribute('NORMAL')?512:16384;
    a.setArray(compact(a.getArray(),a.getElementSize(),quant));
  }
  const mat=prim.getMaterial();
  for (const texture of root.listTextures()){
    const size=mat.getBaseColorTexture()===texture?1280:mat.getNormalTexture()===texture?768:256;
    texture.setImage(await sharp(texture.getImage()).resize(size).jpeg({quality:84}).toBuffer());
  }
  const source=Buffer.from(JSON.parse(surface.slice(surface.indexOf('=')+1)),'base64');
  const src=new Float32Array(source.buffer,source.byteOffset,source.length/4);
  if(src.length!==3+n*12)throw Error('Unexpected skin');
  const out=new Float32Array(3+12*count);
  out.set(src.subarray(0,3));
  for(let k=0;k<4;k++)out.set(compact(src.subarray(3+k*n*3),3,k%2?256:16384),3+k*count*3);
  rigs[2]=Buffer.from(await io.writeBinary(doc)).toString('base64');
  return 'document.currentScript.surface='+JSON.stringify(Buffer.from(out.buffer).toString('base64'));
}
for (const name of surfaceRigs) {
  const [source,surface] = readFileSync('auction/review/build/'+name+'.js','utf8').split(';');
  const rigs=JSON.parse(source.slice(source.indexOf('=')+1));
  for (const i of [0,1]) rigs[i]=await motion(rigs[i]);
  // Preserve face sampling density where simplification loses a pupil.
  const fitted = ['basalt','onyx'].includes(name) ? surface : await pack(rigs,surface);
  writeFileSync(process.argv[2]+'/'+name+'.js','document.currentScript.rigs='+JSON.stringify(rigs)+';\n'+fitted+';\n');
}
