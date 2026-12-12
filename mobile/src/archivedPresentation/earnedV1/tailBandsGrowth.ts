import type {ShapeHistorySample} from '../../RecordedShapeHistory';
import {recordedEquityBps} from './recordedEquityBps.ts';

export type TailBands={unlockedHour:number|null;strength:number};

// Reward holding value through a narrow market. A rolling window needs
// seven consecutive valid endpoints, including market context at each one.
export function tailBandHistory(history:readonly ShapeHistorySample[],startMs:number,slotMs:number):TailBands[]{
 const equityWindow:number[]=[];
 let previousSlot=-1,previousEquity=NaN,unlockedHour:number|null=null,strength=0;
 return history.map(sample=>{
  const slot=Math.floor((sample.sampledAtMs-startMs)/slotMs);
  const equity=recordedEquityBps(sample);
  const breadth=sample.drivers?.breadthBps??sample.signals?.ecosystem?.breadthBps;
  const validBreadth=typeof breadth==='number'&&Number.isSafeInteger(breadth)&&breadth>=0&&breadth<=10000;
  const adjacent=slot===previousSlot+1;
  if(!adjacent || !(equity>0) || !validBreadth || breadth>2500)equityWindow.length=0;
  if(equity>0&&validBreadth&&breadth<=2500){
   equityWindow.push(equity);
   if(equityWindow.length>7)equityWindow.shift();
   if(unlockedHour===null&&equityWindow.length===7&&equityWindow.every(value=>value>=equityWindow[0]))unlockedHour=slot;
  }
  if(unlockedHour!==null&&equity>=0){
   const momentum=adjacent&&previousEquity>0&&equity>=0?Math.tanh(Math.log(equity/previousEquity)/.04):0;
   const market=validBreadth?(5000-breadth)/5000:0;
   const age=sample.profile.weights.maturity/10000;
   const target=.44+.18*age+.18*market+.20*momentum;
   strength+=(target-strength)*.25;
  }
  previousSlot=slot;
  previousEquity=equity;
  return {unlockedHour,strength};
 });
}
