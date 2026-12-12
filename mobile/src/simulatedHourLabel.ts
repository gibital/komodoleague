// A demo slot is an accelerated hour, not an actual market timestamp.
export function simulatedHourLabel(time:number,start:number,slotMs:number):string|null {
 if(!Number.isSafeInteger(time)||!Number.isSafeInteger(start)||!Number.isSafeInteger(slotMs)||slotMs<=0||time<start)return null;
 const elapsed=Math.floor((time-start)/slotMs);
 if(!Number.isSafeInteger(elapsed))return null;
 return `Simulated hour ${elapsed} · day ${Math.floor(elapsed/24)+1}`;
}
