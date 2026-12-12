import {NodeIO} from '@gltf-transform/core';

// All bodies have already been rotated into the same two-unit, X-forward frame.
// Use robust sagittal cross-sections so toes and outlying scales don't set girth.
export async function measure(file){
 const root=(await new NodeIO().read(file)).getRoot();
 const joint=name=>root.listNodes().find(n=>n.getName()===name).getWorldTranslation();
 const points=root.listMeshes()[0].listPrimitives()[0].getAttribute('POSITION').getArray();
 const hip=joint('spine_01'),chest=joint('spine_03'),head=joint('head_03');
 const length=chest[0]-hip[0];
 let nose=-Infinity;
 for(let i=0;i<points.length;i+=3)nose=Math.max(nose,points[i]);
 function depth(x,z){
  const y=[];
  for(let i=0;i<points.length;i+=3)
   if(Math.abs(points[i]-x)<.025&&Math.abs(points[i+2]-z)<.05)y.push(points[i+1]);
  if(y.length<12)throw Error('Insufficient body section in '+file);
  y.sort((a,b)=>a-b);
  return y[Math.floor(.98*y.length)]-y[Math.floor(.02*y.length)];
 }
 const torso=t=>depth(hip[0]+t*length,hip[2]+t*(chest[2]-hip[2]));
 const median=values=>values.sort((a,b)=>a-b)[1];
 const span=joint('head_01')[0]-joint('tail_01')[0];
 return {length,span,front:chest[1],rear:hip[1],reach:head[0]-chest[0],rise:head[1]-chest[1],waist:median([.22,.37,.50].map(torso)),shoulders:median([.68,.76,.86].map(torso)),
  skull:median([.16,.19,.22].map(d=>depth(nose-d,head[2])))};
}
export async function juvenileFit(name){
 const [a,b]=await Promise.all(['young','adult'].map(age=>measure('artifacts/trio/'+name+'-'+age+'-body.glb')));
 const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
 const waist=clamp(a.waist/b.waist,.65,.94),shoulders=clamp(a.shoulders/b.shoulders,.65,.94);
 const head=clamp((a.skull/b.skull)/shoulders,1.04,1.24);
 const spine=clamp(a.length/b.length,.75,1);
 // Match the height of each girdle, and the head position relative to the
 // shoulders, in units of the adult trunk. Preserve adult jaw orientation.
 const delta=key=>clamp((a[key]-b[key])/b.span,-.16,.16);
 return {waist,shoulders,head,spine,stance:{front:delta('front'),rear:delta('rear'),reach:delta('reach'),rise:delta('rise')}};
}
