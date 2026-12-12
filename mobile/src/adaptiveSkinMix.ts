import type {ShapeHistorySample} from './RecordedShapeHistory';

// Continuous presentation target; the existing pigment opacity gates it to
// zero at hatching. It is based on recorded values, not a trading signal.
export function adaptiveSkinMix(sample:ShapeHistorySample):number|null {
 const override=sample?.studyDisplaySkinMix;if(override!==undefined)return Number.isFinite(override)&&override>=0&&override<=1?override:null;
 const age=sample?.profile?.weights?.maturity,accent=sample?.studyAccent,drivers=sample?.drivers;
 if(!Number.isSafeInteger(age)||age<0||age>10000||(accent!==undefined&&(!Number.isSafeInteger(accent)||Math.abs(accent)>age)))return null;
 const identity=age===0?0:(accent??0)/age;
 const ret=drivers?.returnBps??sample.signals?.portfolio?.returnBps;
 if(ret!==undefined&&(typeof ret==='string'?!/^[-]?[0-9]{1,12}$/.test(ret):!Number.isSafeInteger(ret)||Math.abs(ret)>100000000000))return null;
 const breadth=drivers?.breadthBps??sample.signals?.ecosystem?.breadthBps;
 if(breadth!=null&&(!Number.isSafeInteger(breadth)||breadth<0||breadth>10000))return null;
 const performance=ret===undefined?0:Math.tanh(Number(ret)/3000),market=breadth==null?0:(breadth-5000)/5000;
 return Math.max(0,Math.min(1,.5+.30*identity+.12*performance+.08*market));
}
