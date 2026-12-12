// Presentation target from already-recorded context. Missing inputs are not
// treated as zero, and the common starting form has no active sheen.
export function studySheenTarget(maturity:number,rank:number|null|undefined,breadth:number|null|undefined):number|undefined {
 const valid=(value:number)=>Number.isSafeInteger(value)&&value>=0&&value<=10000;
 if(!valid(maturity)||[rank,breadth].some(value=>value!=null&&!valid(value)))throw Error('Invalid study sheen input');
 const available=[rank,breadth].filter((value):value is number=>value!==null&&value!==undefined);
 return available.length?Math.floor(maturity*available.reduce((sum,value)=>sum+value,0)/(10000*available.length)):undefined;
}
