// Presentation-only breathing cycle; recorded growth never contains this.
export function shapeStudyBreath(elapsedMs:number):number {
 if(!Number.isFinite(elapsedMs)||elapsedMs<0)throw Error('Invalid idle time');
 return Math.sin((elapsedMs%4200)*2*Math.PI/4200);
}
