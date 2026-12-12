import type {ShapeHistorySample} from '../../RecordedShapeHistory';
import {recordedEquityBps} from './recordedEquityBps.ts';

export type GularFold={unlockedHour:number|null;strength:number};

// Track the most recent uninterrupted peak. Only recovery to that same
// peak after a 10% drawdown qualifies. A missing interval starts a new peak.
export function gularFoldHistory(history:readonly ShapeHistorySample[],startMs:number,slotMs:number):GularFold[]{
 let previousSlot=-1,previousEquity=NaN,peak=0,qualifiedDrawdown=false;
 let unlockedHour:number|null=null,strength=0;
 return history.map(sample=>{
  const slot=Math.floor((sample.sampledAtMs-startMs)/slotMs);
  const equity=recordedEquityBps(sample);
  const valid=equity>=0,adjacent=slot===previousSlot+1&&previousEquity>=0&&valid;
  if(!adjacent){
   peak=valid?equity:0;
   qualifiedDrawdown=false;
  }else if(equity>=peak){
   if(unlockedHour===null&&qualifiedDrawdown)unlockedHour=slot;
   peak=equity;
   qualifiedDrawdown=false;
  }else if(peak>0&&equity*10<=peak*9){
   qualifiedDrawdown=true;
  }
  if(unlockedHour!==null&&equity>=0){
   const move=adjacent&&previousEquity>0?Math.tanh(Math.log(equity/previousEquity)/.045):0;
   const breadth=sample.drivers?.breadthBps??sample.signals?.ecosystem?.breadthBps;
   const market=typeof breadth==='number'&&breadth>=0&&breadth<=10000?(breadth-5000)/5000:0;
   const recovery=peak>0&&valid?Math.tanh((equity/peak-.90)/.10):0;
   const target=Math.max(.08,Math.min(1,.39+.16*sample.profile.weights.maturity/10000+.22*recovery+.14*move+.09*market));
   strength=Math.max(.02,Math.min(1,strength+(target-strength)*.24));
  }
  previousSlot=slot;
  previousEquity=equity;
  return {unlockedHour,strength};
 });
}
