import {playOfflineStrategy} from './offlineStrategy.ts';
import {decodeOfflinePaper,encodeOfflinePaper} from './offlinePaperJournal.ts';
import type {OfflinePaperGame} from './offlinePaperGame.ts';

// Review numbers are positions in the published video, not strategy IDs.
export const featuredStrategies=[177,677,77,2071,690,6277,2872,295,4592,1799,6157,8292,1573,4858,6751,2029,9447,2479,6765,2519,6800,7979,4444,9811,7262,9239,4911,1789,1081,1077] as const;
export const randomReview=[7753,8864,9949,665,446,1041,7897,5453,3999,1940,9001,3561,1803,241,2398,3827,6511,1963,1019,4115,7014,2566,4278,2538,6657,4322,702,9589,3191,4331] as const;
export const strategyCode=(id:number)=>'S'+String(id).padStart(4,'0');
export const strategySeed=(id:number)=>'komodo-review-v1/'+id;
export function strategyNumber(text:string){
 return /^\d{1,4}$/.test(text)?Number(text):null;
}
export async function replayStrategy(id:number,hash:(value:string)=>Promise<string>,yieldDay:()=>Promise<void>){
 if(!Number.isSafeInteger(id)||id<0||id>9999)throw Error('Unknown strategy');
 return playOfflineStrategy(id,await hash(strategySeed(id)),'swing-v1',yieldDay);
}

// Observations precede that hour's orders. Rebuild balances by replaying
// earlier trades only, so a switch due exactly at takeover cannot slip in.
export async function takeOverStrategy(original:OfflinePaperGame,hour:number,yieldDay:()=>Promise<void>){
 if(!Number.isSafeInteger(hour)||hour<0||hour>=original.hour||original.hour!==719||original.market!=='swing-v1')throw Error('Choose an earlier hour');
 const raw=encodeOfflinePaper({...original,hour,tradeLog:original.tradeLog.filter(trade=>trade.hour<hour),automation:null});
 const copy=await decodeOfflinePaper(raw,yieldDay);
 if(copy.points.at(-1)?.valueUsdE24!==original.points[hour]?.valueUsdE24||copy.pending)throw Error('Replay mismatch');
 return copy;
}
