import {filmType} from './film-type.mjs';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const width=2160,height=1212;
const {frame,label,draw,ivory,gold}=filmType(width,height);
frame.fill(Buffer.from([11,19,20]));
draw(label('K O M O D O    /    L E A G U E',23),34,15,gold);
draw(label('Three adults under the same trading histories     /     Hour 719     /     Equal scale',24),577,12,ivory);
const columns=['Original adult','Ash rings    /    1077','Jade mantle    /    3084','Sun sail + Solar crown    /    0177'];
columns.forEach((s,i)=>draw(label(s,28),540*i+32,76,ivory));
for(const [j,name] of ['Pumice','Fresco','Mosaic'].entries()){
 const y=144+356*j;
 const row=execFileSync('ffmpeg',['-v','error','-i',process.argv[2]+'/'+name.toLowerCase()+'.png','-pix_fmt','rgb24','-f','rawvideo','-'],{maxBuffer:3e6});
 if(row.length!==width*356*3)throw Error('Invalid comparison');
 row.copy(frame,3*y*width);
 draw(label(name,25,'Georgia Bold'),32,y+8,gold);
 for(let i=1;i<4;i++)for(let k=y;k<y+356;k++){
  const o=(k*width+i*540)*3;
  frame.fill(Buffer.from([42,63,60]),o,o+6);
 }
}
writeFileSync(1,frame);
