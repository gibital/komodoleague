// Render the packed review data directly, without a browser or graphics driver.
import {once} from 'node:events';
import {decode,renderCheck} from './surface-check.mjs';
import {filmType} from './film-type.mjs';
import {surfaceRigs} from './review-roster.mjs';
const name=process.argv[2];
if(!surfaceRigs.includes(name))throw Error('Select a shared surface from the review catalog');
const w=800,h=444,width=1640,height=640;
const render=renderCheck(await decode(name),w,h,true);
const {frame,label,draw,mint,gold,ivory,digits}=filmType(width,height);
const background=Buffer.alloc(w*h*3);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const r=((x-w*.5)/420)**2+((y-h*.62)/260)**2;
  const shade=Math.exp(-r)*.72+.15-.55*Math.exp(-((y-331)**2)/370-((x-415)**2)/60000);
  background.set([14+shade*27,27+shade*48,26+shade*40],(y*w+x)*3);
}
const panel=(pixels,x)=>{
  for(let y=0;y<h;y++)for(let j=0;j<w;j++){
    const src=y*w+j,dst=((y+120)*width+x+j)*3;
    const alpha=pixels[4*src+3]/255;
    for(let c=0;c<3;c++)frame[dst+c]=background[3*src+c]*(1-alpha)+pixels[4*src+c]*alpha;
  }
};
const count=240;
for(let i=0;i<count;i++){
  const t=i/(count-1),percent=Math.min(100,Math.max(0,(i-12)/215*100));
  const angle=.12+.56*(Math.sin(t*Math.PI*2)**2);
  frame.fill(Buffer.from([11,25,23]));
  draw(label('K O M O D O    /    L E A G U E',19),28,15,gold);
  draw(label(name[0].toUpperCase()+name.slice(1),39,'Georgia Bold'),26,39,ivory);
  draw(label('ORIGINAL',21),660,56,ivory);
  draw(label('SHARED SKIN',21),1430,56,mint);
  panel(render(percent,true,angle,'Walk',i/24,false,.16),14);
  panel(render(percent,false,angle,'Walk',i/24,false,.16),826);
  draw(label('Hatchling',18),26,584,ivory);
  draw(label('Juvenile',18),782,584,ivory);
  draw(label('Adult',18),1550,584,ivory);
  digits(Math.round(percent)+'%',776,53,mint);
  const progress=Math.round(1580*percent/100);
  for(let y=576;y<580;y++)for(let x=0;x<1580;x++)frame.set(x<progress?mint:[58,80,72],(y*width+30+x)*3);
  if(!process.stdout.write(Buffer.from(frame)))await once(process.stdout,'drain');
}
