import {Ray,SkinnedMesh,Triangle,Vector3,type Object3D} from 'three';

// Find a patch once in the original pose, then follow its three vertices
// through both the hourly build and the animation. No model-specific indices.
export function monitorSurface(root:Object3D){
 const bodies:SkinnedMesh[]=[];
 root.traverse(o=>{if(o instanceof SkinnedMesh)bodies.push(o)});
 if(bodies.length!==1)return null;
 const body=bodies[0],index=body.geometry.index;
 if(!index||index.count>1200000)return null;
 const bone=(name:string)=>body.skeleton.getBoneByName(name);
 const joint=(name:string)=>bone(name)?.getWorldPosition(new Vector3());
 const point=(i:number,v:Vector3)=>body.getVertexPosition(i,v).applyMatrix4(body.matrixWorld);
 const points=Array.from({length:body.geometry.attributes.position.count},(_,i)=>point(i,new Vector3()));
 function cast(origin:Vector3,direction:Vector3){
  const ray=new Ray(origin,direction.clone().normalize()),hit=new Vector3();
  let best=Infinity,anchor=null;
  for(let n=0;n<index!.count;n+=3){
   const i=index!.getX(n),j=index!.getX(n+1),k=index!.getX(n+2);
   if(!ray.intersectTriangle(points[i],points[j],points[k],false,hit))continue;
   const distance=origin.distanceToSquared(hit);
   if(distance>=best)continue;
   const weights=Triangle.getBarycoord(hit,points[i],points[j],points[k],new Vector3());
   if(weights){best=distance;anchor={i,j,k,weights}}
  }
  if(!anchor)return null;
  const {i,j,k,weights:w}=anchor,temp=new Vector3();
  return (base:Vector3)=>base.copy(point(i,temp)).multiplyScalar(w.x)
   .addScaledVector(point(j,temp),w.y).addScaledVector(point(k,temp),w.z);
 }
 return {joint,bone,cast};
}
export type MonitorSurface=NonNullable<ReturnType<typeof monitorSurface>>;
