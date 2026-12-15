// Project both sides of the textured head into a common metric coordinate
// system. Preserve depth so that texture landmarks become 3D constraints.
import { Vector3 } from '../../mobile/node_modules/three/build/three.module.js';
const size=360, unit=.001, minEyeScore=25;
const clamp=x=>Math.min(1,Math.max(0,x));
const ease=x=>clamp(x)**2*(3-2*clamp(x));
export function scanFace({rest,model}) {
  const mesh=model.scene.getObjectByProperty('isSkinnedMesh',true);
  const count=mesh.geometry.attributes.position.count;
  const ix=mesh.geometry.index.array;
  const skin=model.baseColor();
  let tip=-Infinity;
  for(let i=0;i<count;i++) tip=Math.max(tip,rest[i*15]);
  const skull=mesh.skeleton.bones.find(b=>b.name==='head_03').getWorldPosition(new Vector3());
  const x0=tip-.34, y0=skull.y+.16;
  const views=[-1,1].map(side=>({
    side, depth:new Float32Array(size*size).fill(-Infinity),
    light:new Float32Array(size*size), x0,y0
  }));
  for(let i=0;i<ix.length;i+=3) {
    const a=ix[i]*15,b=ix[i+1]*15,c=ix[i+2]*15;
    if(Math.max(rest[a],rest[b],rest[c])<x0)continue;
    const ax=(rest[a]-x0)/unit,ay=(y0-rest[a+1])/unit;
    const bx=(rest[b]-x0)/unit,by=(y0-rest[b+1])/unit;
    const cx=(rest[c]-x0)/unit,cy=(y0-rest[c+1])/unit;
    const area=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
    if(!area)continue;
    for(let y=Math.max(0,Math.ceil(Math.min(ay,by,cy)));y<=Math.min(size-1,Math.max(ay,by,cy));y++) {
      for(let x=Math.max(0,Math.ceil(Math.min(ax,bx,cx)));x<=Math.min(size-1,Math.max(ax,bx,cx));x++) {
        const B=((x-ax)*(cy-ay)-(y-ay)*(cx-ax))/area;
        const C=((y-ay)*(bx-ax)-(x-ax)*(by-ay))/area;
        const A=1-B-C;
        if(Math.min(A,B,C)<0)continue;
        const sample=d=>A*rest[a+d]+B*rest[b+d]+C*rest[c+d];
        const z=sample(2),k=y*size+x;
        const t=4*((Math.floor(2048*sample(10))&2047)+2048*(Math.floor(2048*sample(11))&2047));
        for(const view of views)if(view.side*z>view.depth[k]){
          view.depth[k]=view.side*z;
          view.light[k]=.45*skin[t]+.45*skin[t+1]+.1*skin[t+2];
        }
      }
    }
  }
  for(const view of views) view.eye=eyeCenter(view);
  const [a,b]=views.map(v=>v.eye);
  if(a&&b&&Math.hypot(a.x-b.x,a.y-b.y)>16){
    const strong=a.score>b.score?a:b;
    const view=a===strong?views[1]:views[0];
    // A turned head can put a real pupil outside the mirrored search area.
    // Never replace a detected pupil with a low-confidence patch of scales.
    const mirrored=eyeCenter(view,strong);
    if(mirrored && mirrored.score>=minEyeScore)view.eye=mirrored;
  }
  return views;
}

