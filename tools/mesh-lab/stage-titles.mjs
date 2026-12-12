import {once} from 'node:events';
import {filmType} from './film-type.mjs';
import {pathFor} from './stage-motion.mjs';
const names=process.argv.slice(2);
if(names.length!==3)throw Error('Expected three subjects');
const width=1920,height=864,top=162;
const {label,frame,draw,digits,gold,ivory,mint}=filmType(width,height);
const ink=[11,19,20],sub=[152,177,169],line=[48,68,64],red=[245,145,118];
const text=(s,x,y,size,color=ivory,font)=>draw(label(s,size,font),x,y,color);
function bar(x,y,w,h,c){
 for(let row=y;row<y+h;row++)frame.fill(Buffer.from(c),3*(width*row+x),3*(width*row+x+w));
}
const paths=await Promise.all([1077,0,177].map(pathFor));
const background=Buffer.alloc(frame.length,Buffer.from(ink)),pixels=Buffer.alloc(width*488*3);
async function compose(n){
 const h=Math.min(719,n);
 background.copy(frame);pixels.copy(frame,width*top*3);
 text('K O M O D O    /    L E A G U E',40,15,22,gold);
 text(n>=720?'Final forms    /    Close-up':'Three rigs    /    Simulated portfolios',675,14,23);
 text('HOUR',1620,18,17,sub);digits(String(h).padStart(3,'0'),1690,12,ivory);text('/   719',1750,14,20,sub);
 bar(0,71,width,3,line);bar(0,71,Math.round(width*(h+1)/720),3,gold);
 for(let j=0;j<3;j++){
  const left=j*640,x=left+38,{progress,bps}=paths[j][h],r=bps/100;
  if(j)bar(left,75,2,height-75,line);
  text(names[j],x,88,39,ivory,'Georgia Bold');
  text(['STRATEGY  1077','FLAT  CONTROL','STRATEGY  0177'][j],left+448,106,16,sub);
  text('RETURN',x,669,16,sub);
  digits((r>0?'+':'')+r.toFixed(2)+'%',x+91,663,r<0?red:r>0?mint:ivory);
  text('GROWTH',x+355,669,16,sub);
  digits((progress*50).toFixed(1)+'%',x+450,663,progress>2?gold:ivory);
  bar(x,746,558,4,line);bar(x,746,Math.round(progress*210),4,gold);
  for(const d of [0,210,420])bar(x+d,738,2,20,ivory);
  bar(x+Math.round(progress*210)-3,739,7,18,gold);
  for(const [k,s] of ['Hatchling','Juvenile','Adult','Beyond'].entries()){
   text(s,x+[0,175,398,494][k],778,19,progress>=k||k===3&&progress>2?gold:sub);
  }
 }
 if(!process.stdout.write(frame))await once(process.stdout,'drain');
}
let offset=0,n=0;
for await(const chunk of process.stdin)for(let i=0;i<chunk.length;){
 const count=chunk.copy(pixels,offset,i);offset+=count;i+=count;
 if(offset===pixels.length){await compose(n++);offset=0}
}
if(offset||n!==810)throw Error('Incomplete replay '+n);
