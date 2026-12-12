import {allocationDecision} from './decisionTraits.ts';
import {derivePreciseGrowth} from './preciseRuntime/versions/f532c3a87f5e067ce1552d475ed0081b3ff25b3df9f9f75edb7980160137fcf1/recipe.mjs';
import {recordedStudyAppearance} from './recordedStudyAppearance.ts';
import type {ShapeHistorySample} from './RecordedShapeHistory';

// A disposable, wholly invented market. Balances and prices use 6 decimals;
// values use their exact product. This never connects to a wallet or service.
export type OfflineAsset='ember'|'tide';
export type OfflineMarket='legacy-v1'|'swing-v1'|'extremes-v1';
type Balances={cash:bigint;ember:bigint;tide:bigint};
type Point={time:number;valueUsdE24:string};
type Baseline={points:Point[];history:ShapeHistorySample[];returnBps:string};
export type OfflinePaperTrade={hour:number;asset:OfflineAsset;direction:'buy'|'sell';amountUnits?:string};
export type OfflinePaperAutomation={asset:OfflineAsset;nextHour:number;intervalHours:number;amountUnits:string};
export type OfflinePaperGame={identity:string;market:OfflineMarket;hour:number;balances:Balances;points:Point[];history:ShapeHistorySample[];baseline:Baseline;trades:number;tradeLog:OfflinePaperTrade[];pending:boolean;beforeOrders?:Balances;returnBps:string;automation:OfflinePaperAutomation|null};
export const OFFLINE_PAPER_START_MS=Date.UTC(2027,0,1);
const unit=1_000_000n,start=OFFLINE_PAPER_START_MS,hourMs=3_600_000,end=start+720*hourMs;
const exampleIdentity='95e4f77d5732b56919927b7329ef9e96056ed833a497f7da0d0a5c1b453cea2d';
const initialBalances=():Balances=>({cash:100n*unit,ember:75n*unit,tide:75n*unit});
const wave=(hour:number,period:number)=>{const phase=hour%period;return Math.min(phase,period-phase)};
export function offlinePrices(hour:number,market:OfflineMarket='legacy-v1'):Record<OfflineAsset,bigint>{
 if(!Number.isSafeInteger(hour)||hour<0||hour>719)throw Error('Invalid simulated hour');
 if(market==='extremes-v1')return {ember:BigInt(1_000_000+hour*6000),tide:BigInt(1_000_000-hour*1300)};
 if(market==='swing-v1')return {ember:BigInt(1_000_000+hour*100+wave(hour,96)*6000-wave(hour,240)*4500),tide:BigInt(1_000_000+hour*120+wave(hour,144)*4500-wave(hour,200)*3800)};
 if(market!=='legacy-v1')throw Error('Invalid simulated market');
 return {ember:BigInt(1_000_000+hour*800+wave(hour,120)*1200),tide:BigInt(1_000_000+hour*200+wave(hour,80)*2000)};
}
// Match the tournament's selected-token context: compare each non-cash asset
// with its opening price, then use positive breadth and mean absolute return
// deviation. These prices are still wholly invented.
export function offlineEcosystem(hour:number,market:OfflineMarket='legacy-v1'):{observedAtMs:number;breadthBps:number;dispersionBps:number}{
 const current=offlinePrices(hour,market),opening=offlinePrices(0,market);
 const returns=([current.ember-opening.ember,current.tide-opening.tide] as const).map((delta,index)=>delta*10000n/(index===0?opening.ember:opening.tide));
 const sum=returns[0]+returns[1],absolute=(value:bigint)=>value<0n?-value:value;
 const deviation=(absolute(returns[0]*2n-sum)+absolute(returns[1]*2n-sum))/4n;
 return {observedAtMs:start+hour*hourMs,breadthBps:returns.filter(value=>value>0n).length*5000,dispersionBps:Number(deviation)};
}
function values(balances:Balances,hour:number,market:OfflineMarket){const prices=offlinePrices(hour,market);return {cash:balances.cash*unit,ember:balances.ember*prices.ember,tide:balances.tide*prices.tide}}
function sample(balances:Balances,hour:number,points:Point[],identity:string,market:OfflineMarket){
 const time=start+hour*hourMs,v=values(balances,hour,market),total=v.cash+v.ember+v.tide;if(total<=0n)throw Error('Empty simulated portfolio');
 const signature={version:1 as const,bodyBps:Number((v.cash*5000n+v.ember*9000n+v.tide*1000n)/total),hideBps:Number((v.cash*5000n+v.ember*2000n+v.tide*9000n)/total)};
 const ecosystem=offlineEcosystem(hour,market);
 const point={time,valueUsdE24:total.toString()},next=[...points,point],result=derivePreciseGrowth({samples:next,startMs:start,endMs:end,atMs:time,relativePercentileBps:null,tokenSignature:signature,ecosystem,networkPulse:null});
 if(result.status!=='available')throw Error('Simulated growth unavailable');
 const appearance={...recordedStudyAppearance({sampledAtMs:time,profile:result.profile,signals:result.signals,studyShapes:result.studyShapes},identity),studyTokenBodyBps:signature.bodyBps,studyTokenHideBps:signature.hideBps};
 return {point,appearance,returnBps:result.metrics.returnBps as string};
}
export function createOfflinePaperGame(identity=exampleIdentity,market:OfflineMarket='legacy-v1'):OfflinePaperGame{
 if(!/^[a-f0-9]{64}$/.test(identity))throw Error('Invalid simulated identity');
 const balances=initialBalances(),first=sample(balances,0,[],identity,market);
 return {identity,market,hour:0,balances,points:[first.point],history:[first.appearance],baseline:{points:[first.point],history:[first.appearance],returnBps:first.returnBps},trades:0,tradeLog:[],pending:false,returnBps:first.returnBps,automation:null};
}
export function tradeOfflinePaper(game:OfflinePaperGame,asset:OfflineAsset,direction:'buy'|'sell',requestedUnits?:bigint):OfflinePaperGame{
 if(!['ember','tide'].includes(asset)||!['buy','sell'].includes(direction)||game.hour>=719)throw Error('Trade unavailable');
 if(requestedUnits!==undefined&&(typeof requestedUnits!=='bigint'||requestedUnits<=0n||requestedUnits>10n**29n))throw Error('Invalid trade amount');
 const price=offlinePrices(game.hour,game.market)[asset],balances={...game.balances};
 if(direction==='buy'){
  const amount=requestedUnits??10n*unit;if(balances.cash<amount)throw Error('Not enough paper cash');
  const received=amount*unit*997n/(price*1000n);if(received<=0n)throw Error('Trade too small');balances.cash-=amount;balances[asset]+=received;
 }else{
  const amount=requestedUnits??(balances[asset]<10n*unit?balances[asset]:10n*unit);if(amount<=0n)throw Error('No paper tokens to sell');if(amount>balances[asset])throw Error('Not enough paper tokens to sell');
  const received=amount*price*997n/(unit*1000n);if(received<=0n)throw Error('Trade too small');balances[asset]-=amount;balances.cash+=received;
 }
 return {...game,beforeOrders:game.beforeOrders??game.balances,balances,trades:game.trades+1,tradeLog:[...game.tradeLog,{hour:game.hour,asset,direction,...(requestedUnits===undefined?{}:{amountUnits:requestedUnits.toString()})}],pending:true};
}
export function advanceOfflinePaper(game:OfflinePaperGame,count:number):OfflinePaperGame{
 if(!Number.isSafeInteger(count)||count<1||count>24||game.hour+count>719)throw Error('Invalid simulated advance');
 let current=game;for(let i=0;i<count;i++){
  const hour=current.hour+1,next=sample(current.balances,hour,current.points,current.identity,current.market),unchanged=sample(initialBalances(),hour,current.baseline.points,current.identity,current.market);
  const {beforeOrders,...settled}=current;
  const appearance=beforeOrders&&hour>1?{...next.appearance,decision:allocationDecision(beforeOrders,current.balances,offlinePrices(hour-1,current.market))}:next.appearance;
  current={...settled,hour,points:[...current.points,next.point],history:[...current.history,appearance],returnBps:next.returnBps,baseline:{points:[...current.baseline.points,unchanged.point],history:[...current.baseline.history,unchanged.appearance],returnBps:unchanged.returnBps},pending:false};
 }
 return current;
}

