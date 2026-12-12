import type { ShapeStudyControls } from './shapeStudyGeometry';
import {STUDY_ANATOMY_RANGE_BPS} from './shapeStudyAnatomy.ts';
export type StudyAnatomy = {body:number;head:number;tail:number;limbs:number};
export type StudySurface = {studySurface?:number|null;studyIndigo?:number;studyPattern?:number;studyBands?:number;studyRelief?:number;studySheen?:number;studyHue?:number;studyPatternCenter?:number;studyBandsCenter?:number;studyDorsal?:number;studyThroat?:number};

// Presentation mapping only; it does not alter the recorded growth history.
export function recordedShapeStudy(maturity: number, body: number, head: number | null, tail: number | null, limbs: number | null, inherited?:StudyAnatomy): { controls: ShapeStudyControls; missing: boolean } | null {
 const valid = (value: number) => Number.isFinite(value) && value >= 0 && value <= 10000;
 if (!valid(maturity) || !valid(body) || (head !== null && !valid(head)) || (tail !== null && !valid(tail)) || (limbs !== null && !valid(limbs))) return null;
 if(inherited&&(['body','head','tail','limbs'] as const).some(key=>!Number.isSafeInteger(inherited[key])||Math.abs(inherited[key])>Math.ceil(maturity*STUDY_ANATOMY_RANGE_BPS/10000)))return null;
 const missing = head === null || tail === null || limbs === null;
 if (maturity === 0) return { controls: { body: 0, head: 0, tail: 0, limbs: 0 }, missing };
 const adjusted=(value:number|null,key:keyof StudyAnatomy)=>value===null?0:Math.max(0,Math.min(10000,value+(inherited?.[key]??0)))/10000;
 return { controls: { body: adjusted(body,'body'), head: adjusted(head,'head'), tail: adjusted(tail,'tail'), limbs: adjusted(limbs,'limbs') }, missing };
}

// One mapping for both the visible study and its reproducibility record.
export function shapeStudyView(maturity:number,body:number,head:number|null,tail:number|null,limbs:number|null,inherited?:StudyAnatomy,surface?:StudySurface):{controls:ShapeStudyControls;missing:boolean}|null {
 const result=recordedShapeStudy(maturity,body,head,tail,limbs,inherited);
 if(!result)return null;
 result.controls.age=maturity/10000;
 const fields=[['studySurface','surface'],['studyIndigo','indigo'],['studyPattern','pattern'],['studyBands','bands'],['studyRelief','relief'],['studySheen','sheen'],['studyPatternCenter','patternCenter'],['studyBandsCenter','bandsCenter'],['studyDorsal','dorsal'],['studyThroat','throat']] as const;
 for(const [source,target] of fields){const value=surface?.[source];if(value===undefined||value===null)continue;if(!Number.isFinite(value)||value<0||value>10000)return null;result.controls[target]=value/10000}
 if(surface?.studyHue!==undefined){if(!Number.isFinite(surface.studyHue)||Math.abs(surface.studyHue)>10000)return null;result.controls.hue=surface.studyHue/10000}
 return result;
}
