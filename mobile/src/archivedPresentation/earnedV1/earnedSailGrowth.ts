import type {ShapeHistorySample} from '../../RecordedShapeHistory';
import {recordedEquityBps} from './recordedEquityBps.ts';
export type EarnedSail={unlockedHour:number|null;strength:number};

export function earnedSailHistory(history:readonly ShapeHistorySample[],startMs:number,slotMs:number):EarnedSail[]{
 let previousSlot=-1,run=0,previousEquity=NaN,unlockedHour:number|null=null,strength=0;
 return history.map(sample=>{
  const slot=Math.floor((sample.sampledAtMs-startMs)/slotMs);
  const equity=recordedEquityBps(sample);
  const adjacent=slot===previousSlot+1;
  run=equity>=20000?(adjacent?run+1:1):0;
  if(unlockedHour===null&&run>=49)unlockedHour=slot;
  if(unlockedHour!==null&&equity>=0){
   const age=sample.profile.weights.maturity/10000;
   const performance=equity>=0?Math.tanh(Math.log(equity/18000)/.4):0;
   const momentum=adjacent&&previousEquity>0&&equity>=0?Math.tanh(Math.log(equity/previousEquity)/.04):0;
   const target=.52+.15*age+.22*performance+.11*momentum;
   strength+=(target-strength)*.18;
  }
  previousSlot=slot;
  previousEquity=equity;
  return {unlockedHour,strength};
 });
}
