// Derive an iris material in the rig's own UV space. The eye centers are
// measured on each side independently. UV islands may split a single eye.
import {scanFace} from './stage-face.mjs';
import {vertexStride} from './monitor.mjs';

const size=2048;
function smooth(lo,hi,x) {
  const t=Math.max(0,Math.min(1,(x-lo)/(hi-lo)));
  return t*t*(3-2*t);
}

export function eyeSamples(stage) {
  const {model,rest}=stage;
  const pixels=model.baseColor();
  const indices=model.scene.getObjectByProperty('isSkinnedMesh',true).geometry.index.array;
  const views=scanFace(stage);
  const eyes=views.map(({eye,x0,y0,depth,side})=>{
    if(!eye || eye.score<25)throw Error('Cannot determine iris color without a reliable pupil');
    const cx=x0+eye.x*.001,cy=y0-eye.y*.001,cz=side*depth[eye.y*360+eye.x];
    const radius=eye.r*.002;
    const samples=new Map();
    for(let i=0;i<indices.length;i+=3){
      const a=indices[i]*vertexStride;
      if(Math.abs(rest[a]-cx)>.05 || Math.abs(rest[a+1]-cy)>.05 || Math.abs(rest[a+2]-cz)>.05)continue;
      const b=indices[i+1]*vertexStride,c=indices[i+2]*vertexStride;
      const ax=rest[a+10]*size,ay=rest[a+11]*size;
      const bx=rest[b+10]*size,by=rest[b+11]*size;
      const dx=rest[c+10]*size,dy=rest[c+11]*size;
      const area=(bx-ax)*(dy-ay)-(by-ay)*(dx-ax);
      if(!area)continue;
      for(let y=Math.floor(Math.min(ay,by,dy));y<Math.max(ay,by,dy);y++){
        for(let x=Math.floor(Math.min(ax,bx,dx));x<Math.max(ax,bx,dx);x++){
          const B=((x+.5-ax)*(dy-ay)-(y+.5-ay)*(dx-ax))/area;
          const C=((y+.5-ay)*(bx-ax)-(x+.5-ax)*(by-ay))/area;
          const A=1-B-C;
          if(Math.min(A,B,C)<0)continue;
          const coord=k=>A*rest[a+k]+B*rest[b+k]+C*rest[c+k];
          const distance=Math.hypot(coord(0)-cx,coord(1)-cy,coord(2)-cz)/radius;
          if(distance>1.14)continue;
          const offset=4*(y*size+x);
          const light=.45*pixels[offset]+.45*pixels[offset+1]+.1*pixels[offset+2];
          samples.set(offset,{offset,distance,light});
        }
      }
    }
    return [...samples.values()];
  });
  return {pixels,eyes};
}

export function pigment({pixels,eyes}) {
  const ring=eyes.flat().filter(({distance,light})=>distance>.58&&distance<.92&&light>60&&light<205);
  if(!ring.length)throw Error('No iris pigmentation found');
  const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
  return [0,1,2].map(c=>median(ring.map(({offset})=>pixels[offset+c])));
}

// Keep the hatchling and juvenile materials intact. Only Mosaic's adult
// needs color continuity. Preserve the dark pupil, reflections and fine detail.
export function adultIris(name,stages) {
  if(name!=='mosaic')return null;
  const color=pigment(eyeSamples(stages[0]));
  const adult=eyeSamples(stages[2]);
  const original=pigment(adult);
  const mid=.45*original[0]+.45*original[1]+.1*original[2];
  for(const eye of adult.eyes)for(const {offset,distance,light} of eye){
    const strength=smooth(.32,.53,distance)*(1-smooth(.88,1.14,distance))*
      smooth(28,70,light)*(1-smooth(174,218,light));
    for(let c=0;c<3;c++){
      const value=adult.pixels[offset+c];
      const target=color[c]*(light/mid)**.72;
      adult.pixels[offset+c]=Math.min(255,Math.round(value+strength*(target-value)));
    }
  }
  return adult.pixels;
}
