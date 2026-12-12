import type {ShapeHistorySample} from '../../RecordedShapeHistory';
import {recordedEquityBps} from './recordedEquityBps.ts';

export type Foreclaws={unlockedHour:number|null;strength:number};

// Twelve successive increases require thirteen valid recorded endpoints.
// A drawdown after the unlock changes length, without erasing the achievement.
export function foreclawHistory(history:readonly ShapeHistorySample[],startMs:number,slotMs:number):Foreclaws[]{
 let previousSlot=-1,previousEquity=NaN,streak=0,unlockedHour:number|null=null,strength=0;
 return history.map(sample=>{
  const slot=Math.floor((sample.sampledAtMs-startMs)/slotMs);
  const equity=recordedEquityBps(sample);
  const adjacent=slot===previousSlot+1 && previousEquity>0 && equity>=0;
  streak=adjacent&&equity>previousEquity?streak+1:0;
  if(unlockedHour===null && streak>=12)unlockedHour=slot;
  if(unlockedHour!==null&&equity>=0){
   const move=adjacent?Math.tanh(Math.log(equity/previousEquity)/.025):0;
   const dispersion=sample.drivers?.dispersionBps??sample.signals?.ecosystem?.dispersionBps;
   const market=typeof dispersion==='number'&&dispersion>=0?Math.tanh(dispersion/1500):0;
   const target=.29+.15*sample.profile.weights.maturity/10000+.25*Math.min(1,streak/12)+.20*move+.11*market;
   strength+=(target-strength)*.22;
  }
  previousEquity=equity;
  previousSlot=slot;
  return {unlockedHour,strength};
 });
}
