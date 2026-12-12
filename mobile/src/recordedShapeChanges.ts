import type {ShapeHistorySample} from './RecordedShapeHistory';

// Compare recorded targets and inputs, not a measurement of rendered pixels.
export function recordedShapeChanges(current:ShapeHistorySample,previous:ShapeHistorySample,clock?:{startMs:number;slotMs:number}):string[] {
 const delta=(value:number)=>`${value>0?'+':''}${(value/100).toFixed(2)} percentage points`;
 const lines:string[]=[];
 if(clock&&Number.isSafeInteger(clock.startMs)&&Number.isSafeInteger(clock.slotMs)&&clock.slotMs>0&&previous.sampledAtMs>=clock.startMs&&current.sampledAtMs>previous.sampledAtMs){
  const slots=Math.floor((current.sampledAtMs-clock.startMs)/clock.slotMs)-Math.floor((previous.sampledAtMs-clock.startMs)/clock.slotMs);
  if(slots>0)lines.push(`${slots} simulated hour${slots===1?'':'s'} since the prior observation${slots>1?`; ${slots-1} missing hour${slots===2?'':'s'} not reconstructed`:''}.`);
 }
 lines.push(`Since the prior observation: age target ${delta(current.profile.weights.maturity-previous.profile.weights.maturity)} · portfolio-based body target ${delta(current.profile.weights.bodyDepth-previous.profile.weights.bodyDepth)}. Inherited anatomy is applied separately.`);
 if(current.drivers&&previous.drivers){
  const a=current.drivers,b=previous.drivers;
  lines.push(`Paper return ${delta(Number(a.returnBps)-Number(b.returnBps))} · recorded drawdown ${delta(a.maxDrawdownBps-b.maxDrawdownBps)}${a.breadthBps!==null&&b.breadthBps!==null?` · sampled market breadth ${delta(a.breadthBps-b.breadthBps)}`:''}. Return is cumulative from the start; these are changes in the inputs, not an individual hourly return.`);
 }
 if(current.studyPattern!==undefined&&previous.studyPattern!==undefined)lines.push(`Pattern target ${delta(current.studyPattern-previous.studyPattern)}; this combines age, entry seed and recorded drawdown.`);
 if(current.studyBands!==undefined&&previous.studyBands!==undefined)lines.push(`Banding target ${delta(current.studyBands-previous.studyBands)}; this combines age, entry seed and sampled market dispersion.`);
 if(current.studyRelief!==undefined&&previous.studyRelief!==undefined)lines.push(`Skin relief target ${delta(current.studyRelief-previous.studyRelief)}; this combines age and recorded portfolio volatility.`);
 return lines;
}
