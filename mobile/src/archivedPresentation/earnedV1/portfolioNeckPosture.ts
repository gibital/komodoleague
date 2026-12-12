import type {ShapeHistorySample} from '../../RecordedShapeHistory';
import {recordedEquityBps} from './recordedEquityBps.ts';

// Pitch is a transient response to observed hourly movement, in radians.
// Missing intervals hold the posture; a real flat hour relaxes it.
export function neckPostureHistory(history:readonly ShapeHistorySample[],startMs:number,slotMs:number):number[]{
 let previousSlot=-1,previousEquity=NaN,pitch=0;
 return history.map(sample=>{
  const slot=Math.floor((sample.sampledAtMs-startMs)/slotMs),equity=recordedEquityBps(sample);
  if(slot===previousSlot+1&&previousEquity>0&&equity>=0){
   const move=Math.tanh(Math.log(equity/previousEquity)/.04);
   const maturity=sample.profile.weights.maturity/10000;
   const target=-(move<0?.23:.012)*move*(.55+.45*Math.sqrt(maturity));
   pitch+=.52*(target-pitch);
  }
  previousSlot=slot;
  previousEquity=equity;
  return pitch;
 });
}

function smoothRange(value:number,low:number,high:number){
 const t=Math.max(0,Math.min(1,(value-low)/(high-low)));
 return t*t*(3-2*t);
}

// Rotate the face as one piece in the artwork's 3:2 aspect ratio.
// The flexible collar blends the rotation into the shoulder. Feet stay fixed.
export function poseKomodoNeck(point:{x:number;y:number},pitch:number){
 if(!pitch)return point;
 const {x,y}=point;
 const weight=smoothRange(x-.70*(y-.30),.63,.85)*(1-smoothRange(y,.32,.49));
 if(weight===0)return point;
 const turn=pitch*weight,cos=Math.cos(turn),sin=Math.sin(turn);
 const dx=(x-.675)*1.5,dy=y-.25;
 return {x:.675+(cos*dx-sin*dy)/1.5,y:.25+sin*dx+cos*dy};
}

// Sustained histories change how the animal carries its head. Translate
// the face as one piece, blending the height through the muscular collar.
export function carryKomodoHead(point:{x:number;y:number},build:number){
 const {x,y}=point;
 const collar=smoothRange(x,.62,.84)*(1-smoothRange(y,.22,.63));
 const height=build*(build>0?.032:.185);
 return {x,y:y-height*collar};
}
