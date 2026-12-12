import {bodyBuildFromScale} from './portfolioBodyBuild.ts';
import {framedPortfolioScale} from './portfolioCamera.ts';
import type {ShapeHistorySample} from '../../RecordedShapeHistory';
import {recordedEquityBps} from './recordedEquityBps.ts';

// Reconstruct from the selected portfolio's saved observations so scrubbing,
// reconnecting and accelerated paper play all use the same growth path.
export function portfolioStature(history:readonly ShapeHistorySample[],startMs:number,slotMs:number){
 let sustained=0,exceptional=0,response=0,previousEquity:number|undefined,previousSlot=-1;
 return history.map(sample=>{
  const slot=Math.floor((sample.sampledAtMs-startMs)/slotMs);
  const equityBps=recordedEquityBps(sample);
  const equity=equityBps>=0?1+(equityBps-10000)/10000:undefined;
  const adjacent=slot===previousSlot+1 && previousEquity!==undefined && previousEquity>0;
  const interval=adjacent && equity!==undefined?Math.tanh(Math.log(equity/previousEquity!)/.08):0;
  if(equity!==undefined){
   // Each actual observation contributes once. A gap supplies no hourly impulse.
   sustained+=(Math.tanh(Math.log(equity)/.45)-sustained)/24;
   // The normal response approaches its ceiling around a tripling. Retain a
   // separate slowly accumulated signal above that level so extraordinary
   // sustained rallies can keep growing instead of all looking equally large.
   const exceptionalTarget=equity>3?Math.tanh(Math.log(equity/3)):0;
   exceptional+=(exceptionalTarget-exceptional)/24;
   response=Math.max(-1,Math.min(1,sustained+.16*interval));
  }
  previousSlot=slot;
  previousEquity=equity;
  const age=sample.profile.weights.maturity/10000;
  const scale=Math.exp(Math.sqrt(age)*(response*(response<0?.85:Math.log(4))+Math.log(3)*exceptional));
  const form=age*(.60+.40*response);
  // The inherited frame is already age-gated. It modulates build rather
  // than tournament size, and never overrides an extreme performance build.
  const frame=sample.studyFrame;
  const inheritedBuild=Number.isSafeInteger(frame)&&Math.abs(frame!)<=sample.profile.weights.maturity?frame!/10000*.5:undefined;
  return {scale,form,response,...(inheritedBuild===undefined?{}:{inheritedBuild})};
 });
}

export function portfolioRenderForm(target:ReturnType<typeof portfolioStature>[number]|undefined,fraction:number,crestStrength:number,organicStrength:number){
 if(!target)return {fraction,crestStrength,organicStrength,statureScale:1,bodyBuild:0,worldScale:undefined};
 const shift=target.form*target.response*.65;
 const baseBuild=bodyBuildFromScale(target.scale),bodyBuild=Math.max(-1,Math.min(1,baseBuild+(target.inheritedBuild??0)*(1-Math.abs(baseBuild))));
 return {fraction:target.form,statureScale:framedPortfolioScale(target.scale),worldScale:target.scale,bodyBuild,crestStrength:Math.max(0,Math.min(1,crestStrength+shift)),organicStrength:Math.max(0,Math.min(1,organicStrength+shift))};
}
