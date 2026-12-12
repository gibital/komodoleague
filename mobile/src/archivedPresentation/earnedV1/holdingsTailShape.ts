import type {ShapeHistorySample} from '../../RecordedShapeHistory';

// The observed weighted body signature is supported by the offline game
// and histories carrying recorded token signatures. Missing values hold
// the preceding shape. Initial selection alone does not imply holdings.
export function holdingsTailHistory(history:readonly ShapeHistorySample[]):number[]{
 let curl=0;
 return history.map(sample=>{
  const body=sample.studyTokenBodyBps;
  if(body!==undefined && Number.isSafeInteger(body)&&body>=0&&body<=10000){
   const age=Math.sqrt(sample.profile.weights.maturity/10000);
   const target=.36*age*Math.pow(body/10000,1.50);
   curl+=(target-curl)*.16;
  }
  return curl;
 });
}
function smoothRange(value:number,low:number,high:number){
 const f=Math.max(0,Math.min(1,(value-low)/(high-low)));
 return f*f*(3-2*f);
}

// Draw the distal arc inward and upward. Both offsets saturate beyond
// the tip, so the unused outer mesh remains ordered as the tail bends.
export function poseKomodoTail(point:{x:number;y:number},curl:number,pitch=0){
 if(!curl&&!pitch)return point;
 const {x,y}=point;
 const weight=smoothRange(y,.77,.975)*smoothRange(x,.075,.34);
 // Deepen the cheek and jaw behind the snout as the same observed
 // body signature matures. Keep the snout tip and neckline anchored.
 const cheek=smoothRange(x,.64,.78)*(1-smoothRange(x,.84,.96));
 const jawAxis=.255-.53*(x-.65);
 const depth=y-jawAxis;
 const jaw=smoothRange(y,.09,.14)*(1-smoothRange(y,.30,.39))*cheek*depth*Math.exp(-((depth/.105)**2))*1.45*curl;
 if(weight===0&&jaw===0&&!pitch)return point;
 const lever=Math.min(.48,Math.max(0,x-.145));
 // Counterbalance the hourly head motion along the free distal arc.
 // A gaining animal reaches outward; a falling one lifts its tip away
 // from the ground. Both responses taper to zero before the hind feet.
 const reach=Math.min(1,Math.max(0,-pitch/.012));
 const lift=Math.min(1,Math.max(0,pitch/.23));
 const curledX=x-.90*curl*weight*lever;
 const curledY=y-.46*curl*weight*lever+jaw;
 const distal=smoothRange(curledY,.76,.99)*smoothRange(curledX,.08,.34);
 const tip=Math.min(.48,Math.max(0,curledX-.145))*distal;
 return {x:curledX+.25*reach*tip,y:curledY-.22*lift*tip};
}
