import type {ShapeHistorySample} from './RecordedShapeHistory';
import {adaptiveSkinMix} from './adaptiveSkinMix.ts';

// Opt-in appearance only. Use actual observation times; never synthesize
// records for missing hours or modify the portfolio and tournament signals.
export function smoothExperimentalSkinHistory(history:readonly ShapeHistorySample[],signatures?:readonly {time:number;tokenSignature:{version:number;hideBps:number}}[],slotMs=3600000):ShapeHistorySample[]{
 if(history.length>745||!Number.isSafeInteger(slotMs)||slotMs<1||signatures!==undefined&&signatures.length!==history.length)throw Error('Invalid skin history');
 let previous:number|undefined,previousHue:number|undefined,lastTime=-1;
 return history.map((sample,index)=>{
  const time=sample?.sampledAtMs;
  if(!Number.isSafeInteger(time)||time<0||time<=lastTime)throw Error('Invalid skin history');
  // Ignore any display override supplied by the input; derive every value
  // deterministically from the recorded signals and this earlier history.
  const base=adaptiveSkinMix({...sample,studyDisplaySkinMix:undefined});
  if(base===null)throw Error('Invalid skin target');
  const signature=signatures?.[index],age=sample.profile.weights.maturity;
  if(signature!==undefined&&(signature.time!==time||signature.tokenSignature?.version!==1||!Number.isSafeInteger(signature.tokenSignature.hideBps)||signature.tokenSignature.hideBps<0||signature.tokenSignature.hideBps>10000))throw Error('Invalid token signature');
  // Combine a fine periodic response with a broad, non-repeating direction.
  // A wave alone made signatures 2,500 points apart share the same skin mix.
  const hide=signature?.tokenSignature?.hideBps??sample.studyTokenHideBps;
  if(hide!==undefined&&(!Number.isSafeInteger(hide)||hide<0||hide>10000))throw Error('Invalid token signature');
  const influence=hide===undefined?0:.28*Math.sin(8*Math.PI*hide/10000)+.35*Math.tanh(4*(hide/10000-.5))/Math.tanh(2);
  const target=Math.max(0,Math.min(1,base+age/10000*influence));
  const step=lastTime<0?1:Math.min(1,(time-lastTime)/slotMs*.025);
  const next=previous===undefined?target:previous+Math.max(-step,Math.min(step,target-previous));
  const rawHue=sample.studyHue;
  if(rawHue!==undefined&&(!Number.isSafeInteger(rawHue)||Math.abs(rawHue)>10000))throw Error('Invalid skin hue');
  const hueTarget=Math.max(-10000,Math.min(10000,(rawHue??0)+(hide===undefined?0:5500*age/10000*Math.tanh(4*(hide/10000-.5))/Math.tanh(2))));
  const hueStep=lastTime<0?20000:Math.min(20000,(time-lastTime)/slotMs*300);
  const nextHue=Math.round(previousHue===undefined?hueTarget:previousHue+Math.max(-hueStep,Math.min(hueStep,hueTarget-previousHue)));
  lastTime=time;previous=next;previousHue=nextHue;
  return {...sample,studyDisplaySkinMix:next,...(hide!==undefined||rawHue!==undefined?{studyDisplayHue:nextHue}:{})};
 });
}
