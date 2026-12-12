import type {ShapeHistorySample} from './RecordedShapeHistory';
import {expandedStudyTokenColor} from './shapeStudyTokenColor.ts';
import {studyHueTarget} from './shapeStudyHue.ts';
import {studyInheritedAnatomy} from './shapeStudyAnatomy.ts';
import {studySheenTarget} from './shapeStudySheen.ts';
import {matureFormTarget} from './matureFormTarget.ts';
import {studyOrganicAccent,studyOrganicProportion,studyOrganicMark,studyOrganicFrame} from './studyOrganicAccent.ts';
export type RationalDemoGrowth={observations:number;missing:number;start:number;end?:number;maturity:number;body:number;head:number|null;tail:number|null;limbs:number|null;returnBps:string;volatilityBps?:string;maxDrawdownBps?:number;time:number;breadth?:number;dispersion?:number;samplePercentile?:number;history?:ShapeHistorySample[];slotMs?:number;contextScope?:'selected-tokens'|'fixed-market-sample';comparisonScope?:'unavailable'|'synthetic-fixtures'|'actual-bracket'};
export function parseRationalDemoGrowth(data:any,entryId="sample-100"):RationalDemoGrowth|null{
 const result=data?.growth?.result,times=data?.observations,start=result?.signals?.startMs;
 if(data?.visualIdentity!==undefined&&(typeof data.visualIdentity!=='string'||!/^[a-f0-9]{64}$/.test(data.visualIdentity)))return null;
 if(data?.contextScope!==undefined&&!['selected-tokens','fixed-market-sample'].includes(data.contextScope))return null;
 if(data?.comparisonScope!==undefined&&!['unavailable','synthetic-fixtures','actual-bracket'].includes(data.comparisonScope))return null;
 const validOptionalWeight=(value:any)=>value===null||(Number.isSafeInteger(value)&&value>=0&&value<=10000);
 const maxSlots=data?.accounting==='fractional-v3'?744:720;
 if(data?.mode!=='paper'||!['fractional-research','fractional-v3'].includes(data.accounting)||(data.accounting==='fractional-v3'&&data.slotDurationMs!==3600000)||data.entryId!==entryId||![5000,60000,3600000].includes(data.slotDurationMs)||data.simulatedHoursPerSlot!==1||!Array.isArray(times)||times.length<1||times.length>maxSlots||!Number.isSafeInteger(start)||times.some((time:any,index:number)=>!Number.isSafeInteger(time)||time<start||(index>0&&time<=times[index-1]))||result?.status!=='available'||!Number.isSafeInteger(result.profile?.weights?.maturity)||result.profile.weights.maturity<0||result.profile.weights.maturity>10000||!Number.isSafeInteger(result.profile?.weights?.bodyDepth)||result.profile.weights.bodyDepth<0||result.profile.weights.bodyDepth>10000||typeof result.metrics?.returnBps!=='string'||!/^[-]?[0-9]{1,12}$/.test(result.metrics.returnBps))return null;
 const candidateEnd=result.signals?.endMs,end=Number.isSafeInteger(candidateEnd)&&candidateEnd>start&&(candidateEnd-start)%data.slotDurationMs===0&&(candidateEnd-start)/data.slotDurationMs<=maxSlots&&times.every((time:number)=>time<candidateEnd)?candidateEnd:undefined;
 const head=result.profile.weights.headShape,tail=result.studyShapes?.tailLength,limbs=result.studyShapes?.limbMass;
 if(!validOptionalWeight(head)||!validOptionalWeight(tail)||!validOptionalWeight(limbs))return null;
 const volatility=result.metrics.volatilityBps,drawdown=result.metrics.maxDrawdownBps;
 if(volatility!==undefined&&(typeof volatility!=='string'||!/^(0|[1-9][0-9]{0,11})$/.test(volatility)))return null;
 if(drawdown!==undefined&&(!Number.isSafeInteger(drawdown)||drawdown<0||drawdown>10000))return null;
 const samplePercentile=result.signals?.portfolio?.relativePercentileBps;
 if(data.comparisonScope==='unavailable'&&samplePercentile!==null)return null;
 if(samplePercentile!==undefined&&samplePercentile!==null&&(!Number.isSafeInteger(samplePercentile)||samplePercentile<0||samplePercentile>10000))return null;
 const context=result.signals.ecosystem;
 if(context!==undefined&&context!==null&&(!Number.isSafeInteger(context.observedAtMs)||context.observedAtMs<start||context.observedAtMs>times.at(-1)||Math.floor((context.observedAtMs-start)/data.slotDurationMs)!==Math.floor((times.at(-1)-start)/data.slotDurationMs)||!Number.isSafeInteger(context.breadthBps)||context.breadthBps<0||context.breadthBps>10000||!Number.isSafeInteger(context.dispersionBps)||context.dispersionBps<0||context.dispersionBps>10000000))return null;
 const slots=new Set(times.map((time:number)=>Math.floor((time-start)/data.slotDurationMs)));if(slots.size!==times.length)return null;
 let history:ShapeHistorySample[]|undefined;
 if(data.shapeHistory!==undefined){
  if(!Array.isArray(data.shapeHistory)||data.shapeHistory.length!==times.length||data.shapeHistory.some((item:any,index:number)=>!item||item.time!==times[index]||!validOptionalWeight(item.head)||!validOptionalWeight(item.tail)||!validOptionalWeight(item.limbs)||![item.maturity,item.body].every((value:any)=>Number.isSafeInteger(value)&&value>=0&&value<=10000)))return null;
  const validDrivers=(d:any)=>d&&typeof d.returnBps==='string'&&/^[-]?[0-9]{1,12}$/.test(d.returnBps)&&typeof d.volatilityBps==='string'&&/^(0|[1-9][0-9]{0,11})$/.test(d.volatilityBps)&&Number.isSafeInteger(d.maxDrawdownBps)&&d.maxDrawdownBps>=0&&d.maxDrawdownBps<=10000&&validOptionalWeight(d.relativePercentileBps)&&validOptionalWeight(d.breadthBps)&&(d.dispersionBps===null||(Number.isSafeInteger(d.dispersionBps)&&d.dispersionBps>=0&&d.dispersionBps<=10000000))&&((d.breadthBps===null)===(d.dispersionBps===null));
  const hasDrivers=data.shapeHistory[0].drivers!==undefined;
  if(data.shapeHistory.some((item:any)=>hasDrivers?!validDrivers(item.drivers):item.drivers!==undefined))return null;
  const hasSurface=data.shapeHistory[0].surface!==undefined;
  if(data.shapeHistory.some((item:any)=>hasSurface?(!validOptionalWeight(item.surface)||(item.surface!==null&&item.surface>item.maturity)):item.surface!==undefined))return null;
  let reconstructedSurface:number[]|undefined;
  if(!hasSurface&&data.growth?.signatureBasis==='current-holdings-rounded-bps'){
   const signatures=data.growth.signatureSamples,latest=result.signals?.portfolio?.tokenSignature;
   if(!Array.isArray(signatures)||signatures.length!==times.length||signatures.some((item:any,index:number)=>!item||item.time!==times[index]||item.tokenSignature?.version!==1||!Number.isSafeInteger(item.tokenSignature.hideBps)||item.tokenSignature.hideBps<0||item.tokenSignature.hideBps>10000)||latest?.version!==1||latest.hideBps!==signatures.at(-1).tokenSignature.hideBps)return null;
   reconstructedSurface=data.shapeHistory.map((item:any,index:number)=>Math.floor(item.maturity*signatures[index].tokenSignature.hideBps/10000));
  }
  if(hasSurface&&data.growth?.signatureBasis==='current-holdings-rounded-bps'){
   const signatures=data.growth.signatureSamples;
   if(!Array.isArray(signatures)||signatures.length!==times.length||signatures.some((item:any,index:number)=>!item||item.time!==times[index]||item.tokenSignature?.version!==1||!Number.isSafeInteger(item.tokenSignature.hideBps)||item.tokenSignature.hideBps<0||item.tokenSignature.hideBps>10000||data.shapeHistory[index].surface!==Math.floor(data.shapeHistory[index].maturity*item.tokenSignature.hideBps/10000)))return null;
  }
  const last=data.shapeHistory.at(-1);
  if(last.maturity!==result.profile.weights.maturity||last.body!==result.profile.weights.bodyDepth||last.head!==head||last.tail!==tail||last.limbs!==limbs)return null;
  const signature=result.signals?.portfolio?.tokenSignature;
  if(hasSurface&&(signature==null?last.surface!==null:signature.version!==1||!Number.isSafeInteger(signature.hideBps)||signature.hideBps<0||signature.hideBps>10000||last.surface!==Math.floor(last.maturity*signature.hideBps/10000)))return null;
  let indigo:number[]|undefined;
  if(data.growth?.signatureBasis==='current-holdings-rounded-bps'&&Array.isArray(data.growth.signatureSamples)){
   const signatures=data.growth.signatureSamples;
   const hasBody=signatures.some((item:any)=>item?.tokenSignature?.bodyBps!==undefined);
   if(hasBody){
    if(signatures.length!==times.length||signatures.some((item:any,index:number)=>item?.time!==times[index]||item.tokenSignature?.version!==1||!Number.isSafeInteger(item.tokenSignature.bodyBps)||item.tokenSignature.bodyBps<0||item.tokenSignature.bodyBps>10000)||signature?.version!==1||signature.bodyBps!==signatures.at(-1).tokenSignature.bodyBps)return null;
    indigo=data.shapeHistory.map((item:any,index:number)=>Math.floor(item.maturity*signatures[index].tokenSignature.bodyBps/10000));
   }
  }
  if(hasDrivers&&(last.drivers.returnBps!==result.metrics.returnBps||(volatility!==undefined&&last.drivers.volatilityBps!==volatility)||(drawdown!==undefined&&last.drivers.maxDrawdownBps!==drawdown)||(samplePercentile!==undefined&&last.drivers.relativePercentileBps!==samplePercentile)||(context!==undefined&&(last.drivers.breadthBps!==(context?.breadthBps??null)||last.drivers.dispersionBps!==(context?.dispersionBps??null)))))return null;
  const contextShape=(item:any)=>{const d=item.drivers;if(!d||d.breadthBps===null)return null;const vol=Math.min(10000,Number(d.volatilityBps)*2),dispersion=Math.min(10000,d.dispersionBps*2),dorsal=Math.floor(item.maturity*Math.floor((vol+dispersion)/2)/10000),throat=Math.floor(item.maturity*d.breadthBps/10000);return {dorsal,throat}};
  if(hasDrivers){const latest=contextShape(last),profile=result.profile.weights;if(profile.dorsalGrowth!==undefined&&profile.dorsalGrowth!==(latest?.dorsal??null))return null;if(profile.throatGrowth!==undefined&&profile.throatGrowth!==(latest?.throat??null))return null}
  history=data.shapeHistory.map((item:any,index:number)=>{const context=hasDrivers?contextShape(item):null,baseSurface=hasSurface?item.surface:reconstructedSurface?.[index],baseIndigo=indigo?.[index],identity=data.visualIdentity;const inherited=(offset:number)=>Math.floor(parseInt(identity.slice(offset,offset+4),16)*item.maturity/65535),mixed=(value:number,offset:number)=>identity?Math.floor((value+inherited(offset))/2):value;const anatomy=identity?studyInheritedAnatomy(identity,item.maturity):undefined;const observedHide=data.growth?.signatureBasis==='current-holdings-rounded-bps'?data.growth.signatureSamples[index].tokenSignature.hideBps:undefined,hue=identity?studyHueTarget(item.maturity,identity,observedHide,context?item.drivers.breadthBps:null,hasDrivers?item.drivers.relativePercentileBps:null):undefined;const sheen=hasDrivers?studySheenTarget(item.maturity,item.drivers.relativePercentileBps,item.drivers.breadthBps):undefined;const form=identity?matureFormTarget(identity,data.growth?.signatureBasis==='current-holdings-rounded-bps'?data.growth.signatureSamples[index].tokenSignature.bodyBps:undefined,hasDrivers?item.drivers.returnBps:undefined,context?item.drivers.breadthBps:undefined):undefined;const pattern=identity&&hasDrivers?Math.floor((3*inherited(8)+Math.floor(item.maturity*item.drivers.maxDrawdownBps/10000))/4):undefined;const bands=identity&&context?Math.floor((3*inherited(12)+Math.floor(item.maturity*Math.min(10000,item.drivers.dispersionBps*2)/10000))/4):undefined;return {sampledAtMs:item.time,...(data.growth?.signatureBasis==='current-holdings-rounded-bps'?{studySignatureBasis:'observed-holdings' as const}:{}),...(form!==undefined?{studyForm:form}:{}),profile:{weights:{maturity:item.maturity,bodyDepth:item.body,headShape:item.head}},studyShapes:{tailLength:item.tail,limbMass:item.limbs},...(identity?{studyAccent:studyOrganicAccent(identity,item.maturity),studyProportion:studyOrganicProportion(identity,item.maturity),studyMark:studyOrganicMark(identity,item.maturity),studyFrame:studyOrganicFrame(identity,item.maturity)}:{}),...(anatomy?{studyAnatomy:anatomy,studyPatternCenter:2000+Math.floor(parseInt(identity.slice(32,36),16)*6000/65535),studyBandsCenter:2000+Math.floor(parseInt(identity.slice(36,40),16)*6000/65535)}:{}),...(baseSurface!==undefined?{studySurface:baseSurface===null?null:mixed(expandedStudyTokenColor(baseSurface,item.maturity),0)}:{}),...(baseIndigo!==undefined?{studyIndigo:mixed(expandedStudyTokenColor(baseIndigo,item.maturity),4)}:{}),...(pattern!==undefined?{studyPattern:pattern}:{}),...(bands!==undefined?{studyBands:bands}:{}),...(hue!==undefined?{studyHue:hue}:{}),...(sheen!==undefined?{studySheen:sheen}:{}),...(hasDrivers?{studyRelief:Math.floor(item.maturity*Math.min(10000,Number(item.drivers.volatilityBps)*2)/10000)}:{}),...(context?{studyDorsal:context.dorsal,studyThroat:context.throat}:{}),...(hasDrivers?{drivers:item.drivers}:{})}});
 }
 return {start,...(end!==undefined?{end}:{}),...(data.slotDurationMs!==5000?{slotMs:data.slotDurationMs}:{}),...(data.contextScope?{contextScope:data.contextScope}:{}),...(data.comparisonScope?{comparisonScope:data.comparisonScope}:{}),observations:times.length,missing:Math.max(0,Math.floor((times.at(-1)-start)/data.slotDurationMs)+1-slots.size),maturity:result.profile.weights.maturity,body:result.profile.weights.bodyDepth,head,tail,limbs,returnBps:result.metrics.returnBps,...(volatility!==undefined?{volatilityBps:volatility}:{}),...(drawdown!==undefined?{maxDrawdownBps:drawdown}:{}),time:times.at(-1),...(context?{breadth:context.breadthBps,dispersion:context.dispersionBps}:{}),...(samplePercentile!==undefined&&samplePercentile!==null?{samplePercentile}:{}),...(history?{history}:{})};
}
