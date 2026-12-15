// One UV layout and one triangle graph. All fitting is in the bind frame,
// before applying any animation. Coordinates are X forward, Y up.
import {Vector3,Quaternion} from '../../mobile/node_modules/three/build/three.module.js';
import {describe,tailProfile,skeletonField,smooth} from './stage-map.mjs';
import {faceGuide} from './stage-face.mjs';
import {repairFeet,stance} from './surface-repair.mjs';
import {matchKnees,unfoldLimbs} from './surface-limbs.mjs';
import {fitTail} from './surface-tail.mjs';
import {anatomy} from './anatomy.mjs';

const sat=x=>Math.min(1,Math.max(0,x));
const ease=x=>sat(x)**2*(3-2*sat(x));
const mix=(a,b,t)=>a+(b-a)*t;
export function landmarkStage({model,rest},age){
  const mesh=model.scene.getObjectByProperty('isSkinnedMesh',true);
  mesh.skeleton.pose();
  model.scene.updateMatrixWorld(true);
  if(age===2){
    mesh.geometry=mesh.geometry.clone();
    repairFeet(mesh.geometry,mesh.skeleton);
  }
  const a={...describe(model),rest,mesh};
  a.body=anatomy(mesh);
  a.offset=a.body.feet.reduce((s,f)=>s+f.center.z,0)/4;
  a.tail=tailProfile(a);
  // Measure the local radius at successive distances along curled tails.
  const bins=Array.from({length:33},()=>[]);
  a.tail.distance.forEach((d,i)=>{
    if(!Number.isFinite(d))return;
    const t=d/a.tail.length;
    const r=a.p[i].clone().sub(a.tail.at(t)).cross(a.tail.axis(t)).length();
    bins[Math.round(t*32)].push(r);
  });
  a.radius=bins.map(values=>values.sort((x,y)=>x-y)[Math.floor(values.length*.5)]??0);
  return a;
}

// Sample the body in a narrow sagittal strip so legs cannot become the
// lower outline. A rig can place the hip joint below the entire belly.
function torso(stage){
  const {joints,p,body}=stage;
  const hip=joints.get('spine_01'),chest=joints.get('spine_03');
  const start=mix(hip.x,joints.get('tail_05').x,.31);
  const axis=t=>t<0?mix(hip.x,start,-t):mix(hip.x,chest.x,t);
  const parameter=x=>(x-hip.x)/(x<hip.x?hip.x-start:chest.x-hip.x);
  // Narrow stances put toes and ankles under the chest, even on axis.
  const strip=p.filter((v,i)=>Math.abs(v.z-body.mid)<.038 &&
    (!/^(front|rear)/.test(stage.groups[i]) || v.y>.78*Math.min(hip.y,chest.y)));
  const bins=Array.from({length:51},(_,i)=>{
    const x=axis(i/20-1);
    const ys=strip.filter(v=>Math.abs(x-v.x)<.017).map(v=>v.y);
    if(!ys.length)return null;
    return {top:Math.max(...ys),bottom:Math.min(...ys)};
  });
  function at(t){
    const u=(t+1)*20,i=Math.floor(u);
    if(!bins[i]||!bins[i+1])return null;
    const val=k=>mix(bins[i][k],bins[i+1][k],u-i);
    return {x:axis(t),top:val('top'),bottom:val('bottom')};
  }
  return {parameter,at};
}

function legFrame(stage,key){
  const front=key.startsWith('front'),side=key.at(-1);
  const stem=(front?'front':'rear')+'Leg'+side+'_0';
  const joint=stage.joints.get(stem+(front?3:2));
  const root=stage.joints.get(stem+(front?2:1));
  if(front)return {root:root.y,knee:joint.y};
  const ankle=stage.joints.get('rearFoot'+side+'_01');
  const body=torso(stage).at(0);
  const hip=body?(body.top+body.bottom)/2:root.y;
  const t=(joint.y-ankle.y)/(root.y-ankle.y);
  // In some quadruped exports the second joint identifies the hock.
  // Find the forward knee higher up the leg instead of fitting to the hock.
  if(joint.x<mix(ankle.x,root.x,t)-.03 && joint.y<hip*.5){
    const points=stage.p.filter((v,i)=>stage.groups[i]===key&&v.y>hip*.45&&v.y<hip*.77);
    const leading=Math.max(...points.map(v=>v.x));
    const band=points.filter(v=>v.x>leading-.014);
    if(band.length){
      const knee=band.reduce((s,v)=>s+v.y,0)/band.length;
      const forward=mix(ankle.x,root.x,(knee-ankle.y)/(hip-ankle.y))+.08*(hip-ankle.y);
      return {root:hip,knee,forward};
    }
  }
  return {root:root.y,knee:joint.y};
}

