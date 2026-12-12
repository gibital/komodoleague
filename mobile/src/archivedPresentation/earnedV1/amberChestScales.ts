import type {ShapeHistorySample} from '../../RecordedShapeHistory';
import {recordedEquityBps} from './recordedEquityBps.ts';

export type AmberChestScales={unlockedHour:number|null;strength:number};

// 25 observed endpoints span 24 complete tournament intervals. Keep the
// comparison in integer return basis points so exactly +10% never qualifies.
export function amberChestScaleHistory(history:readonly ShapeHistorySample[],startMs:number,slotMs:number):AmberChestScales[]{
 let previousSlot=-1,validRun=0,unlockedHour:number|null=null,strength=0;
 const values:number[]=[];
 return history.map((sample,index)=>{
  const slot=Math.floor((sample.sampledAtMs-startMs)/slotMs);
  const equity=recordedEquityBps(sample);
  const valid=Number.isFinite(equity)&&equity>=0;
  const adjacent=slot===previousSlot+1;
  validRun=valid?(adjacent?validRun+1:1):0;
  values.push(equity);
  const dayStart=validRun>=25?values[index-24]:NaN;
  if(unlockedHour===null&&dayStart>0&&equity*10>dayStart*11)unlockedHour=slot;
  if(unlockedHour!==null&&equity>=0){
   const previous=values[index-1];
   const momentum=adjacent&&valid&&previous>0?Math.tanh(Math.log(equity/previous)/.05):0;
   const daily=dayStart>0?Math.tanh(Math.log(equity/dayStart)/.15):0;
   const breadth=sample.drivers?.breadthBps??sample.signals?.ecosystem?.breadthBps;
   const ecosystem=typeof breadth==='number'&&breadth>=0&&breadth<=10000?(breadth-5000)/5000:0;
   const age=sample.profile.weights.maturity/10000;
   const target=.43+.17*age+.20*daily+.13*momentum+.07*ecosystem;
   strength+=.25*(target-strength);
  }
  previousSlot=slot;
  return {unlockedHour,strength};
 });
}
