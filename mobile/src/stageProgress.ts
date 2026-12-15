// One unit is one inter-rig interval. Two units reach the authored adult.
// Price history changes developmental velocity, never rewinds anatomy.
export const stageLimit=2.65;
const beyondAdult=stageLimit-2;
export function stageProgress(returnBps:readonly number[],duration=719){
 if(!Number.isInteger(duration)||duration<1)throw Error('Invalid duration');
 let progress=0,trend=0;
 return returnBps.map((bps,i)=>{
  if(!Number.isFinite(bps)||bps< -10000)throw Error('Invalid portfolio');
  const signal=Math.tanh(Math.log(Math.max(.01,1+bps/10000))/.99);
  trend+=(signal-trend)/24;
  if(i)progress+=2/duration*(1+.49*trend+.045*signal);
  // Saturate smoothly above adulthood. An ordinary flat month ends at 2.
  if(progress<=2.000000000001&&Math.abs(progress-Math.round(progress))<1e-12)return Math.round(progress);
  return progress<=2?progress:2+beyondAdult*Math.tanh((progress-2)/beyondAdult);
 });
}
