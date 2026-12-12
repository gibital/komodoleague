import type {ShapeHistorySample} from '../../RecordedShapeHistory';
import {recordedEquityBps} from './recordedEquityBps.ts';
export function tongueHistory(samples:readonly ShapeHistorySample[],start:number,slotMs:number){
 const values:number[]=[];let previousSlot=-1,previous=NaN,unlockedHour:number|null=null,strength=0;
 return samples.map(sample=>{
  const slot=Math.floor((sample.sampledAtMs-start)/slotMs),equity=recordedEquityBps(sample);
  const adjacent=slot===previousSlot+1&&previous>0;
  if(!adjacent||!(equity>0))values.length=0;
  if(equity>0){values.push(equity);if(values.length>25)values.shift();}
  if(unlockedHour===null&&values.length===25&&equity*100>values[0]*102){
   let rises=0,falls=0;
   for(let i=1;i<values.length;i++){
    if(values[i]*200>=values[i-1]*201)rises++;
    if(values[i]*200<=values[i-1]*199)falls++;
   }
   if(rises>=4&&falls>=4)unlockedHour=slot;
  }
  if(unlockedHour!==null&&equity>=0){
   const move=adjacent?Math.tanh(Math.log(equity/previous)/.025):0;
   const day=values.length===25?Math.tanh(Math.log(equity/values[0])/.08):0;
   const target=.38+.16*sample.profile.weights.maturity/10000+.24*move+.16*day;
   strength+=.20*(Math.max(.05,Math.min(1,target))-strength);
  }
  previous=equity;previousSlot=slot;
  return {unlockedHour,strength};
 });
}
