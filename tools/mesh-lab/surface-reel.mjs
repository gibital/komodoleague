// Render the packed review data directly, without a browser or graphics driver.
import {once} from 'node:events';
import {decode,renderCheck} from './surface-check.mjs';
import {filmType} from './film-type.mjs';
import {growthAt,maxPercent} from './review-growth.mjs';
import {surfaceRigs} from './review-roster.mjs';
const name=process.argv[2];
if(!surfaceRigs.includes(name))throw Error('Select a shared surface from the review catalog');
const w=800,h=444,width=1640,height=640;
const rigs=await decode(name);
const study=process.argv.includes('--size');
const stress=process.argv.includes('--stress');
const shots={
  ochre:[0,50,.38,'First transition'],
  flint:[50,100,.48,'Forefeet and back'],
  minnow:[100,maxPercent,.06,'Beyond adulthood'],
  vellum:[75,maxPercent,Math.PI/2,'Front alignment'],
};
if(stress&&(study||!shots[name]))throw Error('Use --stress alone with '+Object.keys(shots).join(', '));
const [start,end,yaw,focus]=shots[name]??[];
const render=renderCheck(rigs,w,h,true,stress?'detail':true);
const fixed=study?renderCheck(rigs,w,h,true,'fixed'):null;
const {frame,label,draw,mint,gold,ivory,digits}=filmType(width,height);
const background=Buffer.alloc(w*h*3);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const r=((x-w*.5)/420)**2+((y-h*.62)/260)**2;
  const shade=Math.exp(-r)*.72+.15-.55*Math.exp(-((y-307)**2)/370-((x-415)**2)/60000);
  background.set([14+shade*27,27+shade*48,26+shade*40],(y*w+x)*3);
}
const panel=(pixels,x)=>{
  for(let y=0;y<h;y++)for(let j=0;j<w;j++){
    const src=y*w+j,dst=((y+120)*width+x+j)*3;
    const alpha=pixels[4*src+3]/255;
    for(let c=0;c<3;c++)frame[dst+c]=background[3*src+c]*(1-alpha)+pixels[4*src+c]*alpha;
  }
};
const count=study?336:240;
for(let i=0;i<count;i++){
  const t=i/(count-1);
  const percent=stress?start+(end-start)*Math.min(1,Math.max(0,(i-12)/168))
    :study?Math.min(maxPercent,Math.max(0,(i-12)/300*maxPercent))
    :Math.min(100,Math.max(0,(i-12)/215*100));
  const angle=stress?yaw:study ? .10 : .12+.56*(Math.sin(t*Math.PI*2)**2);
  frame.fill(Buffer.from([11,25,23]));
  draw(label('K O M O D O    /    L E A G U E',19),28,15,gold);
  draw(label(name[0].toUpperCase()+name.slice(1),39,'Georgia Bold'),26,39,ivory);
  if(stress)draw(label(focus+'  /  Equal scale',19),217,58,ivory);
  draw(label(study?'FIXED CAMERA':'ORIGINAL',21),study?570:660,56,ivory);
  draw(label(study?'FOLLOW CAMERA':'SHARED SKIN',21),study?1390:1430,56,mint);
  panel(study?fixed(percent,false,angle,'Walk',i/24,false,.16)
    :render(percent,true,angle,'Walk',i/24,false,.16),14);
  panel(render(percent,false,angle,'Walk',i/24,false,.16),826);
  if(study){
    const {meters,pullback}=growthAt(percent);
    const length=meters.toFixed(2);
    digits(length,756,48,mint);
    draw(label('m',21),817,48,mint);
    digits((+percent.toFixed(1))+'%',760,79,ivory);
    for(const [x,d] of [[38,growthAt(maxPercent).pullback],[850,pullback]]){
      const span=Math.round(.4*h/(1.6*d));
      draw(label('40 cm',15),x,510,ivory);
      for(let j=0;j<=span;j++)for(let y=j===0||j===span?536:542;y<=543;y++)
        frame.set(ivory,3*(y*width+x+j));
    }
  }
  if(study||stress){
    if(stress)digits((+percent.toFixed(1))+'%',784,53,mint);
    for(const [s,x] of [['Hatchling',26],['Juvenile',584],['Adult',1195],['Limit',1558]])
      draw(label(s,18),x,584,ivory);
  }else{
    draw(label('Hatchling',18),26,584,ivory);
    draw(label('Juvenile',18),782,584,ivory);
    draw(label('Adult',18),1550,584,ivory);
    digits(Math.round(percent)+'%',776,53,mint);
  }
  const progress=Math.round(1580*percent/(study||stress?maxPercent:100));
  for(let y=576;y<580;y++)for(let x=0;x<1580;x++)frame.set(x<progress?mint:[58,80,72],(y*width+30+x)*3);
  if(!process.stdout.write(Buffer.from(frame)))await once(process.stdout,'drain');
}