// Sample paired leg cross sections from sole to elbow/knee and shoulder/hip.
// Two nearest surfaces can otherwise pull an entire shin onto a single side
// of the target, particularly when the direction of the bend changes.
function legProfile(stage,foot){
  const {key,floor}=foot;
  const {root,knee,forward}=legFrame(stage,key);
  const cut=Math.min(.061,knee*.5);
  const points=stage.p.filter((_,i)=>stage.groups[i]===key);
  const at=t=>t<1?mix(cut,knee,t):mix(knee,root,t-1);
  const bins=Array.from({length:21},(_,i)=>{
    const y=at(i/10);
    const band=points.filter(v=>Math.abs(v.y-y)<.013);
    if(band.length<5)return null;
    return ['x','z'].map(axis=>{
      const values=band.map(v=>v[axis]).sort((a,b)=>a-b);
      const lo=values[Math.floor(.025*values.length)],hi=values[Math.floor(.975*values.length)];
      return {center:(lo+hi)/2,width:hi-lo};
    });
  });
  // Keep the shin in front of the hip-to-ankle axis, easing the
  // correction to zero at both ends so the sole stays in place.
  if(forward!==undefined&&bins[10]){
    const lift=Math.max(0,forward-bins[10][0].center);
    for(const [i,bin] of bins.entries()){
      if(bin)bin[0].center+=lift*ease(1-Math.abs(i-10)/10);
    }
  }
  function section(t){
    const u=sat(t/2)*20,i=Math.min(19,Math.floor(u));
    if(!bins[i]||!bins[i+1])return null;
    return bins[i].map((v,j)=>({
      center:mix(v.center,bins[i+1][j].center,u-i),
      width:mix(v.width,bins[i+1][j].width,u-i)
    }));
  }
  return {section,at,floor,parameter:y=>y<knee?(y-cut)/(knee-cut):1+(y-knee)/(root-knee)};
}

function features(a,b){
  const face=faceGuide(a,b);
  // A pupil may be much larger in the hatchling. Expand a disk in
  // projected eye space, fading back into the fitted skull above the jaw.
  const eyes=a.face.map((view,i)=>{
    const point=f=>new Vector3(f.x0+f.eye.x*.001,f.y0-f.eye.y*.001,
      f.side*f.depth[f.eye.y*360+f.eye.x]);
    const dest=b.face[i];
    return {source:point(view),target:point(dest),dest,
      radius:view.eye.r*.001,scale:Math.max(.85,Math.min(2.5,dest.eye.r/view.eye.r))};
  });
  const {feet}=a.body;
  const sole=new Map(feet.map((f,i)=>{
    const other=b.body.feet[i];
    return [f.key,[f,other,legProfile(a,f),legProfile(b,other)]];
  }));
  const from=torso(a),to=torso(b);
  return a.p.map((v,i)=>{
    const f=face[i];
    if(f&&f.weight>.01){
      const {source,target,dest,radius,scale}=eyes[Number(v.z>a.body.mid)];
      const d=v.clone().sub(source),r=d.length();
      const falloff=1-ease((r-1.25*radius)/.065);
      const delta=f.delta.clone();
      if(falloff>0){
        const mapped=target.clone().addScaledVector(d,scale);
        const u=Math.round((mapped.x-dest.x0)*1000),vTop=Math.round((dest.y0-mapped.y)*1000);
        const z=dest.depth[vTop*360+u]*dest.side;
        if(Number.isFinite(z)){
          mapped.z=z;
          delta.lerp(mapped.sub(v),falloff);
        }
      }
      return {delta,w:f.weight,lock:Math.max(f.feature,falloff)};
    }
    const t=a.tail.distance[i]/a.tail.length;
    if(Number.isFinite(t)&&a.groups[i]==='tail'){
      const turn=new Quaternion().setFromUnitVectors(a.tail.axis(t),b.tail.axis(t));
      const j=Math.min(31,Math.floor(t*32));
      const radius=s=>mix(s.radius[j],s.radius[j+1],t*32-j);
      const scale=Math.max(.6,Math.min(1.8,(radius(b)+.004)/(radius(a)+.004)));
      const delta=v.clone().sub(a.tail.at(t)).applyQuaternion(turn).multiplyScalar(scale).add(b.tail.at(t)).sub(v);
      return {delta,w:ease(t/.22),lock:.42};
    }
    const pair=sole.get(a.groups[i]);
    if(pair){
      const [l,r,src,dst]=pair;
      const w=1-ease((v.y-l.floor-.04)/.095);
      // Keep the template's digits and orientation, moving the sole as a unit.
      const measure=(stage,foot)=>{
        if(!foot.size){
          const attr=stage.mesh.geometry.attributes.position;
          const xs=foot.sole.map(k=>attr.getX(k)),zs=foot.sole.map(k=>attr.getZ(k));
          foot.size=[Math.max(...xs)-Math.min(...xs),Math.max(...zs)-Math.min(...zs)];
        }
        return foot.size;
      };
      const ratio=k=>Math.max(.78,Math.min(1.35,measure(b,r)[k]/measure(a,l)[k]));
      const delta=r.center.clone().sub(l.center);
      delta.x+=(v.x-l.center.x)*(ratio(0)-1);
      delta.z+=(v.z-l.center.z)*(ratio(1)-1);
      const t=src.parameter(v.y),s=src.section(t),d=dst.section(t);
      if(t>=0&&t<1.92&&s&&d){
        const move=new Vector3(0,dst.at(t)-v.y,0);
        for(const [k,axis] of ['x','z'].entries()){
          const scale=Math.max(.64,Math.min(1.82,d[k].width/Math.max(.02,s[k].width)));
          move[axis]=d[k].center+(v[axis]-s[k].center)*scale-v[axis];
        }
        const strength=ease((v.y-src.at(0))/.035);
        delta.lerp(move,strength);
        return {delta,w:Math.max(w,ease((1.92-t)/.54)),lock:mix(.96,.68,strength)};
      }
      return {delta,w,lock:.96};
    }
    const u=from.parameter(v.x);
    const s=from.at(u),d=to.at(u);
    if(!s||!d||u>1.37)return null;
    const height=Math.max(.04,s.top-s.bottom);
    const y=mix(d.bottom,d.top,sat((v.y-s.bottom)/height));
    const delta=new Vector3(d.x-v.x,y-v.y,b.body.mid-a.body.mid);
    const w=ease((u+1)/.48)*ease((1.37-u)/.48);
    return {delta,w,lock:.48};
  });
}

