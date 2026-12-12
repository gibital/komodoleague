import {createRequire} from 'node:module';
import {Matrix4,Quaternion,Vector3} from '../../mobile/node_modules/three/build/three.module.js';
const {PNG}=createRequire(new URL('../../mobile/package.json',import.meta.url))('pngjs');
const srgb=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;

// Each rigid scale is one joint. The vertices stay local to its surface
// anchor, so the clip needs just two transform tracks per scale.
export function bakePlates(doc,model,hour){
 const root=doc.getRoot(),scene=root.listScenes()[0],buf=root.listBuffers()[0];
 const attr=(type,data)=>doc.createAccessor().setType(type).setArray(data).setBuffer(buf);
 const body=model.scene.getObjectByProperty('isSkinnedMesh',true);
 const primitive=root.listMeshes()[0].listPrimitives()[0];
 const {position,color}=body.geometry.attributes;
 model.frame(hour,0,'still');
 const xyz=new Float32Array(3*position.count);
 for(let i=0;i<position.count;i++)for(let k=0;k<3;k++)xyz[3*i+k]=position.getComponent(i,k);
 primitive.getAttribute('POSITION').setArray(xyz);
 // glTF COLOR_0 is bounded to [0,1]. Transfer channel gain into the base
 // map in linear space. Saturated source highlights may clip on export.
 const gain=[1,1,1];
 for(let i=0;i<color.array.length;i++)gain[i%3]=Math.max(gain[i%3],color.array[i]);
 primitive.setAttribute('COLOR_0',attr('VEC3',color.array.map((v,i)=>v/gain[i%3])));
 const texture=primitive.getMaterial().getBaseColorTexture();
 const image=PNG.sync.read(Buffer.from(texture.getImage()));
 for(let i=0;i<image.data.length;i++)if(i%4!==3){
  const c=image.data[i]/255,x=c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
  image.data[i]=Math.round(srgb(Math.min(1,x*gain[i%4]))*255);
 }
 texture.setImage(PNG.sync.write(image));
 for(const {bone} of model.motion.joints){
  const node=root.listNodes().find(n=>n.getName()===(bone.userData.name??bone.name));
  node.setTranslation(bone.position.toArray()).setRotation(bone.quaternion.toArray());
 }
 const ranges=[[0,position.count]],tracks=[];
 let start=position.count,material;
 for(const {mesh,plates} of model.ornaments){
  const {position:p,normal,uv,color}=mesh.geometry.attributes;
  const offset=start;start+=p.count;
  if(!mesh.visible)continue;
  ranges.push([offset,p.count]);
  if(!material){
   const {data,width,height}=mesh.material.map.image;
   const bytes=Buffer.from(data.map((v,i)=>i%4===3?v:Math.round(srgb(v/255)*255)));
   const tex=doc.createTexture('Mineral').setImage(PNG.sync.write({data:bytes,width,height})).setMimeType('image/png');
   material=doc.createMaterial('Scutes').setBaseColorTexture(tex).setMetallicFactor(.25).setRoughnessFactor(.39).setDoubleSided(true);
  }
  const skin=doc.createSkin(mesh.name);
  const scaffold=doc.createNode(mesh.name+' roots');
  scene.addChild(scaffold);skin.setSkeleton(scaffold);
  const indices=new Uint16Array(p.count*4),weights=new Float32Array(p.count*4);
  const vertices=new Float32Array(p.count*3),normals=new Float32Array(p.count*3);
  const stride=p.count/plates.length,v=new Vector3();
  const inverse=new Float32Array(16*plates.length);
  for(const [i,plate] of plates.entries()){
   const anchor=plate.anchor(new Vector3()),rotation=plate.rotation(new Quaternion());
   const node=doc.createNode(mesh.name+'_'+i).setTranslation(anchor.toArray()).setRotation(rotation.toArray());
   scaffold.addChild(node);skin.addJoint(node);
   new Matrix4().toArray(inverse,16*i);
   tracks.push({plate,node});
   const q=rotation.clone().invert();
   for(let k=i*stride;k<(i+1)*stride;k++){
    v.fromBufferAttribute(p,k).sub(anchor).applyQuaternion(q).toArray(vertices,k*3);
    v.fromBufferAttribute(normal,k).applyQuaternion(q).toArray(normals,k*3);
    indices[k*4]=i;weights[k*4]=1;
   }
  }
  skin.setInverseBindMatrices(attr('MAT4',inverse));
  const prim=doc.createPrimitive().setMaterial(material)
   .setAttribute('POSITION',attr('VEC3',vertices)).setAttribute('NORMAL',attr('VEC3',normals))
   .setAttribute('COLOR_0',attr('VEC3',color.array.map(v=>Math.min(1,v))))
   .setAttribute('TEXCOORD_0',attr('VEC2',uv.array.slice()))
   .setAttribute('JOINTS_0',attr('VEC4',indices)).setAttribute('WEIGHTS_0',attr('VEC4',weights))
   .setIndices(attr('SCALAR',mesh.geometry.index.array.slice()));
  scene.addChild(doc.createNode(mesh.name).setMesh(doc.createMesh(mesh.name).addPrimitive(prim)).setSkin(skin));
 }
 return {ranges,tracks};
}
