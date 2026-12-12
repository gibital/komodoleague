import {BufferAttribute,BufferGeometry,Color,DoubleSide,Matrix4,Mesh,MeshStandardMaterial,Quaternion,Vector3,type Object3D} from 'three';
import type {DataTexture} from 'three';
import type {MonitorSurface} from './monitorSurface.ts';

type Vec=[number,number,number];
export type Plate={
 anchor:(v:Vector3)=>Vector3;
 rotation:(q:Quaternion)=>Quaternion;
 length:Vector3;width:Vector3;normal:Vector3;
 jade:boolean;delay:number;
};

// A closed, keeled scale. The outer two strips make a narrow bronze lip,
// with dark undersides between overlapping rows. All plates of one trait
// share a single draw call and one fixed topology throughout the replay.
export function scales(root:Object3D,name:string,plates:Plate[],span:number,map:DataTexture){
 if(!plates.length)return null;
 const section=[
  [-1,0],[-.93,.36],[-.84,.42],[-.43,.73],[-.08,.93],[0,1.16],
  [.08,.93],[.43,.73],[.84,.42],[.93,.36],[1,0],[.8,-.33],[0,-.52],[-.8,-.33]
 ];
 const profile=[[0,.52],[.13,.82],[.32,1],[.50,.90],[.72,.62],[.87,.39],[.96,.17],[1,.024]];
 const sides=section.length,n=profile.length*sides,indices:number[]=[];
 const positions=new Float32Array(plates.length*n*3),colors=new Float32Array(positions.length);
 const uv=new Float32Array(plates.length*n*2);
 const stone=new Color('#343941'),jade=new Color('#53937b'),gold=new Color('#f9c367'),umber=new Color('#532f1b');
 const color=new Color();
 for(const [i,plate] of plates.entries()){
  const first=i*n;
  for(let r=0;r<profile.length;r++)for(let j=0;j<sides;j++){
   const a=first+r*sides+j,b=first+r*sides+(j+1)%sides;
   if(r+1<profile.length)indices.push(a,b,a+sides,b,b+sides,a+sides);
   const [u]=profile[r],[x,y]=section[j];
   const offsetX=(i*.717)%1,offsetY=(i*.39)%1;
   uv[2*a]=.13*offsetX+.435*(x+1);
   uv[2*a+1]=.15*offsetY+.85*u;
   const vein=.5+.5*Math.sin(i*23.2+x*8.6+u*7+Math.sin(9*u+x*3.7));
   const rim=Math.abs(x)>=.93||r===profile.length-1;
   color.copy(plate.jade?jade:stone).lerp(umber,(1-u)**4)
    .lerp(gold,rim?.58+.40*vein:Math.max(0,(u-.88)*3.4)+(x===0?.15:0))
    .multiplyScalar((y<0?.32:.76+.42*y)*(.51+.67*vein)).toArray(colors,3*a);
  }
  for(let j=1;j<sides-1;j++){
   const end=first+n-sides;
   indices.push(first,first+j+1,first+j,end,end+j,end+j+1);
  }
 }
 const g=new BufferGeometry();
 g.setAttribute('position',new BufferAttribute(positions,3));
 g.setAttribute('uv',new BufferAttribute(uv,2));
 g.setAttribute('color',new BufferAttribute(colors,3));
 g.setIndex(indices);
 const mesh=new Mesh(g,new MeshStandardMaterial({map,vertexColors:true,roughness:.39,metalness:.25,side:DoubleSide}));
 mesh.name=name;mesh.visible=false;mesh.frustumCulled=false;
 root.add(mesh);
 const q=new Quaternion(),base=new Vector3(),along=new Vector3(),wide=new Vector3(),out=new Vector3();
 const v=new Vector3(),inverse=new Matrix4();
 function update(strength:number){
  mesh.visible=Number.isFinite(strength)&&strength>0;
  if(!mesh.visible)return;
  inverse.copy(root.matrixWorld).invert();
  for(const [i,plate] of plates.entries()){
   const t=Math.min(1,strength),growth=t*(1-plate.delay*(1-t));
   plate.anchor(base);
   plate.rotation(q);
   along.copy(plate.length).applyQuaternion(q).multiplyScalar(span*growth);
   wide.copy(plate.width).applyQuaternion(q).multiplyScalar(span*Math.sqrt(growth));
   out.copy(plate.normal).applyQuaternion(q).multiplyScalar(span*growth);
   for(let r=0;r<profile.length;r++){
    const [u,w]=profile[r];
    for(let j=0;j<sides;j++){
     const [x,y]=section[j];
     v.copy(base).addScaledVector(along,u).addScaledVector(wide,w*x)
      .addScaledVector(out,-.018*(1-u)**4+.024*Math.sin(Math.PI*u)+.021*y*w);
     v.applyMatrix4(inverse).toArray(positions,3*(i*n+r*sides+j));
    }
   }
  }
  g.attributes.position.needsUpdate=true;g.computeVertexNormals();
 }
 return {mesh,update,plates};
}

