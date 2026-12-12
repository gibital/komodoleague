import type {ShapeHistorySample} from '../../RecordedShapeHistory';

// Broad participation lets the forequarters extend; a narrow market draws
// the shoulders down and back. Each supported observation advances once.
export function marketStanceHistory(history:readonly ShapeHistorySample[]):number[]{
 let crouch=0;
 return history.map(sample=>{
  const ecosystem=sample.signals?.ecosystem;
  const breadth=sample.drivers!==undefined?sample.drivers.breadthBps:
   ecosystem&&ecosystem.observedAtMs<=sample.sampledAtMs?ecosystem.breadthBps:null;
  if(typeof breadth==='number'&&Number.isSafeInteger(breadth)&&breadth>=0&&breadth<=10000){
   const age=sample.profile.weights.maturity/10000;
   const target=(1-breadth/10000)*Math.sqrt(age);
   crouch+=(target-crouch)*.23;
  }
  return crouch;
 });
}

function smoothRange(x:number,lo:number,hi:number){
 const t=Math.max(0,Math.min(1,(x-lo)/(hi-lo)));
 return t*t*(3-2*t);
}

// The head translates rigidly with the shoulder. Flexion tapers through
// the upper legs and spine, ending above the planted lower legs and feet.
export function poseMarketStance(point:{x:number;y:number},crouch:number){
 if(!crouch)return point;
 const {x,y}=point;
 const weight=smoothRange(x,.19,.70)*(1-smoothRange(y,.28,.57))*crouch;
 return weight===0?point:{x:x-.020*weight,y:y+.085*weight};
}
