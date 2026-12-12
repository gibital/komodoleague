// Experimental presentation target, not part of the pinned growth engine or
// an NFT recipe. Missing optional signals are omitted and weights renormalized.
export function matureFormTarget(identity:string|null,tokenBody?:number|null,returnBps?:string|number|null,breadth?:number|null):number|undefined {
 if(identity===null)return undefined;
 if(!/^[a-f0-9]{64}$/.test(identity))throw Error('Invalid form identity');
 const weight=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>=0&&Number(value)<=10000;
 if(tokenBody!=null&&!weight(tokenBody)||breadth!=null&&!weight(breadth))throw Error('Invalid form context');
 let performance:number|undefined;
 if(returnBps!=null){
  if(typeof returnBps==='string'&&!/^[-]?[0-9]{1,12}$/.test(returnBps))throw Error('Invalid form return');
  const value=Number(returnBps);if(!Number.isSafeInteger(value))throw Error('Invalid form return');
  performance=5000+5000*Math.tanh(value/2500);
 }
 let total=parseInt(identity.slice(44,48),16)*10000/65535*6,weightSum=6;
 if(tokenBody!=null){total+=tokenBody*2;weightSum+=2}
 if(breadth!=null){total+=breadth;weightSum++}
 if(performance!==undefined){total+=performance;weightSum++}
 return Math.max(0,Math.min(10000,Math.round(total/weightSum)));
}
