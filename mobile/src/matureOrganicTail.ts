import type {ShapeHistorySample} from './RecordedShapeHistory';

// A signed bend in the existing tail, neutral at hatching. Missing market or
// comparison observations do not invent a value; the inherited axis remains.
export function matureOrganicTail(sample:ShapeHistorySample):number|null {
 const maturity=sample?.profile?.weights?.maturity,mark=sample?.studyMark;
 if(!Number.isSafeInteger(maturity)||maturity<0||maturity>10000||(mark!==undefined&&(!Number.isSafeInteger(mark)||Math.abs(mark)>maturity)))return null;
 const breadth=sample.drivers?sample.drivers.breadthBps:sample.signals?.ecosystem?.breadthBps;
 const rank=sample.drivers?sample.drivers.relativePercentileBps:sample.signals?.portfolio?.relativePercentileBps;
 if([breadth,rank].some(value=>value!=null&&(!Number.isSafeInteger(value)||value<0||value>10000)))return null;
 const context=[breadth,rank].filter((value):value is number=>value!=null);
 const average=context.length?context.reduce((sum,value)=>sum+(value-5000)/5000,0)/context.length:0;
 return .7*(mark??0)/10000+.3*(maturity/10000)*average;
}
