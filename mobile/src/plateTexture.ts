import {DataTexture,LinearFilter,LinearMipmapLinearFilter} from 'three';

// A small linear modulation map shared across the overlapping scutes.
// Mineral seams, growth lines and pitting stay fixed as the scales unfurl.
export function plateTexture(){
 const size=256,pixels=new Uint8Array(size*size*4);
 const hash=(x:number,y:number)=>{
  let h=Math.imul(x,132821)+Math.imul(y,87456293);
  h=Math.imul(h^(h>>>13),0x45d9f3b);
  return ((h^(h>>>16))&65535)/65535;
 };
 function noise(x:number,y:number){
  const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j;
  return (1-b)*((1-a)*hash(i,j)+a*hash(i+1,j))+b*((1-a)*hash(i,j+1)+a*hash(i+1,j+1));
 }
 for(let j=0;j<size;j++)for(let i=0;i<size;i++){
  const u=i/size,v=j/size,k=4*(j*size+i);
  const coarse=noise(11*u,8*v),fine=noise(48*u,51*v),pit=hash(i,j);
  const grain=noise(104*u+3*coarse,9*v);
  const seam=Math.abs(Math.sin(12*u+5*v+coarse*1.8+.39*fine));
  const line=seam<.035?1:seam<.10?-.46:0;
  const rings=Math.sin(179*v+11*Math.abs(u-.5)+2*coarse);
  const shade=.13+.28*coarse+.19*grain+.23*fine+.22*pit+.064*rings;
  for(let c=0;c<3;c++)pixels[k+c]=Math.round(255*Math.max(.03,Math.min(1,shade+line*(.62-.19*c))));
  pixels[k+3]=255;
 }
 const map=new DataTexture(pixels,size,size);
 map.magFilter=LinearFilter;map.minFilter=LinearMipmapLinearFilter;map.generateMipmaps=true;
 map.needsUpdate=true;
 return map;
}