// A pupil is dark at its center, surrounded on all sides by a lighter iris
// and lid. Search a range of radii, not a fixed location in the UV atlas.
function eyeCenter({light,depth},prior) {
  const ring=Array.from({length:20},(_,i)=>[Math.cos(i*Math.PI/10),Math.sin(i*Math.PI/10)]);
  const offsets=r=>ring.map(([x,y])=>Math.round(y*r)*size+Math.round(x*r));
  let best=-Infinity, eye;
  for(let r=5;r<=24;r++){
    // Small eyes are common. Expand the search when the initial ring
    // reaches the search boundary or fails to explain the dark center.
    if(r===14&&eye&&eye.r<13&&best>=45)break;
    const inner=offsets(.6*r),outer=offsets(1.42*r),edge=offsets(2.12*r);
    for(let y=55;y<212;y++)for(let x=145;x<276;x++){
      const k=y*size+x;
      if(light[k]>80||!Number.isFinite(depth[k]))continue;
      if(prior&&Math.hypot(x-prior.x,y-prior.y)>12)continue;
      // Eyelid corners and facial stripes can mimic the contrast of a pupil.
      // A real pupil sits on a convex surface, just below the brow.
      const curve=d=>(4*depth[k]-depth[k-d]-depth[k+d]-depth[k-size*d]-depth[k+size*d])/unit;
      const convexity=(curve(10)+curve(16))*.5;
      if(!Number.isFinite(convexity)||convexity<0)continue;
      let below=0;
      while(below<72&&Number.isFinite(depth[k-size*below]))below++;
      if(below<17||below>80)continue;
      let score=0;
      for(let i=0;i<ring.length;i++){
        const inside=light[k+inner[i]],outside=light[k+outer[i]];
        score+=Math.min(75,outside-inside)+.18*Math.min(120,light[k+edge[i]]-inside)-.48*inside;
      }
      score=score/ring.length - .18*light[k] - .002*(x-214)**2 - .001*(y-142)**2;
      score+=1.6*Math.min(12,convexity)-.012*(below-Math.max(33,2.6*r))**2;
      if(score>best){best=score;eye={x,y,r,score}}
    }
  }
  return eye;
}

// Trace the long thin crease between the lips. A continuous low-curvature
// path is more reliable than the darkest texel on a patterned jaw.
export function jawLine(view) {
  const line=traceLip(view,33);
  // Dark spots can lure the path away from the lip and back again. Measure
  // the vertical travel beyond a single sweep through the lip's full range.
  // Keep the detailed trace unless a smoother pass resolves a large detour.
  function detour(path){
    let travel=0;
    for(let x=1;x<path.length;x++)travel+=Math.abs(path[x]-path[x-1]);
    return travel-(Math.max(...path)-Math.min(...path));
  }
  const extra=detour(line);
  if(extra>size*.06){
    const stable=traceLip(view,80);
    if(detour(stable)<extra*.5)return stable;
  }
  return line;
}

function traceLip({light,depth,eye},penalty) {
  const at=(x,y)=>light[y*size+x];
  const start=125,end=330;
  let prev=new Float32Array(size);
  const back=new Int16Array(size*size);
  for(let x=start;x<=end;x++) {
    const next=new Float32Array(size).fill(-Infinity);
    let top=0,bottom=size-1;
    while(top<size&&!Number.isFinite(depth[top*size+x]))top++;
    while(bottom>0&&!Number.isFinite(depth[bottom*size+x]))bottom--;
    const lip=top+.65*(bottom-top);
    for(let y=eye.y+24;y<eye.y+94;y++) {
      const mid=at(x,y);
      const above=at(x,y-3)+at(x,y-4),below=at(x,y+3)+at(x,y+4);
      const contrast=Math.min(65,(above+below)/4-mid);
      const contrast2=(at(x,y-1)+at(x,y+1))/2-mid;
      const value=contrast+1.25*contrast2-.004*(y-eye.y-54)**2-(.026+.114*ease((x-225)/55))*(y-lip)**2;
      const i=y*size+x;
      if(!Number.isFinite(depth[i]))continue;
      for(let dy=-1;dy<=1;dy++){
        const score=prev[y+dy]+value-penalty*Math.abs(dy);
        if(score>next[y]){next[y]=score;back[i]=y+dy}
      }
    }
    prev=next;
  }
  const path=new Float32Array(size);
  let y=prev.indexOf(Math.max(...prev));
  for(let x=end;x>=start;x--){path[x]=y;y=back[y*size+x]}
  const smooth=new Float32Array(size);
  for(let x=0;x<size;x++){
    for(let j=-6;j<=6;j++)smooth[x]+=path[Math.min(end,Math.max(start,x+j))]*(7-Math.abs(j))/49;
  }
  return smooth;
}

