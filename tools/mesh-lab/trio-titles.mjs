import {once} from 'node:events';
import {filmType} from './film-type.mjs';
import {replayMonitor} from './replay.mjs';
import {leagueTraits} from '../../mobile/src/decisionTraits.ts';

const width=1920,height=860,top=152;
const {label,frame,draw,digits,gold,ivory,mint}=filmType(width,height);
const ink=[11,19,20],sub=[152,177,169],line=[48,68,64],red=[245,145,118];
const text=(s,x,y,size,color=ivory,font)=>draw(label(s,size,font),x,y,color);
function bar(x,y,w,h,c){
 for(let row=y;row<y+h;row++)frame.fill(Buffer.from(c),3*(width*row+x),3*(width*row+x+w));
}
const players=[];
for(const [i,name] of ['Pumice','Fresco','Mosaic'].entries()){
 const id=Number(process.argv[2+i]);
 const {forms,history}=await replayMonitor(id);
 const returns=history.map(h=>h.signals.portfolio.returnBps/100);
 const traits=['bands','chest','claws','phoenix','sail','crown'].map(k=>({
  name:leagueTraits[k].name,hour:forms.findIndex(f=>f[k]?.strength>0)
 })).filter(t=>t.hour>=0).sort((a,b)=>a.hour-b.hour);
 players.push({name,id,returns,traits});
}
const stamp=i=>String(i).padStart(3,'0');
const background=Buffer.alloc(frame.length,Buffer.from(ink));
const pixels=Buffer.alloc(width*500*3);
async function compose(n){
 const close=n>=720,hour=Math.min(719,n);
 background.copy(frame);
 pixels.copy(frame,width*top*3);
 text('K O M O D O    /    L E A G U E',40,15,22,gold);
 text(close?'Final forms    /    Close-up':'Hourly growth    /    Simulated portfolios',672,14,23);
 text(close?'END OF MONTH':'HOUR',1620,18,17,sub);
 if(!close){digits(stamp(hour),1690,12,ivory);text('/   719',1750,14,20,sub)}
 bar(0,71,width,3,line);
 bar(0,71,Math.round(width*(hour+1)/720),3,gold);
 for(const [j,{name,id,returns,traits}] of players.entries()){
  const left=j*640,x=left+40;
  if(j)bar(left,75,2,height-75,line);
  text(name,x,84,39,ivory,'Georgia Bold');
  text('STRATEGY   '+String(id).padStart(4,'0'),left+452,103,16,sub);
  const r=returns[hour],color=r<0?red:mint;
  text('RETURN',x,669,16,sub);
  digits((r>=0?'+':'')+r.toFixed(2)+'%',x+98,663,color);
  text('PORTFOLIO   /   LOG SCALE',left+380,669,15,sub);
  bar(x,741,558,1,line);
  let last=741;
  for(let k=0;k<=hour;k++){
   const y=741-Math.round(16*Math.max(-2.7,Math.min(2.7,Math.log(Math.max(.0001,1+returns[k]/100)))));
   const px=x+Math.round(556*k/719);
   bar(px,Math.min(last,y),2,2+Math.abs(last-y),y<=741?mint:red);
   if(k===hour)bar(px-2,y-2,6,6,ivory);
   last=y;
  }
  const visible=traits.filter(t=>t.hour<=hour);
  text(visible.map(t=>t.name+'   /   H'+stamp(t.hour)).join('      +      ')||'No visible trait yet',x,799,20,visible.length?gold:sub);
 }
 if(!process.stdout.write(frame))await once(process.stdout,'drain');
}
let offset=0,n=0;
for await(const chunk of process.stdin){
 for(let i=0;i<chunk.length;){
  const count=chunk.copy(pixels,offset,i);
  offset+=count;i+=count;
  if(offset===pixels.length){await compose(n++);offset=0}
 }
}
if(offset||n!==870)throw Error('Incomplete film '+n);
