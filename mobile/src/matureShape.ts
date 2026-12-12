import {recordedShapeStudy} from './shapeStudyMapping.ts';
import {STUDY_ANATOMY_RANGE_BPS} from './shapeStudyAnatomy.ts';
import type {ShapeStudyControls} from './shapeStudyGeometry';
import type {ShapeHistorySample} from './RecordedShapeHistory';

// The image pair already supplies time-driven aging, so apply only the
// recorded anatomy/context deformation here, without the extra age warp.
export function matureShape(sample:ShapeHistorySample):{controls:ShapeStudyControls;missing:boolean}|null {
 const weights=sample?.profile?.weights;
 if(!weights)return null;
 const shape=recordedShapeStudy(weights.maturity,weights.bodyDepth,weights.headShape,sample.studyShapes?.tailLength??null,sample.studyShapes?.limbMass??null,sample.studyAnatomy);
 if(!shape)return null;
 // Adding inheritance directly can saturate at 0 or 1 and erase changes in
 // the recorded body/limb signal. Blend the bounded influences instead.
 // Both terms grow from zero, preserving the common hatchling at maturity 0.
 if(sample.studyAnatomy&&weights.maturity>0){
  const source={body:weights.bodyDepth,head:weights.headShape,tail:sample.studyShapes?.tailLength??null,limbs:sample.studyShapes?.limbMass??null};
  for(const key of ['body','head','tail','limbs'] as const){
   const value=source[key];
   const inherited=Math.max(0,Math.min(weights.maturity,(weights.maturity+sample.studyAnatomy[key]*10000/STUDY_ANATOMY_RANGE_BPS)/2));
   if(value!==null)shape.controls[key]=(value*.75+inherited*.25)/10000;
   // Head shape normally includes a rank signal. Without a comparison, keep
   // that signal unavailable but let inherited anatomy develop with age.
   else if(key==='head')shape.controls.head=inherited/10000;
  }
 }
 // The v3 replay may supply separately smoothed presentation controls. The
 // recorded weights remain unchanged and continue to drive growth metrics.
 if(sample.studyDisplayShape){
  for(const key of ['body','head','tail','limbs'] as const){const value=sample.studyDisplayShape[key];if(!Number.isSafeInteger(value)||value<0||value>10000||weights.maturity===0&&value!==0)return null;shape.controls[key]=value/10000}
 }
 const dorsal=sample.studyDorsal,throat=sample.studyThroat;
 if([dorsal,throat].some(v=>v!=null&&(!Number.isSafeInteger(v)||v<0||v>10000)))return null;
 // Keep the start identical even if a caller supplies nonzero context.
 return {missing:shape.missing,controls:{...shape.controls,age:0,...(dorsal!=null?{dorsal:weights.maturity===0?0:dorsal/10000}:{}),...(throat!=null?{throat:weights.maturity===0?0:throat/10000}:{})}};
}
