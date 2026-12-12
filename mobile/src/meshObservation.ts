import type {ShapeHistorySample} from './RecordedShapeHistory';
import type {leagueFormHistory} from './leagueFormHistory';
import type {MeshHour} from './meshPreviewPose';

type Form=ReturnType<typeof leagueFormHistory>[number];
type Input=Pick<Form,'scale'|'response'|'haunch'|'holdingsFlank'|'marketCrouch'|'neckPitch'|'holdingsCurl'|'bands'|'chest'|'claws'|'sail'> &
 Partial<Pick<Form,'lean'|'poise'|'phoenix'|'crown'>>;

// The renderer receives only the selected observation. The trait recorder
// owns eligibility and growth, including the first hour of a new marking.
export function meshObservation(sample:ShapeHistorySample,form:Input):MeshHour{
 const base={time:sample.sampledAtMs,maturity:sample.profile.weights.maturity,scale:form.scale};
 if(!form.sail)return base;
 return {...base,
  build:{lean:form.lean??0,response:form.response,haunch:form.haunch,holdingsFlank:form.holdingsFlank},
  posture:{poise:form.poise??0,marketCrouch:form.marketCrouch,neckPitch:form.neckPitch,holdingsCurl:form.holdingsCurl},
  sail:form.sail.strength,crown:form.crown?.strength??0,
  skin:{bands:form.bands.strength,chest:form.chest.strength,claws:form.claws.strength,
   phoenix:form.phoenix?.strength??0,mark:(sample.studyMark??0)/10000,accent:(sample.studyAccent??0)/10000}
 };
}
