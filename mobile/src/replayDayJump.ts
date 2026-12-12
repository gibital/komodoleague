// Select an existing observation nearest to one tournament day away. Gaps in
// the recording remain gaps; this never constructs a new observation.
export function replayDayJump(history:readonly {sampledAtMs:number}[],index:number,direction:-1|1,simulatedSlotMs?:number):number|null {
 if(!Number.isInteger(index)||index<0||index>=history.length||(direction!==-1&&direction!==1))return null;
 const hour=simulatedSlotMs??3600000;
 if(!Number.isSafeInteger(hour)||hour<=0||!Number.isSafeInteger(hour*24))return null;
 const start=history[index]?.sampledAtMs;
 if(!Number.isSafeInteger(start))return null;
 const target=start+direction*hour*24;
 if(!Number.isSafeInteger(target))return null;
 let best:number|null=null,bestDistance=Infinity;
 for(let i=index+direction;i>=0&&i<history.length;i+=direction){
  const time=history[i]?.sampledAtMs;
  if(!Number.isSafeInteger(time)||(time-start)*direction<=0)return null;
  const distance=Math.abs(time-target);
  if(distance<bestDistance){best=i;bestDistance=distance}
  else break;
 }
 return best;
}
