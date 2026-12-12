// Orthographic, two-sided, face-shaded CPU rasterization. Use the actual
// triangle faces so texture and interpolated normals cannot mask defects.
export const reviewAngles={positiveZ:[0,0],negativeZ:[180,0],positiveX:[90,0],negativeX:[-90,0],above:[0,90],below:[0,-90],oblique:[40,17],opposite:[-140,17]};
const rad=Math.PI/180;
export function clayView({positions,indices},[yaw,elevation],width=1280,height=960,framing=null){
 const s=Math.sin(yaw*rad),c=Math.cos(yaw*rad),u=Math.sin(elevation*rad),v=Math.cos(elevation*rad);
 const projected=new Float32Array(positions.length);
 let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
 for(let i=0;i<positions.length;i+=3){
  const x=positions[i],y=positions[i+1],z=positions[i+2],forward=s*x+c*z;
  const a=c*x-s*z,b=forward*u-y*v;
  projected[i]=a;projected[i+1]=b;projected[i+2]=forward*v+y*u;
  left=Math.min(left,a);right=Math.max(right,a);top=Math.min(top,b);bottom=Math.max(bottom,b);
 }
 const camera=framing??{left,right,top,bottom};
 const scale=.9*Math.min(width/(camera.right-camera.left),height/(camera.bottom-camera.top));
 if(!Number.isFinite(scale)||scale<=0)throw Error('Collapsed projection');
 for(let i=0;i<projected.length;i+=3){
  projected[i]=(projected[i]-(camera.left+camera.right)/2)*scale+width/2;
  projected[i+1]=(projected[i+1]-(camera.top+camera.bottom)/2)*scale+height/2;
  projected[i+2]*=scale;
 }
 const depth=new Float32Array(width*height).fill(-Infinity),light=new Float32Array(width*height);
 let budget=500000000;
 for(let i=0;i<indices.length;i+=3){
  const a=3*indices[i],b=3*indices[i+1],d=3*indices[i+2];
  const x=projected[a],y=projected[a+1],z=projected[a+2];
  const bx=projected[b]-x,by=projected[b+1]-y,bz=projected[b+2]-z;
  const dx=projected[d]-x,dy=projected[d+1]-y,dz=projected[d+2]-z;
  const area=bx*dy-by*dx;
  if(Math.abs(area)<1e-10)continue;
  const minX=Math.max(0,Math.ceil(x+Math.min(0,bx,dx))),maxX=Math.min(width-1,Math.floor(x+Math.max(0,bx,dx)));
  const minY=Math.max(0,Math.ceil(y+Math.min(0,by,dy))),maxY=Math.min(height-1,Math.floor(y+Math.max(0,by,dy)));
  if(minX>maxX||minY>maxY)continue;
  budget-=(maxX-minX+1)*(maxY-minY+1);
  if(budget<0)throw Error('Excessive overdraw');
  const nx=by*dz-bz*dy,ny=bz*dx-bx*dz,len=Math.sqrt(nx*nx+ny*ny+area*area);
  const key=(-.48*nx-.72*ny+.5*area)*Math.sign(area)/len;
  const fill=(.68*nx-.45*ny-.5*area)*Math.sign(area)/len;
  const value=.29+.68*Math.max(key,0)+.37*Math.max(fill,0);
  for(let py=minY;py<=maxY;py++){
   for(let px=minX;px<=maxX;px++){
    const f=((px-x)*dy-(py-y)*dx)/area,g=((py-y)*bx-(px-x)*by)/area;
    if(f< -1e-7||g< -1e-7||f+g>1.0000001)continue;
    const h=z+f*bz+g*dz,j=py*width+px;
    if(h>depth[j]){depth[j]=h;light[j]=value}
   }
  }
 }
 const data=Buffer.alloc(width*height*4);
 let pixels=0;
 for(let j=0;j<depth.length;j++){
  const i=4*j;
  data[i+3]=255;
  if(depth[j]===-Infinity){data[i]=19;data[i+1]=25;data[i+2]=31;continue}
  pixels++;
  // Local depth contrast makes folds visible without drawing extra outlines.
  let occlusion=0;
  for(const step of [2,6,15]){
   for(const delta of [step,-step,step*width,-step*width]){
    const gap=(depth[j+delta]-depth[j])/step;
    if(gap>0&&gap<6)occlusion+=Math.min(1,gap);
   }
  }
  const value=Math.min(1,light[j]*(1-.035*occlusion));
  data[i]=Math.round(248*value);data[i+1]=Math.round(227*value);data[i+2]=Math.round(202*value);
 }
 return {image:{width,height,data},camera,pixels,projectedWidth:right-left,projectedHeight:bottom-top};
}
