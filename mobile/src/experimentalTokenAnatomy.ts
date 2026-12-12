import type {ShapeHistorySample} from './RecordedShapeHistory';
import {matureOrganicProportion} from './matureOrganicProportion.ts';
import {matureOrganicFrame} from './matureOrganicFrame.ts';
import {matureOrganicTail} from './matureOrganicTail.ts';

// Research-only appearance: a continuous token-signature contribution to the
// existing integrated silhouette, with an age envelope and rate limit.
export function experimentalTokenAnatomy(history:readonly ShapeHistorySample[],slotMs=3600000):ShapeHistorySample[]{
 if(history.length>745||!Number.isSafeInteger(slotMs)||slotMs<1)throw Error('Invalid anatomy history');
 let lastTime=-1,previous:{proportion:number;frame:number;tailCurl:number}|null=null;
 const clamp=(v:number)=>Math.max(-1,Math.min(1,v));
 return history.map(sample=>{
  const time=sample?.sampledAtMs,age=sample?.profile?.weights?.maturity,body=sample.studyTokenBodyBps,hide=sample.studyTokenHideBps;
  if(!Number.isSafeInteger(time)||time<0||time<=lastTime||!Number.isSafeInteger(age)||age<0||age>10000||[body,hide].some(value=>value!==undefined&&(!Number.isSafeInteger(value)||value<0||value>10000)))throw Error('Invalid anatomy history');
  const proportion=matureOrganicProportion(sample)?.strength,frame=matureOrganicFrame(sample),tailCurl=matureOrganicTail(sample);
  if(proportion===undefined||frame===null||tailCurl===null)throw Error('Invalid anatomy inputs');
  // A repeating wave made signatures 2,500 points apart indistinguishable.
  // A bounded monotonic curve preserves their ordering and gives nearby
  // signatures around the center more room to affect the authored silhouette.
  const direction=(value:number|undefined)=>value===undefined?0:Math.tanh(4*(value/10000-.5))/Math.tanh(2),m=age/10000;
  // Identity axes already fade in with maturity. Amplify them modestly in
  // this unpinned presentation so two equal portfolios can develop more
  // distinguishable integrated proportions without altering their signals.
  const target={proportion:clamp(proportion+.25*(sample.studyProportion??0)/10000+.35*m*direction(body)),frame:clamp(frame+.25*(sample.studyFrame??0)/10000+.3*m*direction(body)),tailCurl:clamp(tailCurl+.18*(sample.studyMark??0)/10000+.2*m*direction(hide))};
  const step=lastTime<0?1:Math.min(1,.02*(time-lastTime)/slotMs),next={...target};
  if(previous)for(const key of ['proportion','frame','tailCurl'] as const)next[key]=previous[key]+Math.max(-step,Math.min(step,target[key]-previous[key]));
  lastTime=time;previous=next;
  return {...sample,studyDisplayOrganic:next};
 });
}
