import type {ShapeHistorySample} from './RecordedShapeHistory';

// Signed, age-gated shoulder-to-hip proportion. Volatility is optional;
// absence does not masquerade as a market observation.
export function matureOrganicFrame(sample:ShapeHistorySample):number|null {
 const maturity=sample?.profile?.weights?.maturity,inherited=sample?.studyFrame;
 if(!Number.isSafeInteger(maturity)||maturity<0||maturity>10000||(inherited!==undefined&&(!Number.isSafeInteger(inherited)||Math.abs(inherited)>maturity)))return null;
 const volatility=sample.drivers?.volatilityBps??sample.signals?.portfolio?.volatilityBps;
 if(volatility===undefined)return (inherited??0)/10000;
 if(typeof volatility==='string'?!/^(0|[1-9][0-9]{0,11})$/.test(volatility):!Number.isSafeInteger(volatility)||volatility<0||volatility>10000000)return null;
 // Volatility is in basis points per observed interval. The smooth 200 bp
 // scale makes typical hourly changes meaningful while keeping the result bounded.
 const context=2*Math.tanh(Number(volatility)/200)-1;
 return .8*(inherited??0)/10000+.2*(maturity/10000)*context;
}
