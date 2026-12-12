// Describe actual recorded timestamps; never fill missing observations.
export function observationInterval(earlier:number,later:number,simulation?:{startMs:number;slotMs:number}):string|null {
 if(!Number.isSafeInteger(earlier)||!Number.isSafeInteger(later)||later<earlier)return null;
 if(simulation){
  if(!Number.isSafeInteger(simulation.startMs)||!Number.isSafeInteger(simulation.slotMs)||simulation.slotMs<=0||earlier<simulation.startMs)return null;
  const slots=Math.floor((later-simulation.startMs)/simulation.slotMs)-Math.floor((earlier-simulation.startMs)/simulation.slotMs);
  return `${slots} simulated ${slots===1?'hour':'hours'} apart`;
 }
 const minutes=(later-earlier)/60000;
 return `${Number(minutes.toFixed(1))} minutes apart`;
}
