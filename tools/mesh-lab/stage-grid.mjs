import {filmType} from './film-type.mjs';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const width=2250,height=1120;
const {frame,label,draw,ivory,gold}=filmType(width,height);
frame.fill(Buffer.from([11,19,20]));
draw(label('K O M O D O    /    L E A G U E',24),32,16,gold);
draw(label('Three rigs per animal     /     Fixed camera and scale     /     No performance effects',25),490,13,ivory);
const headings=['Hatchling','Halfway to juvenile','Juvenile','Halfway to adult','Adult'];
headings.forEach((s,i)=>draw(label(s,26),450*i+28,81,i%2?ivory:gold));
for(const [j,name] of ['Pumice','Fresco','Mosaic'].entries()){
 const file=process.argv[2]+'/'+name.toLowerCase()+'.jpg';
 const grid=execFileSync('ffmpeg',['-v','error','-i',file,'-pix_fmt','rgb24','-f','rawvideo','-'],{maxBuffer:5e6});
 const y=152+316*j;
 for(let i=0;i<5;i++)for(let k=0;k<316;k++){
  const a=3*((Math.floor(i*2/3)*316+k)*1350+450*(i*2%3));
  grid.copy(frame,3*((y+k)*width+450*i),a,a+1350);
 }
 draw(label(name,24,'Georgia Bold'),27,y+9,gold);
}
writeFileSync(1,frame);
