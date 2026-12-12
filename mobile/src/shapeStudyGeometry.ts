// Presentation-only deformation for one illustration. It does not guarantee
// anatomical correctness or uniqueness.
export type ShapeStudyControls = { body: number; head: number; tail: number; limbs: number; age?:number; breath?:number; proportion?:number; frame?:number; snout?:number; tailCurl?:number; hue?:number; surface?:number; indigo?:number; pattern?:number; bands?:number; relief?:number; sheen?:number; patternCenter?:number; bandsCenter?:number; dorsal?:number; throat?:number };
const bell=(x:number,y:number,cx:number,cy:number,sx:number,sy:number)=>Math.exp(-(((x-cx)/sx)**2+((y-cy)/sy)**2));
export function prepareShapeStudyPoint(x:number,y:number) {
 if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>1||y<0||y>1)throw new Error('Invalid shape study controls');

 const body=bell(x,y,.49,.43,.27,.20),head=bell(x,y,.82,.13,.13,.13),tail=bell(x,y,.18,.77,.18,.20);
 const hind=bell(x,y,.32,.56,.10,.14),front=bell(x,y,.63,.56,.10,.14);
 // A soft, integrated back ridge follows the existing dorsal signal. The
 // broad envelope fades into the body; the low-frequency undulation avoids
 // discrete on/off spikes or separately attached geometry.
 const ridge=bell(x,y,.47,.32,.25,.10)*(.78+.22*Math.cos((x-.47)*Math.PI*12));
 const shoulder=bell(x,y,.61,.39,.16,.18),hip=bell(x,y,.31,.48,.14,.18);
 const tailCurlBell=bell(x,y,.20,.79,.17,.19),throatBell=bell(x,y,.72,.30,.11,.10);
 return (controls:ShapeStudyControls)=>{
 if(![x,y,controls?.body,controls?.head,controls?.tail,controls?.limbs,controls?.age??0,controls?.breath??0,controls?.proportion??0,controls?.frame??0,controls?.snout??0,controls?.tailCurl??0,controls?.dorsal??0,controls?.throat??0].every(Number.isFinite)||x<0||x>1||y<0||y>1||Math.abs(controls.breath??0)>1||Math.abs(controls.proportion??0)>1||Math.abs(controls.frame??0)>1||Math.abs(controls.snout??0)>1||Math.abs(controls.tailCurl??0)>1||[controls.body,controls.head,controls.tail,controls.limbs,controls.age??0,controls.dorsal??0,controls.throat??0].some(v=>v<0||v>1))throw new Error('Invalid shape study controls');
 const age=controls.age??0;
 const proportion=controls.proportion??0,frame=controls.frame??0,snout=controls.snout??0;
 return {x:x+controls.head*(x-.77)*head*.20-controls.tail*tail*.06+controls.limbs*((x-.32)*hind+(x-.63)*front)*.16+age*((x-.49)*body*.10-(x-.79)*head*.08)+proportion*((x-.77)*head*.12-tail*.035)+snout*(x-.77)*head*.30,
  y:y+controls.body*(y-.40)*body*.80+controls.head*(y-.17)*head*.20+controls.tail*(y-.65)*tail*.12+(controls.tailCurl??0)*tailCurlBell*.045-(controls.dorsal??0)*ridge*.055+(controls.throat??0)*throatBell*.085+age*((y-.40)*body*.18-(y-.17)*head*.08)+(controls.breath??0)*(y-.40)*body*.045+proportion*((y-.40)*body*.25+(y-.17)*head*.06)+frame*((y-.39)*shoulder*.32-(y-.48)*hip*.18)+snout*(y-.13)*head*.20};
 }
}
export function shapeStudyPoint(x:number,y:number,controls:ShapeStudyControls) {
 return prepareShapeStudyPoint(x,y)(controls);
}
