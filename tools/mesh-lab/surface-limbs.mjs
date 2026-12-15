import {smooth as relax} from './stage-map.mjs';
import {Vector3} from '../../mobile/node_modules/three/build/three.module.js';

// Some exports put the second rear pivot at the hock on the adult and
// at a forward knee on the younger skeleton. The bone names then refer
// to different anatomy. Recover the younger knee arc from the outer leg.
export function matchKnees(a,b,field){
  const smooth=x=>x<0?0:x>1?1:x*x*(3-2*x);
  for(const side of ['L','R']){
    const sign=side==='R'?1:-1;
    const points=s=>['rearLeg'+side+'_01','rearLeg'+side+'_02','rearFoot'+side+'_01'].map(n=>s.joints.get(n));
    const bend=s=>{
      const [hip,knee,foot]=points(s),axis=hip.clone().sub(foot);
      return knee.clone().sub(foot).cross(axis).z/axis.lengthSq();
    };
    if(bend(a)>-.08||bend(b)<.08)continue;
    const [hip,knee,foot]=points(b),mid=b.body.mid-b.offset;
    const length=hip.y-foot.y;
    const scale=sign*(foot.z-b.body.mid);
    if(length<=1e-5||scale<=1e-5)continue;
    const reach=knee.x-foot.x;
    const [root,,ankle]=points(a);
    if(root.y-ankle.y<=1e-5)continue;
    const width=a.body.span;
    const inner=a.joints.get('spine_01').z;
    const stance=Math.abs(ankle.z-inner);
    if(stance<1e-5)continue;
    const blend=new Float32Array(field.length);
    for(const [i,q] of field.entries()){
      // Use the original, unfolded bind coordinates as the leg parameter.
      // Taper to zero across the sole, belly, tail and upper hip.
      const v=a.p[i],h=(v.y-ankle.y)/(root.y-ankle.y);
      const z=sign*(v.z-inner)/stance;
      if(z<.15)continue;
      const outer=smooth((z-.43)/.47);
      const x=(v.x-ankle.x)/width;
      blend[i]=smooth((z-.15)/.48)*smooth((h-1.18)/.43)*smooth((2.58-h)/.61)*smooth((.65-Math.abs(x))/.3);
      // The knee travels forward, then the thigh returns toward the hip.
      // Keep nearly the full bind width at the top and release the
      // ankle's lateral constraint as the muscle joins the torso.
      const strength=outer*smooth((.54-Math.abs(x-.08))/.24)*smooth((h+.12)/.46)*smooth((2.24-h)/.83);
      const thigh=smooth((h-.62)/.98);
      const arc=smooth((h+.1)/.82);
      const center=foot.x+arc*reach+(hip.x-knee.x)*thigh*.8;
      const axis=ankle.x+(root.x-ankle.x)*smooth(h/1.4)*.46;
      const y=foot.y+h*length*(.63+.045*thigh);
      q.x+=strength*(center+(v.x-axis)*(.86+.13*thigh)-q.x);
      q.y+=strength*(y-q.y)*.91;
      q.z+=strength*(mid+sign*scale+(v.z-ankle.z)*.75-q.z)*.55*(1-.55*thigh);
      const lateral=sign*(q.z-mid)/scale;
      const slope=(1-lateral)*smooth((q.y-foot.y)/length);
      q.y+=strength*.18*length*slope;
      q.y-=strength*length*.062*smooth(h/.76);
      q.x+=strength*thigh*width*.022;
      // Round the upper outside corner toward the pelvis.
      const cap=smooth((2.6-h)/1.05)*smooth((q.y-foot.y)/length)*
        smooth((.53-Math.abs((q.x-hip.x)/width))/.25);
      const sideWeight=smooth((lateral-.18)/.7)*smooth((z-.18)/.35);
      q.z-=sign*scale*cap*sideWeight*.29*smooth((q.y-hip.y+.36*length)/(.55*length));
      q.x+=width*cap*sideWeight*.075*smooth((hip.x+reach-q.x)/(.30*width));
    }
    // Blend only the attachment. The shin must stay free to flex.
    const relaxed=relax(field.map(q=>q.clone()),a.links,46);
    for(const [i,q] of field.entries()){
      q.lerp(relaxed[i],blend[i]);
      const x=(q.x-hip.x)/width,y=(q.y-foot.y)/length;
      const back=smooth((.08-x)/.31)*smooth((x+.54)/.38);
      const flank=smooth((sign*(q.z-mid)/scale-.16)/.46);
      q.y+=length*.17*smooth((1.13-y)/.47)*flank*back*smooth(y);
    }
  }
}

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
    // Hind limbs flex far enough to amplify even a small existing crease
    // under load. Leave headroom for the animated part of the stride.
    if(total>20&&folds>(front?.06:.025)*total)zones.push({root,sign});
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
