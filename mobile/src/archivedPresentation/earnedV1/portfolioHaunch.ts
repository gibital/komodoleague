import type {ShapeHistorySample} from '../../RecordedShapeHistory';
import {recordedEquityBps} from './recordedEquityBps.ts';

// One completed six-hour block requires seven adjacent valid endpoints.
// A gap holds the preceding pose until another full window is available.
export function haunchHistory(history:readonly ShapeHistorySample[],start:number,slotMs:number){
 const window:number[]=[];
 let lastSlot=-1,strength=0;
 return history.map(sample=>{
  const slot=Math.floor((sample.sampledAtMs-start)/slotMs),equity=recordedEquityBps(sample);
  if(slot!==lastSlot+1||!(equity>=0))window.length=0;
  if(equity>=0){
   window.push(equity);
   if(window.length>7)window.shift();
   if(window.length===7&&window[0]>0){
    const move=Math.tanh(Math.log(equity/window[0])/.035);
    const age=Math.sqrt(sample.profile.weights.maturity/10000);
    strength+=.30*(move*age-strength);
   }
  }
  lastSlot=slot;
  return strength;
 });
}
function smoothRange(value:number,lo:number,hi:number){
 const t=Math.max(0,Math.min(1,(value-lo)/(hi-lo)));
 return t*t*(3-2*t);
}
export function poseHaunch(point:{x:number;y:number},strength:number,build=0){
 if(!strength)return point;
 const {x,y}=point;
 const hip=smoothRange(x,.12,.28)*(1-smoothRange(x,.37,.57));
 const grounded=1-smoothRange(y,.46,.68);
 // A fully grown winner already carries the tallest raised sail.
 const lift=Math.min(strength,1-.60*Math.max(0,build));
 return {x,y:y-.081*lift*hip*grounded};
}
