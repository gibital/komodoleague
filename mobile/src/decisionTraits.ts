// Net allocation change at a single execution price. Sales followed by buys
// count once. Market moves and the initial portfolio selection never count.
type Holdings={cash:bigint;ember:bigint;tide:bigint};
export function allocationDecision(before:Holdings,after:Holdings,prices:{ember:bigint;tide:bigint}){
 function weights(b:Holdings){
  const ember=b.ember*prices.ember,tide=b.tide*prices.tide,total=b.cash*1000000n+ember+tide;
  return [Number(ember*10000n/total),Number(tide*10000n/total)];
 }
 const [e,t]=weights(before),[nextE,nextT]=weights(after);
 const de=nextE-e,dt=nextT-t;
 return {swap:de*dt<0?Math.min(Math.abs(de),Math.abs(dt)):0,cash:0-de-dt};
}

export function decisionEvents(){
 let lastChange=0,peak=0,low=0,tripleHours=0,prior=0,last=-1;
 const day:number[]=[];
 return (hour:number,equity:number,decision?:Decision)=>{
  if(!(equity>0)||!Number.isSafeInteger(equity)||hour!==last+1){
   decision=undefined;
   lastChange=hour;day.length=0;peak=low=prior=tripleHours=0;
   if(!(equity>0)||!Number.isSafeInteger(equity)){last=-1;return null}
  }
  const drawdown=peak?Math.floor((peak-prior)*10000/peak):0;
  const recovery=peak&&equity>=peak?Math.floor((peak-low)*10000/peak):0;
  if(equity>=peak)peak=low=equity;
  low=Math.min(low,equity);
  const daily=day.length===24?Math.trunc((equity-day[0])*10000/day[0]):0;
  day.push(equity);if(day.length>24)day.shift();
  const cash=decision?.cash??0,swap=decision?.swap??0;
  const exit=cash>=7000?drawdown:0;
  const patience=cash<=-9000?hour-lastChange-1:0;
  if(decision===null)lastChange=hour;
  else if(cash||swap)lastChange=decision?.recorded?hour:hour-1;
  tripleHours=equity>=30000?tripleHours+1:0;
  last=hour;prior=equity;
  return {badDay:daily<=-3000?Math.floor((peak-equity)*10000/peak):0,recovery,exit,patience,swap,tripleHours,equity,drawdown,daily};
 };
}

export const leagueTraits={
 chest:{name:'Jade mantle',rule:'Regain the previous peak after falling at least 45%.'},
 claws:{name:'Obsidian talons',rule:'Move at least 70 percentage points into cash while at least 42% below the peak.'},
 fold:{name:'Ember fan',rule:'After 72 hours without changing allocation, move at least 90 percentage points out of cash.'},
 bands:{name:'Ash rings',rule:'Lose at least 30% in 24 hours and end that period at least 45% below the peak.'},
 sail:{name:'Sun sail',rule:'Hold at least three times the starting value for 24 full hours.'},
 tongue:{name:'Split lightning',rule:'Rotate at least 95 percentage points between non-cash tokens in one hour.'},
 crown:{name:'Solar crown',rule:'Reach twelve times the opening value.'},
 phoenix:{name:'Dawn mask',rule:'Regain the previous peak after falling at least 53%.'},
} as const;
export type LeagueTrait=keyof typeof leagueTraits;
export const traitKeys=Object.keys(leagueTraits) as LeagueTrait[];
// A null interval breaks a hold. Practice omits decisions for unchanged hours.
export type Decision=(ReturnType<typeof allocationDecision>&{recorded?:true})|null;
export type EventSignals=NonNullable<ReturnType<ReturnType<typeof decisionEvents>>>;
export function qualifyingTraits(s:EventSignals){
 return {chest:s.recovery>=4500,claws:s.exit>=4200,fold:s.patience>=72,bands:s.badDay>=4500,
  sail:s.tripleHours>=25,tongue:s.swap>=9500,crown:s.equity>=120000,phoenix:s.recovery>=5300};
}

// Decisions belong to the next recorded observation. No unlock can be
// earned by an opening allocation or the price drift of unchanged holdings.
export function traitRecorder(){
 const observe=decisionEvents();
 type Feature={unlockedHour:number|null;strength:number};
 let states=Object.fromEntries(traitKeys.map(k=>[k,{unlockedHour:null,strength:0}])) as Record<LeagueTrait,Feature>;
 return (hour:number,equity:number,decision?:Decision)=>{
  // Practice chooses its starting allocation at hour one. Paper rounds
  // already froze their opening balances at hour zero.
  const s=observe(hour,equity,hour>1||decision?.recorded||decision===null?decision:undefined);
  if(!s)return states;
  const eligible=qualifyingTraits(s),day=Math.tanh(s.daily/1800),risk=Math.tanh(s.drawdown/3000);
  const target={
   chest:.77+.16*day,claws:.56+.34*risk,fold:.65+.20*day,
   bands:.72-.20*day,sail:.44+.16*Math.tanh(s.equity/40000)+.07*day,
   tongue:.55+.21*Math.abs(day)+.21*s.swap/10000,
   crown:.72+.26*Math.tanh(s.equity/100000),phoenix:.83+.15*day,
  };
  states={...states};
  for(const k of traitKeys){
   const old=states[k],unlockedHour=old.unlockedHour??(eligible[k]?hour:null);
   if(unlockedHour!==null)states[k]={unlockedHour,strength:old.strength+(k==='phoenix'?.85:.24)*(target[k]-old.strength)};
  }
  return states;
 };
}