// Practice-only strategy: each due check spends the chosen invented cash when
// available. Trades occur at the current simulated hour and appear in the
// following observation. A skipped check never builds an arrears balance.
export function setOfflinePaperAutomation(game:OfflinePaperGame,asset:OfflineAsset|null,options:{intervalHours:number;amountUnits:bigint}={intervalHours:24,amountUnits:10n*unit}):OfflinePaperGame{
 if(asset!==null&&!['ember','tide'].includes(asset))throw Error('Invalid simulated strategy');
 if(asset!==null&&game.hour>=719)throw Error('Simulated month ended');
 if(asset!==null&&(!Number.isSafeInteger(options.intervalHours)||options.intervalHours<1||options.intervalHours>168||typeof options.amountUnits!=='bigint'||options.amountUnits<=0n||options.amountUnits>10n**29n))throw Error('Invalid simulated strategy');
 return {...game,automation:asset===null?null:{asset,nextHour:game.hour+options.intervalHours,intervalHours:options.intervalHours,amountUnits:options.amountUnits.toString()}};
}
export function advanceOfflinePaperWithAutomation(game:OfflinePaperGame,count:number):OfflinePaperGame{
 if(!Number.isSafeInteger(count)||count<1||count>24||game.hour+count>719)throw Error('Invalid simulated advance');
 let current=game;
 for(let i=0;i<count;i++){
  const rule=current.automation;
  if(rule&&current.hour>=rule.nextHour){
   const amount=BigInt(rule.amountUnits);
   const price=offlinePrices(current.hour,current.market)[rule.asset];
   // A tiny amount can round to zero token units at the current price.
   if(current.balances.cash>=amount&&amount*unit*997n/(price*1000n)>0n)current=tradeOfflinePaper(current,rule.asset,'buy',amount);
   current={...current,automation:{...rule,nextHour:rule.nextHour+rule.intervalHours}};
  }
  current=advanceOfflinePaper(current,1);
 }
 return current;
}
