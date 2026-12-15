import {Vector3} from '../../mobile/node_modules/three/build/three.module.js';

// An upper leg may carry torso weights. Its two surfaces can be pulled
// past one another when the target shoulder and leg have different heights.
// Measure orientation on the outer flank, independently of joint weights.
export function unfoldLimbs(a,field){
  const {p,joints}=a,hip=joints.get('spine_01'),span=joints.get('spine_03').x-hip.x;
  const ix=a.model.scene.getObjectByProperty('isSkinnedMesh',true).geometry.index.array;
  const zones=[];
  const u=new Vector3(),v=new Vector3();
  const normal=(q,i,j,k)=>u.subVectors(q[j],q[i]).cross(v.subVectors(q[k],q[i])).normalize().z;
  for(const front of [true,false])for(const side of ['R','L']){
    const sign=side==='R'?1:-1;
    const root=joints.get((front?'frontLeg':'rearLeg')+side+(front?'_02':'_01'));
    let total=0,folds=0;
    for(let t=0;t<ix.length;t+=3){
      const i=a.indexOf[ix[t]],j=a.indexOf[ix[t+1]],k=a.indexOf[ix[t+2]],point=p[i];
      if(Math.abs(point.x-root.x)>.21*span||point.y<.48*root.y||point.y>1.45*root.y||
        sign*(point.z-hip.z)<.17*span||normal(p,i,j,k)*sign<.65)continue;
      total++;
      if(normal(field,i,j,k)*sign<0)folds++;
    }
    if(total>20&&folds>.06*total)zones.push({root,sign});
  }
  if(!zones.length)return;
  // Smooth displacement, preserving the adult's local scale detail. Sample
  // in bind space so a fold cannot hide behind the opposite surface.
  const fall=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
  const delta=field.map((v,i)=>v.clone().sub(p[i]));
  // Bin offsets before applying a Gaussian kernel. This gives evenly
  // sampled skin and avoids a quadratic pass over the full resolution mesh.
  const radius=.21*span,cell=radius/3;
  const grid=new Map();
  for(const [i,q] of p.entries()){
    const key=[q.x,q.y,q.z].map(x=>Math.floor(x/cell)).join('/');
    if(!grid.has(key))grid.set(key,{sum:new Vector3(),point:new Vector3(),n:0});
    const bin=grid.get(key);
    bin.sum.add(delta[i]);bin.point.add(q);bin.n++;
  }
  const samples=[...grid.values()];
  for(const bin of samples){
    bin.sum.divideScalar(bin.n);
    bin.point.divideScalar(bin.n);
  }
  for(const {root,sign} of zones){
    const pool=samples.filter(({point:q})=>Math.abs(q.x-root.x)<span&&sign*(q.z-hip.z)>-.5*span);
    for(const [i,q] of p.entries()){
      const weight=fall((.49-Math.abs(q.x-root.x)/span)/.28)*fall((q.y/root.y-.15)/.38)*
        fall((1.95-q.y/root.y)/.7)*fall((sign*(q.z-hip.z)/span-.02)/.18);
      if(!weight)continue;
      u.set(0,0,0);
      let sum=0;
      for(const bin of pool){
        const d=q.distanceToSquared(bin.point)/(radius*radius);
        if(d>8)continue;
        const w=Math.exp(-d);
        u.addScaledVector(bin.sum,w);
        sum+=w;
      }
      field[i].lerp(u.divideScalar(sum).add(q),weight);
    }
  }
}
