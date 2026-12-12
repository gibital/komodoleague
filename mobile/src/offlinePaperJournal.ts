import {advanceOfflinePaper,createOfflinePaperGame,tradeOfflinePaper,type OfflinePaperGame,type OfflinePaperTrade,type OfflineMarket} from './offlinePaperGame.ts';

// Save inputs rather than rendered observations: restoring replays the same
// deterministic market and keeps the recorded history internally consistent.
export function encodeOfflinePaper(game:OfflinePaperGame):string {
 return JSON.stringify({version:5,identity:game.identity,market:game.market,hour:game.hour,trades:game.tradeLog,automation:game.automation});
}
export async function decodeOfflinePaper(raw:string,yieldControl:()=>Promise<void>=()=>Promise.resolve()):Promise<OfflinePaperGame> {
 if(raw.length>5_000_000)throw Error('Saved paper session is too large');
 const data:unknown=JSON.parse(raw);
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid saved paper session');
 const saved=data as Record<string,unknown>;
 if((saved.version!==1&&saved.version!==2&&saved.version!==3&&saved.version!==4&&saved.version!==5)||typeof saved.identity!=='string'||!Number.isSafeInteger(saved.hour)||(saved.hour as number)<0||(saved.hour as number)>719||!Array.isArray(saved.trades)||saved.trades.length>100_000)throw Error('Invalid saved paper session');
 if((saved.version===3||saved.version===4||saved.version===5)&&!((saved.version===4||saved.version===5)?['legacy-v1','swing-v1','extremes-v1']:['legacy-v1','swing-v1']).includes(saved.market as string))throw Error('Invalid saved market');
 if((saved.version===1||saved.version===2)&&saved.market!==undefined)throw Error('Invalid saved market');
 const hour=saved.hour as number, trades:OfflinePaperTrade[]=[];
 for(const item of saved.trades){
  if(!item||typeof item!=='object'||Array.isArray(item))throw Error('Invalid saved trade');
  const trade=item as Record<string,unknown>;
  if(!Number.isSafeInteger(trade.hour)||(trade.hour as number)<0||(trade.hour as number)>hour||(trade.hour as number)>=719||!['ember','tide'].includes(trade.asset as string)||!['buy','sell'].includes(trade.direction as string)||(trades.length>0&&(trade.hour as number)<trades[trades.length-1].hour))throw Error('Invalid saved trade');
  if(trade.amountUnits!==undefined&&(saved.version===1||typeof trade.amountUnits!=='string'||!/^[1-9]\d{0,29}$/.test(trade.amountUnits)||BigInt(trade.amountUnits)>10n**29n))throw Error('Invalid saved trade amount');
  trades.push({hour:trade.hour as number,asset:trade.asset as OfflinePaperTrade['asset'],direction:trade.direction as OfflinePaperTrade['direction'],...(trade.amountUnits===undefined?{}:{amountUnits:trade.amountUnits as string})});
 }
 let game=createOfflinePaperGame(saved.identity,saved.version===3||saved.version===4||saved.version===5?saved.market as OfflineMarket:'legacy-v1');
 async function advanceTo(target:number){while(game.hour<target){await yieldControl();game=advanceOfflinePaper(game,Math.min(24,target-game.hour));}}
 for(let index=0;index<trades.length;index++){const trade=trades[index];if(index>0&&index%100===0)await yieldControl();await advanceTo(trade.hour);game=tradeOfflinePaper(game,trade.asset,trade.direction,trade.amountUnits===undefined?undefined:BigInt(trade.amountUnits));}
 await advanceTo(hour);
 if((saved.version===4||saved.version===5)&&saved.automation!==null){
  const rule=saved.automation;
  if(!rule||typeof rule!=='object'||Array.isArray(rule))throw Error('Invalid saved strategy');
  const candidate=rule as Record<string,unknown>;
  const interval=saved.version===4?24:candidate.intervalHours,amount=saved.version===4?'10000000':candidate.amountUnits;
  if(!['ember','tide'].includes(candidate.asset as string)||!Number.isSafeInteger(interval)||(interval as number)<1||(interval as number)>168||typeof amount!=='string'||!/^[1-9]\d{0,29}$/.test(amount)||BigInt(amount)>10n**29n||!Number.isSafeInteger(candidate.nextHour)||(candidate.nextHour as number)<hour||(candidate.nextHour as number)>hour+(interval as number))throw Error('Invalid saved strategy');
  game={...game,automation:{asset:candidate.asset as 'ember'|'tide',nextHour:candidate.nextHour as number,intervalHours:interval as number,amountUnits:amount}};
 }
 return game;
}
