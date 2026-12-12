import {offlinePrices,tradeOfflinePaper,type OfflineAsset,type OfflinePaperGame} from './offlinePaperGame.ts';

// This is an approximate practice rebalance, not a DEX quote. Targets use
// the value before fees. Sales fund purchases and all resulting trades remain
// ordinary journal entries, so restoring a session reproduces them exactly.
export function rebalanceOfflinePaper(game:OfflinePaperGame,emberPercent:number,tidePercent:number):OfflinePaperGame{
 if(!Number.isInteger(emberPercent)||!Number.isInteger(tidePercent)||emberPercent<0||tidePercent<0||emberPercent+tidePercent>100||game.hour>=719)throw Error('Invalid practice allocation');
 const prices=offlinePrices(game.hour,game.market),unit=1_000_000n,assets:OfflineAsset[]=['ember','tide'];
 const total=game.balances.cash*unit+game.balances.ember*prices.ember+game.balances.tide*prices.tide;
 const targets={ember:total*BigInt(emberPercent)/100n,tide:total*BigInt(tidePercent)/100n};
 let next=game;
 for(const asset of assets){
  const current=next.balances[asset]*prices[asset],excess=current-targets[asset];
  if(excess<=0n)continue;
  const tokens=targets[asset]===0n?next.balances[asset]:excess/prices[asset];
  if(tokens>0n&&tokens*prices[asset]*997n/(unit*1000n)>0n)next=tradeOfflinePaper(next,asset,'sell',tokens);
 }
 for(const asset of assets){
  const deficit=targets[asset]-next.balances[asset]*prices[asset];
  if(deficit<=0n)continue;
  const requested=deficit/unit,cash=requested<next.balances.cash?requested:next.balances.cash;
  if(cash>0n&&cash*unit*997n/(prices[asset]*1000n)>0n)next=tradeOfflinePaper(next,asset,'buy',cash);
 }
 return next;
}