function profile(view) {
  const top=new Float32Array(size),bottom=new Float32Array(size);
  for(let x=0;x<340;x++){
    let lo=0,hi=size-1;
    while(lo<size&&!Number.isFinite(view.depth[lo*size+x]))lo++;
    while(hi>0&&!Number.isFinite(view.depth[hi*size+x]))hi--;
    top[x]=lo;
    bottom[x]=hi;
  }
  view.top=top;
  view.bottom=bottom;
  view.jaw=jawLine(view);
}

function sample(values,x){
  const i=Math.floor(x);
  return values[i]+(values[i+1]-values[i])*(x-i);
}
function section(view,x,y){
  const ix=Math.round(x);
  const iy=Math.max(view.top[ix]+1,Math.min(view.bottom[ix]-1,Math.round(y)));
  return view.depth[iy*size+ix]*view.side;
}

export function faceGuide(a,b) {
  a.face??=scanFace(a);
  b.face??=scanFace(b);
  for(const view of [...a.face,...b.face]){
    if(!view.eye || view.eye.score<minEyeScore)throw Error('Uncertain pupil detection. Check the head texture before registering this rig.');
    if(!view.jaw)profile(view);
  }
  // A common section runs between the left and right skin surfaces. Each
  // side has its own pupil, so a turned or asymmetric head stays asymmetric.
  return a.p.map((p,k)=>{
    const x=(p.x-a.face[0].x0)/unit,y=(a.face[0].y0-p.y)/unit;
    if(x<20||y<0||y>=size||a.groups[k]!=='head')return null;
    const sx=Math.min(x,338);
    const left=section(a.face[0],sx,y),right=section(a.face[1],sx,y);
    const side=ease((p.z-left)/Math.max(.001,right-left));
    const interp=(l,r)=>l+(r-l)*side;
    // The pupil can migrate along the skull as the snout lengthens. Stop
    // that horizontal shift at the mouth, whose landmarks follow the tip.
    const tx=sx+interp(...a.face.map(({eye,jaw},i)=>{
      const above=ease((sample(jaw,sx)-y)/Math.max(1,sample(jaw,sx)-eye.y));
      return (b.face[i].eye.x-eye.x)*ease((338-sx)/(338-eye.x))*above;
    }));
    const txSafe=Math.max(1,Math.min(tx,338));
    const ty=interp(...a.face.map((view,i)=>{
      const other=b.face[i];
      const jaw=sample(view.jaw,sx),jawTo=sample(other.jaw,txSafe);
      const top=sample(view.top,sx),topTo=sample(other.top,txSafe);
      const chin=sample(view.bottom,sx),chinTo=sample(other.bottom,txSafe);
      if(y>=jaw)return jawTo+(y-jaw)*(chinTo-jawTo)/Math.max(1,chin-jaw);
      const mix=1-ease((Math.abs(sx-view.eye.x)-20)/72);
      const eye=top+(jaw-top)*.4,eyeTo=topTo+(jawTo-topTo)*.4;
      const anchor=eye+mix*(view.eye.y-eye);
      const anchorTo=eyeTo+mix*(other.eye.y-eyeTo);
      return y<anchor ? anchorTo+(y-anchor)*(anchorTo-topTo)/Math.max(1,anchor-top)
        : anchorTo+(y-anchor)*(jawTo-anchorTo)/Math.max(1,jaw-anchor);
    }));
    const l=section(b.face[0],txSafe,ty),r=section(b.face[1],txSafe,ty);
    const z=l+(r-l)*clamp((p.z-left)/Math.max(.001,right-left));
    if(!Number.isFinite(z+ty+tx))return null;
    const delta=new Vector3(b.face[0].x0+unit*(tx+x-sx),b.face[0].y0-unit*ty,z).sub(p);
    const view=a.face[side<.5?0:1];
    const eyeDistance=Math.hypot(sx-view.eye.x,y-view.eye.y);
    const lipDistance=Math.abs(y-sample(view.jaw,sx));
    const feature=1-ease((Math.min(eyeDistance,lipDistance)-6)/15);
    return {delta,weight:ease((x-20)/105)*ease((310-y)/65),feature};
  });
}
