// Presentation-only flank pigment. The square-root age envelope allows a
// visible response early in the month while retaining the common hatchling.
// The smooth, bounded return response avoids a binary gain/loss mutation.
// Returns null when the recorded performance input is absent or invalid.
export function maturePerformanceTint(maturity:number,returnBps?:string|null):number|null {
 if(!Number.isSafeInteger(maturity)||maturity<0||maturity>10000)return null;
 if(typeof returnBps!=='string'||!/^[-]?[0-9]{1,12}$/.test(returnBps))return null;
 const value=Number(returnBps);
 if(!Number.isSafeInteger(value))return null;
 return maturity===0||value===0?0:Math.sqrt(maturity/10000)*Math.tanh(value/1200);
}

// Tournament records carry numeric signals; the fractional study carries
// decimal strings in its drivers. Both describe the selected observation.
export function matureRecordedReturn(sample:{drivers?:{returnBps:string};signals?:{portfolio:{returnBps:number}}}):string|undefined {
 if(sample.drivers?.returnBps!==undefined)return sample.drivers.returnBps;
 const value=sample.signals?.portfolio.returnBps;
 return Number.isSafeInteger(value)?String(value):undefined;
}
