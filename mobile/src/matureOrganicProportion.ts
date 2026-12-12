import type {ShapeHistorySample} from './RecordedShapeHistory';
import {matureRecordedReturn} from './maturePerformanceTint.ts';

// Presentation-only blend of inherited anatomy and available recorded
// context. Missing signals are omitted, not interpreted as market values.
export function matureOrganicProportion(sample:ShapeHistorySample):{strength:number;contextAvailable:boolean;identityAvailable:boolean}|null {
 const maturity=sample?.profile?.weights?.maturity,inheritance=sample?.studyProportion;
 if(!Number.isSafeInteger(maturity)||maturity<0||maturity>10000||(inheritance!==undefined&&(!Number.isSafeInteger(inheritance)||Math.abs(inheritance)>maturity)))return null;
 const sources:{value:number;weight:number}[]=[];
 const ret=matureRecordedReturn(sample);
 if(ret!==undefined){if(!/^[-]?[0-9]{1,12}$/.test(ret)||!Number.isSafeInteger(Number(ret)))return null;sources.push({value:Math.tanh(Number(ret)/1200),weight:3})}
 const breadth=sample.drivers?sample.drivers.breadthBps:sample.signals?.ecosystem?.breadthBps;
 const rank=sample.drivers?sample.drivers.relativePercentileBps:sample.signals?.portfolio?.relativePercentileBps;
 for(const value of [breadth,rank]){
  if(value==null)continue;
  if(!Number.isSafeInteger(value)||value<0||value>10000)return null;
  sources.push({value:(value-5000)/5000,weight:1});
 }
 const inherited=(inheritance??0)/10000;
 if(!sources.length)return {strength:inherited,contextAvailable:false,identityAvailable:inheritance!==undefined};
 const weight=sources.reduce((sum,row)=>sum+row.weight,0),context=sources.reduce((sum,row)=>sum+row.value*row.weight,0)/weight;
 const strength=.65*inherited+.35*Math.sqrt(maturity/10000)*context;
 return {strength:Math.max(-1,Math.min(1,strength)),contextAvailable:true,identityAvailable:inheritance!==undefined};
}
