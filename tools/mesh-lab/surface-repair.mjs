import {stageLimit} from '../../mobile/src/stageProgress.ts';
import {Vector3} from '../../mobile/node_modules/three/build/three.module.js';

// Use inverse bind matrices, never the current walk phase, to locate a foot.
// Build and playback both run this on a private copy of the adult attributes.
export function repairFeet(geometry,skeleton){
  const {position:p,skinIndex:j,skinWeight:w}=geometry.attributes;
  const names=skeleton.bones.map(b=>b.name);
  const joint=name=>new Vector3().setFromMatrixPosition(
    skeleton.boneInverses[names.indexOf(name)].clone().invert());
  const chest=joint('spine_03'),hip=joint('spine_01'),span=chest.x-hip.x;
  const repaired=[];
  for(const front of [true,false])for(const side of ['L','R']){
    const prefix=front?'front':'rear';
    const wrist=(front?'frontLeg':'rearFoot')+side+(front?'_04':'_01');
    const ankle=joint(wrist),sign=side==='L'?-1:1;
    const local=k=>names[k].startsWith(prefix)&&names[k].includes(side+'_');
    const candidates=[];
    let leak=0,count=0;
    for(let i=0;i<p.count;i++){
      const u=(p.getX(i)-hip.x)/span;
      if((front?u<=.5:u>.5||u<-.48)||sign*(p.getZ(i)-chest.z)<span*.105||
        p.getY(i)>ankle.y+.15*span)continue;
      candidates.push(i);
      if(p.getY(i)>.055*span)continue;
      count++;
      for(let k=0;k<4;k++)if(!local(j.getComponent(i,k)))leak+=w.getComponent(i,k);
    }
    if(!count||leak/count<=.05)continue;
    // Retain valid leg weights. Move only foreign influences to this ankle,
    // including a digit branch that was parented to the opposite wrist.
    for(const i of candidates)for(let k=0;k<4;k++){
      if(w.getComponent(i,k)>0&&!local(j.getComponent(i,k)))j.setComponent(i,k,names.indexOf(wrist));
    }
    repaired.push(prefix+side);
  }
  return repaired;
}

// The tail can pull the export origin sideways. Measure the center of the
// planted stance, and look for a head that also departs from that line.
export function stance(skeleton){
  const {bones,boneInverses}=skeleton;
  const pivot=name=>new Vector3().setFromMatrixPosition(
    boneInverses[bones.findIndex(b=>b.name===name)].clone().invert());
  const center=['frontLegL_04','frontLegR_04','rearFootL_01','rearFootR_01']
    .reduce((sum,name)=>sum+pivot(name).z/4,0);
  const chest=pivot('spine_03'),head=pivot('head_04');
  const span=chest.x-pivot('spine_01').x;
  const lean=head.z-center;
  // Preserve a little of a genuine head turn on strongly curved necks.
  // Moving the whole muzzle by the full offset shears the lower jaw.
  const correction=Math.sign(lean)*Math.min(Math.abs(lean),.11*span);
  return {center:Math.abs(center)>.06*span?center:0,span,
    lean:Math.abs(lean)>.035*span?correction:0,start:chest.x-.22*span,end:head.x};
}

export function alignSkull(position,{lean,start,end}){
  if(!lean)return;
  for(let i=0;i<position.count;i++){
    const t=Math.min(1,Math.max(0,(position.getX(i)-start)/(end-start)));
    position.setZ(i,position.getZ(i)-lean*t*t*(3-2*t));
  }
}

// Test the actual edge lengths at maximum extrapolation. If many edges
// change by over half, extending a juvenile pose is folding the surface.
// Preserve adult proportions and let the physical growth curve carry size.
export function growthGuard(geometry,stance,origin){
  const p=geometry.attributes.position,e=geometry.morphAttributes.position[1];
  const ix=geometry.index.array;
  let distorted=0;
  for(let k=0;k<ix.length;k++){
    const i=ix[k],j=ix[k%3===2?k-2:k+1];
    const x=p.getX(i)-p.getX(j),y=p.getY(i)-p.getY(j),z=p.getZ(i)-p.getZ(j);
    const d=x*x+y*y+z*z;
    if(d<1e-12)continue;
    const length=(x+e.getX(i)-e.getX(j))**2+(y+e.getY(i)-e.getY(j))**2+
      (z+e.getZ(i)-e.getZ(j))**2;
    if(length<.25*d||length>2.25*d)distorted++;
  }
  const strain=distorted/ix.length;
  // Preserve bilateral widening by subtracting the origin translation
  // with the same height taper used when the adult target was authored.
  const lateral=Math.abs(origin)>.06*stance.span;
  if(lateral){
    const corrected=e.clone();
    for(let i=0;i<corrected.count;i++){
      const w=Math.min(1,Math.max(0,(p.getY(i)-.105)/.22));
      corrected.setZ(i,corrected.getZ(i)+origin*w*(stageLimit-2));
    }
    geometry.morphAttributes.position[1]=corrected;
  }
  // An entire chest can move up or back without straining individual
  // edges. Measure that motion relative to the animal's torso length.
  let travel=0,count=0;
  for(let i=0;i<p.count;i++){
    if(p.getX(i)<0||p.getY(i)<.14)continue;
    travel+=e.getX(i)**2+e.getY(i)**2+e.getZ(i)**2;
    count++;
  }
  const largeShift=travel>count*(.14*stance.span)**2;
  // Limit extrapolation of a displaced pose to a quarter interval.
  return {strain,gain:strain>.02?0:(lateral||largeShift) ? .25/(stageLimit-2):1,lateral};
}
