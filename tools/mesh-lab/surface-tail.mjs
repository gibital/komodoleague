import {Vector3} from '../../mobile/node_modules/three/build/three.module.js';

const count=48,base=12;
const clamp=x=>Math.min(1,Math.max(0,x));
const ease=x=>clamp(x)**2*(3-2*clamp(x));
const mix=(a,b,t)=>a+(b-a)*t;

// Use the younger tail's path for both scans. Extend the guide back up
// to the pelvis, where the welded-distance trace omits the thick root.
function guide(stage){
  const hip=stage.joints.get('spine_01'),tail=stage.tail;
  const start=tail.at(0),length=hip.x-start.x;
  const path=Array.from({length:count+1},(_,i)=>{
    if(i>=base)return tail.at((i-base)/(count-base));
    const x=hip.x-length*i/base;
    const band=stage.p.filter(v=>Math.abs(v.x-x)<.016&&Math.abs(v.z-hip.z)<.115);
    const center=hip.clone().lerp(start,i/base);
    if(band.length>8&&i>=5){
      for(const k of ['y','z']){
        const values=band.map(v=>v[k]).sort((a,b)=>a-b);
        center[k]=(values[Math.floor(.05*values.length)]+values[Math.floor(.95*values.length)])/2;
      }
    }
    return center;
  });
  // Smooth the trace so uneven vertex density cannot wobble the normal.
  for(let pass=0;pass<4;pass++){
    const old=path.map(v=>v.clone());
    for(let i=1;i<path.length-1;i++)path[i].lerp(old[i-1].lerp(old[i+1],.5),.5);
  }
  const frames=path.map((center,i)=>{
    const axis=path[Math.min(i+1,count)].clone().sub(path[Math.max(0,i-1)]).normalize();
    const side=new Vector3(0,1,0).cross(axis).normalize();
    return {center,side,up:axis.cross(side)};
  });
  const delta=new Vector3();
  const segments=path.slice(1).map((v,i)=>v.clone().sub(path[i]));
  return (p,offset)=>{
    if(p.x>=hip.x-.14*length)return;
    let best=Infinity,t=0;
    for(const [i,d] of segments.entries()){
      delta.subVectors(p,path[i]);delta.z+=offset;
      const f=clamp(delta.dot(d)/Math.max(1e-12,d.lengthSq()));
      const dist=delta.addScaledVector(d,-f).lengthSq();
      if(dist<best){best=dist;t=i+f}
    }
    if(t<=2||t>=count)return;
    const i=Math.floor(t);
    const at=key=>frames[i][key].clone().lerp(frames[i+1][key],t-i);
    const side=at('side').normalize(),up=at('up').normalize();
    delta.subVectors(p,at('center'));delta.z+=offset;
    return {t,side,up,x:delta.dot(side),y:delta.dot(up)};
  };
}

// Compare widths and heights in planes perpendicular to the curved path.
// Apply the same affine correction to both sides of each ring. This keeps
// scale relief and the authored twist without pinning individual vertices.
export function fitTail(a,b,field){
  const project=guide(b);
  const root=a.joints.get('spine_01').x,span=root-a.joints.get('tail_05').x;
  const hipHeight=a.joints.get('spine_01').y;
  const weights=a.p.map(v=>{
    const t=(root-v.x)/span;
    // Keep the heels and toes under the pelvis out of the measurement.
    return ease((t-.06)/.07)*Math.max(ease((t-.23)/.1),ease((v.y/hipHeight-.52)/.32));
  });

  // Exclude the legs from the first few sections.
  function sections(points){
    const bins=Array.from({length:count+1},()=>[]);
    for(const p of points)if(p&&(p.t>9||Math.abs(p.x)<.108&&Math.abs(p.y)<.125)){
      for(let j=Math.max(0,Math.ceil(p.t-.72));j<=Math.min(count,p.t+.72);j++)bins[j].push(p);
    }
    return bins.map(bin=>['x','y'].map(k=>{
      if(bin.length<8)return null;
      const values=bin.map(v=>v[k]).sort((a,b)=>a-b);
      const lo=values[Math.floor(.03*values.length)],hi=values[Math.floor(.97*values.length)];
      return {center:(lo+hi)/2,radius:(hi-lo)/2};
    }));
  }
  const to=sections(b.p.map(p=>project(p,0)));
  // Reproject after the coarse pass to pick up residual errors where
  // the section crosses a steep bend. Dampen the second correction.
  for(const gain of [1,.45]){
    const samples=field.map((p,i)=>weights[i]?project(p,b.offset):null);
    adjust(samples,sections(samples),gain);
  }
  function adjust(samples,from,amount){
    const curve=from.map((pair,i)=>pair.map((src,k)=>{
      const dst=to[i][k];
      if(!src||!dst||src.radius<.003)return {gain:0,shift:0};
      const gain=Math.min(.35,Math.max(-.55,dst.radius/src.radius-1));
      return {gain,shift:dst.center-src.center*(1+gain)};
    }));
    for(const [i,p] of samples.entries()){
      if(!p)continue;
      const rootWeight=weights[i]*ease((p.t-2)/3);
      // A hind foot can sit directly under the root in projection.
      // Require vertical proximity too, fading across the underside.
      const w=rootWeight*ease((.18-Math.abs(p.x))/.075)*
        ease((.15-Math.abs(p.y))/.045)*ease((count-p.t)/5);
      if(!w)continue;
      const j=Math.floor(p.t);
      for(const [k,axis] of [p.side,p.up].entries()){
        const value=k?p.y:p.x;
        const delta=l=>{
          const {gain,shift}=curve[Math.min(count,l)][k];
          return gain*value+shift;
        };
        const smooth=l=>(delta(l-1)+5*delta(l)+delta(l+1))/7;
        field[i].addScaledVector(axis,amount*w*mix(smooth(j),smooth(j+1),p.t-j));
      }
    }
  }
}