// A vertex must stay in the same anatomical region even where a bent
// elbow almost touches a flank. Fit along the destination surface normal.
function surfaceIndex(b,size){
  const key=(x,y,z)=>x*1048576+y*1024+z;
  const grid=new Map();
  b.p.forEach((p,i)=>{
    const k=key(Math.floor(p.x/size),Math.floor(p.y/size),Math.floor(p.z/size));
    if(!grid.has(k))grid.set(k,[]);
    grid.get(k).push(i);
  });
  return (p,n,group)=>{
    const x=Math.floor(p.x/size),y=Math.floor(p.y/size),z=Math.floor(p.z/size);
    let score=Infinity,best=-1;
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++){
      const candidates=grid.get(key(x+dx,y+dy,z+dz));
      if(!candidates)continue;
      for(const i of candidates){
        const dist=p.distanceToSquared(b.p[i]);
        if(dist>score)continue;
        const dot=n.dot(b.n[i]);
        const cost=dist+size*size*(.27*(1-dot)+(group===b.groups[i]?0:.55));
        if(cost<score){score=cost;best=i}
      }
    }
    return best;
  };
}

// Detect broad shoulders or haunches that remain outside the younger
// silhouette after the nearest-surface pass. Measure lateral reach at
// successive heights and blend the correction through the flank.
function fitWidth(field,a,b){
  const center=stage=>stage.body.feet.reduce((s,f)=>s+f.center.z,0)/4;
  const mid=center(a);
  function profile(points,axis,stage){
    const hip=stage.joints.get('spine_01'),span=stage.body.span;
    const bins=Array.from({length:60},()=>[]);
    for(const v of points){
      const x=(v.x-hip.x)/span,k=Math.round(100*v.y);
      if(x<-.48||x>1.35||k<0||k>=bins.length)continue;
      bins[k].push(Math.abs(v.z-axis));
    }
    const widths=bins.map(bin=>bin.sort((a,b)=>a-b)[Math.floor(bin.length*.985)]??0);
    return widths.map((_,i)=>widths.slice(Math.max(0,i-3),i+4).reduce((s,w)=>s+w,0)/7);
  }
  const source=profile(field,mid,b),target=profile(b.p,center(b),b);
  const gains=source.map((s,i)=>s>.08&&target[i]>.06?Math.min(1,Math.max(.72,(target[i]+.006)/s)):1);
  // Ignore isolated outliers and minor differences in muscle definition.
  const excess=(lo,hi)=>gains.slice(lo,hi).reduce((s,v)=>s+1-v,0)/(hi-lo);
  if(excess(10,35)<.07&&excess(12,24)<.055&&excess(30,42)<.18)return;
  for(const v of field){
    const t=v.y*100,i=Math.floor(t);
    if(i<0||i+1>=gains.length)continue;
    const x=(v.x-b.joints.get('spine_01').x)/b.body.span;
    const mask=ease((x+.42)/.32)*ease((1.45-x)/.32)*ease((t-3)/8)*ease((48-t)/14);
    const factor=mix(gains[i],gains[i+1],t-i);
    v.z=mid+(v.z-mid)*mix(1,factor,mask);
  }
}

