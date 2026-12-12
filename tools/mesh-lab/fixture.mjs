// Synthetic ridged ellipsoid for repeatable stress tests of simplification.
// This calibration object is never a character or an app asset.
import {Document,NodeIO} from '@gltf-transform/core';
export async function fixture(cols=96,rows=48){
 const doc=new Document(),buffer=doc.createBuffer(),scene=doc.createScene();
 const positions=[],normals=[],uv=[],indices=[];
 for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
  const a=(i%cols)/cols*2*Math.PI,b=j/rows*Math.PI;
  const y=Math.cos(b),x=Math.cos(a)*Math.sin(b),z=Math.sin(a)*Math.sin(b);
  const r=1+.012*Math.sin(a*18)*Math.sin(b*22);
  positions.push(2*x*r,.6*y*r,z*r);
  normals.push(x,y,z);
  uv.push(i/cols,j/rows);
  const n=j*(cols+1)+i;
  if(j<rows&&i<cols){
   if(j>0)indices.push(n,n+1,n+cols+1);
   if(j<rows-1)indices.push(n+1,n+cols+2,n+cols+1);
  }
 }
 const attr=(type,data)=>doc.createAccessor().setBuffer(buffer).setType(type).setArray(new Float32Array(data));
 const primitive=doc.createPrimitive().setAttribute('POSITION',attr('VEC3',positions))
  .setAttribute('NORMAL',attr('VEC3',normals)).setAttribute('TEXCOORD_0',attr('VEC2',uv))
  .setMaterial(doc.createMaterial('Test').setBaseColorFactor([.2,.7,.3,1]))
  .setIndices(doc.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(new Uint32Array(indices)));
 scene.addChild(doc.createNode().setTranslation([3,1,2]).setMesh(doc.createMesh().addPrimitive(primitive)));
 return Buffer.from(await new NodeIO().writeBinary(doc));
}
