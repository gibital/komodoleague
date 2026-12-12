import {rebalanceOfflinePaper} from './offlinePaperAllocation.ts';
import {advanceOfflinePaper,createOfflinePaperGame,type OfflinePaperGame,type OfflineMarket} from './offlinePaperGame.ts';

// Ten opening mixes, ten different rotation targets, ten cadences and ten
// first-switch delays. IDs are stable and make no reference to future prices.
const mixes=[[100,0],[0,100],[0,0],[50,50],[80,20],[20,80],[50,0],[0,50],[25,25],[60,10],[10,60]] as const;
const cadences=[4,6,8,12,18,24,36,48,72,120] as const;
const delays=[1,4,8,12,18,24,36,48,72,120] as const;
export function offlineStrategy(id:number){
 if(!Number.isInteger(id)||id<0||id>=10000)throw Error('Invalid strategy number');
 const opening=Math.floor(id/1000),rotation=Math.floor(id/100)%10;
 return {opening:mixes[opening],rotation:mixes[rotation>=opening?rotation+1:rotation],
  interval:cadences[Math.floor(id/10)%10],first:delays[id%10]};
}

// Each trade is an ordinary practice trade. An earlier return or a later
// price never changes a scheduled target. No writes to the player's session.
export async function playOfflineStrategy(id:number,identity:string|undefined,market:OfflineMarket,
 yieldDay:()=>Promise<void>=async()=>{}):Promise<OfflinePaperGame>{
 const {opening,rotation,interval,first}=offlineStrategy(id);
 let game=createOfflinePaperGame(identity,market),next=first,alternate=true;
 game=rebalanceOfflinePaper(game,opening[0],opening[1]);
 for(let day=0;day<30;day++){
  await yieldDay();
  const end=Math.min(719,(day+1)*24);
  while(game.hour<end){
   if(game.hour===next){
    const mix=alternate?rotation:opening;
    game=rebalanceOfflinePaper(game,mix[0],mix[1]);
    alternate=!alternate;
    next+=interval;
   }
   game=advanceOfflinePaper(game,Math.min(end,next)-game.hour);
  }
 }
 return game;
}