// A turned adult neck can leave a bulge on one side and a hollow on
// the other. The widest point of the whole animal misses both when a
// hind leg is wider. Fit each side of the forequarters independently.
function fitShoulders(field,a,b){
  const adult=stance(a.mesh.skeleton);
  if(Math.abs(adult.lean)<.07*adult.span)return;
  const {span,mid}=b.body,chest=b.joints.get('spine_03');
  const cell=.03*span,axis=mid-b.offset;
  function profile(points,center){
    const bins=Array.from({length:40},()=>[]);
    for(const v of points)if(v.x>chest.x-.36*span&&v.y>.1*span){
      bins[Math.round(v.y/cell)]?.push(v.z-center);
    }
    return bins.map((_,i)=>{
      const band=bins.slice(Math.max(i-1,0),i+2).flat().sort((a,b)=>a-b);
      if(band.length<24)return null;
      return [-band[Math.floor(.01*band.length)],band[Math.floor(.99*band.length)]];
    });
  }
  const src=profile(field,axis),dst=profile(b.p,mid);
  for(const v of field){
    const h=v.y/span;
    const weight=ease(((v.x-chest.x)/span+.45)/.35)*ease((h-.12)/.18)*ease((1.05-h)/.15);
    if(!weight)continue;
    const z=v.z-axis,side=z>0?1:0,t=v.y/cell,k=Math.floor(t);
    const shift=i=>{
      const width=src[i]?.[side],target=dst[i]?.[side];
      if(!width||!target||Math.min(width,target)<.06*span)return 0;
      const strength=ease((Math.abs(target-width)/span-.015)/.06);
      return Math.max(-.5,Math.min(.36,target/width-1))*strength;
    };
    // Smooth adjacent height bands and interpolate through their centers.
    const left=shift(k-1),lower=shift(k),upper=shift(k+1),right=shift(k+2);
    const gain=mix(left+2*lower+upper,lower+2*upper+right,t-k)/4;
    v.z+=weight*z*gain;
  }
}

export function fit(a,b){
  const constraints=features(a,b);
  let field=smooth(skeletonField(a,b),a.links,26);
  function guide(gain){
    for(const [i,c] of constraints.entries()){
      if(c)field[i].lerp(c.delta,c.w*(c.lock+(1-c.lock)*gain));
    }
  }
  guide(1);
  field=smooth(field,a.links,16);
  const at=new Vector3(),diff=new Vector3();
  for(const [size,passes] of [[.045,36],[.032,26],[.023,18],[.016,12],[.011,9],[.009,7]]){
    const closest=surfaceIndex(b,size);
    for(let step=0;step<2;step++){
      for(let i=0;i<field.length;i++){
        at.copy(a.p[i]).add(field[i]);
        const j=closest(at,a.n[i],a.groups[i]);
        if(j<0)continue;
        diff.copy(b.p[j]).sub(at);
        const normal=b.n[j];
        field[i].addScaledVector(normal,.67*diff.dot(normal)).addScaledVector(diff,.14);
      }
      guide(size*5);
      field=smooth(field,a.links,passes);
    }
  }
  // Relax sharp changes in displacement without erasing the original scales.
  const relaxed=smooth(field.map(v=>v.clone()),a.links,12);
  const out=new Float32Array(3*a.indexOf.length);
  for(const [i,v] of a.p.entries()){
    field[i].lerp(relaxed[i],.48*(1-(constraints[i]?.lock??0)));
    const p=field[i].add(v);
    p.y=Math.max(.0001,p.y);
    p.z-=b.offset;
    if(!Number.isFinite(p.x+p.y+p.z))throw Error('Non-finite fit');
  }
  fitWidth(field,a,b);
  // Limit local stretch and compression. Correct only the offending
  // edge, distributing the correction between its welded endpoints.
  const edges=[];
  for(const [i,neighbors] of a.links.entries())for(const j of neighbors)if(j>i){
    const d=a.p[i].distanceTo(a.p[j]);
    edges.push([i,j,.45*d,1.85*d]);
  }
  const edge=new Vector3();
  for(let pass=0;pass<12;pass++)for(const [i,j,min,max] of edges){
    const u=field[i],v=field[j];
    const length=edge.subVectors(v,u).length();
    if((length>=min&&length<=max)||length<1e-9)continue;
    const change=.4*(length-(length<min?min:max))/length;
    u.addScaledVector(edge,change);
    v.addScaledVector(edge,-change);
  }
  unfoldLimbs(a,field);
  // Smoothing across the shoulder can restore too much adult width.
  // Recheck the corrected field against the younger scan.
  fitWidth(field,a,b);
  matchKnees(a,b,field);
  fitTail(a,b,field);
  fitShoulders(field,a,b);
  a.indexOf.forEach((i,j)=>field[i].toArray(out,3*j));
  return out;
}
