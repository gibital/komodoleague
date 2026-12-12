import type {RecordedGrowthSample} from './recordedGrowth';
import type {ShapeHistorySample} from './RecordedShapeHistory';
import {expandedStudyTokenColor} from './shapeStudyTokenColor.ts';
import {studyHueTarget} from './shapeStudyHue.ts';
import {studyInheritedAnatomy} from './shapeStudyAnatomy.ts';
import {studySheenTarget} from './shapeStudySheen.ts';
import {matureFormTarget} from './matureFormTarget.ts';
import {studyOrganicAccent,studyOrganicProportion,studyOrganicMark,studyOrganicFrame} from './studyOrganicAccent.ts';

// Presentation-only controls derived from an already validated record. The
// The optional observed signature is a separately recorded sidecar; the
// pinned engine's starting-selection signature remains untouched.
export function recordedStudyAppearance(sample:RecordedGrowthSample,identity:string|null):ShapeHistorySample {
 if(identity!==null&&!/^[a-f0-9]{64}$/.test(identity))throw Error('Invalid visual identity');
 const maturity=sample.profile.weights.maturity,signature=sample.observedTokenSignature??sample.signals.portfolio.tokenSignature,context=sample.signals.ecosystem;
 const inherited=(offset:number)=>Math.floor(parseInt(identity!.slice(offset,offset+4),16)*maturity/65535);
 const mixed=(value:number,offset:number)=>identity?Math.floor((value+inherited(offset))/2):value;
 const surface=signature?mixed(expandedStudyTokenColor(Math.floor(maturity*signature.hideBps/10000),maturity),0):undefined;
 const indigo=signature?mixed(expandedStudyTokenColor(Math.floor(maturity*signature.bodyBps/10000),maturity),4):undefined;
 const anatomy=identity?studyInheritedAnatomy(identity,maturity):undefined;
 const pattern=identity?Math.floor((3*inherited(8)+Math.floor(maturity*sample.signals.portfolio.maxDrawdownBps/10000))/4):undefined;
 const bands=identity&&context?Math.floor((3*inherited(12)+Math.floor(maturity*Math.min(10000,context.dispersionBps*2)/10000))/4):undefined;
 const relief=Math.floor(maturity*Math.min(10000,sample.signals.portfolio.volatilityBps*2)/10000);
 const sheen=studySheenTarget(maturity,sample.signals.portfolio.relativePercentileBps,context?.breadthBps);
 const hue=studyHueTarget(maturity,identity,signature?.hideBps,context?.breadthBps,sample.signals.portfolio.relativePercentileBps);
 const form=matureFormTarget(identity,signature?.bodyBps,sample.signals.portfolio.returnBps,context?.breadthBps);
 return {...sample,studyRelief:relief,...(identity?{studyAccent:studyOrganicAccent(identity,maturity),studyProportion:studyOrganicProportion(identity,maturity),studyMark:studyOrganicMark(identity,maturity),studyFrame:studyOrganicFrame(identity,maturity)}:{}),...(form!==undefined?{studyForm:form}:{}),...(sheen!==undefined?{studySheen:sheen}:{}),...(hue!==undefined?{studyHue:hue}:{}),...(signature?{studySignatureBasis:sample.observedTokenSignature?'observed-holdings' as const:'initial-selection' as const}:{}),...(surface!==undefined?{studySurface:surface}:{}),...(indigo!==undefined?{studyIndigo:indigo}:{}),...(anatomy?{studyAnatomy:anatomy,studyPatternCenter:2000+Math.floor(parseInt(identity!.slice(32,36),16)*6000/65535),studyBandsCenter:2000+Math.floor(parseInt(identity!.slice(36,40),16)*6000/65535)}:{}),...(pattern!==undefined?{studyPattern:pattern}:{}),...(bands!==undefined?{studyBands:bands}:{}),...(sample.profile.weights.dorsalGrowth!==null?{studyDorsal:sample.profile.weights.dorsalGrowth}:{}),...(sample.profile.weights.throatGrowth!==null?{studyThroat:sample.profile.weights.throatGrowth}:{})};
}
