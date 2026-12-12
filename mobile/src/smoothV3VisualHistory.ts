import type {ShapeHistorySample} from './RecordedShapeHistory';
import {matureShape} from './matureShape.ts';
import {matureOrganicProportion} from './matureOrganicProportion.ts';
import {matureOrganicFrame} from './matureOrganicFrame.ts';
import {matureOrganicTail} from './matureOrganicTail.ts';

// Presentation only: recorded observations and trading metrics remain intact.
// Each displayed control moves toward its recorded target at most 1.5% of its
// full range per elapsed tournament hour. Missing samples are not invented.
const STEP_BPS=150;
const surfaceKeys=['studyForm','studySurface','studyIndigo','studyPattern','studyBands','studyRelief','studySheen','studyHue','studyDorsal','studyThroat'] as const;
type State={value:number;slot:number};

// Age-sensitive display curve for signed controls. It starts at zero and
// converges to the original target at maturity without changing saved signals.
// The hourly limiter is applied after it.
function expressiveResponse(value:number,maturity:number):number {
 if(!Number.isSafeInteger(value)||Math.abs(value)>10000)throw Error('Invalid visual target');
 if(maturity===0)return 0;
 const age=maturity/10000,response=1-(1-Math.sqrt(age))**3;
 return Math.max(-10000,Math.min(10000,Math.trunc(value*response/age)))||0;
}

export function smoothV3VisualHistory(history:readonly ShapeHistorySample[],startMs:number,slotMs=3600000):ShapeHistorySample[]{
 // A 31-day round can contain 744 hourly samples plus its closing sample.
 if(!Number.isSafeInteger(startMs)||startMs<0||!Number.isSafeInteger(slotMs)||slotMs<=0||history.length>745)throw Error('Invalid visual history');
 const previous=new Map<string,State>();let lastSlot=-1,lastTime=-1;
 const approach=(key:string,value:number|null|undefined,slot:number):number|null|undefined=>{
  if(value===null||value===undefined)return value;
  const min=key==='studyHue'||key.startsWith('organic-')?-10000:0;
  if(!Number.isSafeInteger(value)||value<min||value>10000)throw Error('Invalid visual target');
  const old=previous.get(key);if(!old){previous.set(key,{value,slot});return value}
  const maxStep=STEP_BPS*(slot-old.slot),delta=Math.max(-maxStep,Math.min(maxStep,value-old.value)),next=old.value+delta;
  previous.set(key,{value:next,slot});return next;
 };
 return history.map(sample=>{
  const time=sample?.sampledAtMs,slot=Math.floor((time-startMs)/slotMs),weights=sample?.profile?.weights;
  if(!Number.isSafeInteger(time)||time<startMs||time<=lastTime||!Number.isSafeInteger(slot)||slot<=lastSlot||!weights||!Number.isSafeInteger(weights.maturity)||weights.maturity<0||weights.maturity>10000)throw Error('Invalid visual observation');
  lastTime=time;lastSlot=slot;
  const body=approach('bodyDepth',weights.bodyDepth,slot),head=approach('headShape',weights.headShape,slot);
  if(typeof body!=='number'||head===undefined)throw Error('Invalid visual anatomy');
  const output:ShapeHistorySample={...sample,studyDisplayOrganic:undefined,profile:{...sample.profile,weights:{...weights,bodyDepth:body,headShape:head}}};
  if(sample.studyShapes){const tail=approach('tailLength',sample.studyShapes.tailLength,slot),limbs=approach('limbMass',sample.studyShapes.limbMass,slot);if(tail===undefined||limbs===undefined)throw Error('Invalid visual anatomy');output.studyShapes={tailLength:tail,limbMass:limbs}}
  // Keep accelerated display anatomy separate from the age-scaled ledger
  // targets, which the organic growth mapping still consumes unchanged.
  const shape=matureShape({...sample,studyDisplayShape:undefined});
  if(shape){const displayed={} as NonNullable<ShapeHistorySample['studyDisplayShape']>;for(const key of ['body','head','tail','limbs'] as const){const target=expressiveResponse(Math.round(shape.controls[key]*10000),weights.maturity),value=approach(`display-${key}`,target,slot);if(typeof value!=='number')throw Error('Invalid visual anatomy');displayed[key]=value}output.studyDisplayShape=displayed}
  const proportion=matureOrganicProportion(sample)?.strength,frame=matureOrganicFrame(sample),tailCurl=matureOrganicTail(sample);
  if(proportion!==undefined&&frame!==null&&tailCurl!==null){
   const displayed={} as NonNullable<ShapeHistorySample['studyDisplayOrganic']>;
   for(const [key,target] of Object.entries({proportion,frame,tailCurl}) as [keyof typeof displayed,number][]){const expressive=expressiveResponse(Math.round(target*10000),weights.maturity),value=approach(`organic-${key}`,expressive,slot);if(typeof value!=='number')throw Error('Invalid visual anatomy');displayed[key]=value/10000}
   output.studyDisplayOrganic=displayed;
  }
  for(const key of surfaceKeys)if(sample[key]!==undefined){const target=key==='studyHue'&&typeof sample.studyHue==='number'?expressiveResponse(sample.studyHue,weights.maturity):sample[key];Object.assign(output,{[key]:approach(key,target,slot)})}
  return output;
 });
}
