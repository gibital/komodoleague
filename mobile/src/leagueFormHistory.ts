import {portfolioFormHistory} from './archivedPresentation/earnedV1/portfolioFormHistory.ts';
import {traitRecorder} from './decisionTraits.ts';
import {recordedEquityBps} from './recordedEquityBps.ts';
import type {ShapeHistorySample} from './RecordedShapeHistory';

// Practice and opt-in paper preview only. Saved tournament forms remain intact.
export function leagueFormHistory(history:readonly ShapeHistorySample[],start:number,slotMs:number){
 const record=traitRecorder();
 let activity=0,stanceScale=1,portraitPose=1,previousHour=-1;
 return portfolioFormHistory(history,start,slotMs).map((form,i)=>{
  const sample=history[i],hour=Math.floor((sample.sampledAtMs-start)/slotMs);
  const traits=record(hour,recordedEquityBps(sample),sample.decision);
  const poise=Math.min(1,Math.max(0,Math.log(form.scale)/Math.log(4)));
  // Six-day memory of net reallocations. Opening positions do not count.
  // The frame still matures if the player simply holds through the month.
  const decision=sample.decision;
  activity=activity*Math.exp(-1/144)+(decision?(Math.abs(decision.cash)+decision.swap)/10000:0);
  const age=sample.profile.weights.maturity/10000;
  const lean=age*(.35+.60*Math.tanh(activity/3.2)+.05*poise);
  // Follow sustained size across eight observations. Two percent of
  // hysteresis prevents a volatile hour from repeatedly reversing the pose.
  // Start afresh after a missing hour, without filling any missing samples.
  if(previousHour+1!==hour){
   stanceScale=form.scale;
   portraitPose=1;
  }else stanceScale+=(form.scale-stanceScale)/8;
  const low=.68*(portraitPose===0?1.02:.98),high=1.7*(portraitPose===2?.98:1.02);
  portraitPose=stanceScale<low?0:stanceScale>=high?2:1;
  previousHour=hour;
  return {...form,...traits,lean,poise,portraitPose,marketCrouch:form.marketCrouch*(1-.7*poise),neckPitch:form.neckPitch-.034*poise};
 });
}