export function monitorPlates(root:Object3D,surface:MonitorSurface,kind:'chest'|'crown',map:DataTexture){
 const {joint,bone,cast}=surface;
 const neck=joint('head_01'),head=joint('head_03'),hip=joint('tail_01');
 if(!neck||!head||!hip)return null;
 const forward=neck.clone().sub(hip);forward.y=0;
 const span=forward.length();
 if(span<1e-5)return null;
 forward.normalize();
 const up=new Vector3(0,1,0),side=forward.clone().cross(up);
 const vec=([x,y,z]:Vec)=>forward.clone().multiplyScalar(x).addScaledVector(up,y).addScaledVector(side,z);
 const plates:Plate[]=[];
 function place(center:Vector3,parent:string,normal:Vec,reach:Vec,width:number,jade:boolean,delay:number){
  const joint=bone(parent),out=vec(normal).normalize(),along=vec(reach);
  if(!joint)return;
  const anchor=cast(center,out);
  if(!anchor)return;
  const inverse=joint.getWorldQuaternion(new Quaternion()).invert();
  const across=along.clone().cross(out).normalize().multiplyScalar(width);
  plates.push({anchor,rotation:q=>joint.getWorldQuaternion(q).multiply(inverse),
   normal:out,length:along,width:across,jade,delay});
 }
 if(kind==='chest'){
  // Roots trace a rising arc from the breastbone around each shoulder.
  for(let i=-6;i<=6;i++){
   const s=Math.sign(i),a=Math.abs(i),angle=i*.33;
   const center=neck.clone().addScaledVector(up,span*(-.094+.032*a));
   const radial:Vec=[Math.cos(angle),0,Math.sin(angle)];
   const jade=a<=1;
   place(center,'head_01',radial,
    [-.027-.023*a,-.162+.008*a,s*(-.026+.018*a)],jade?.081:.078,jade,a/9);
  }
  for(const s of [-1,1])for(let i=0;i<4;i++){
   const angle=s*(1.07+.38*i);
   const origin=neck.clone().addScaledVector(up,span*(.032+.019*i));
   place(origin,'head_01',[Math.cos(angle),.33,Math.sin(angle)],[-.19,-.054,.047*s],.074,i===3,.55);
  }
  for(const s of [-1,1])for(let i=0;i<3;i++){
   const origin=neck.clone().lerp(hip,.13+.091*i);
   place(origin,'spine_03',[0,.68,s],[-.162,-.071,s*.073],.075,false,.38+.12*i);
  }
 }else{
  // The skull joint can lie directly between the eyes. Follow the
  // posterior half of the skull towards the nape, including its pitch.
  const nape=joint('head_02');
  if(!nape)return null;
  const rear=(t:number)=>head.clone().lerp(nape,t);
  for(let i=-4;i<=4;i++){
   const a=Math.abs(i),angle=.177*i;
   place(rear(.145+.060*a),'head_03',[0,Math.cos(angle),Math.sin(angle)],
    [-.181+.009*a,.190-.032*a,.024*i],.041-.002*a,a===0||a===3,a/7);
  }
  // Smaller overlapping temple scutes sweep back rather than down over the jaw.
  for(const s of [-1,1])for(let i=0;i<3;i++){
   place(rear(.45+.08*i),'head_03',[0,1.23-.22*i,s],
    [-.136+.009*i,.057-.020*i,.052*s],.028,i===0,.57);
  }
  for(const s of [-1,1])for(let i=0;i<5;i++){
   const origin=rear(.55+.22*i);
   place(origin,'head_02',[0,1,.26*s],[-.121,.065-.012*i,.021*s],.033,i===2,.46+.092*i);
  }
 }
 return scales(root,kind,plates,span,map);
}
