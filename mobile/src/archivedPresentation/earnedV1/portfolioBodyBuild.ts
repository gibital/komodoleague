// A continuous change in torso and upper-limb proportions. Broadening is
// perpendicular to the sloping spine, with softer blending at both joints.
function smoothRange(value:number,lo:number,hi:number){
 const t=Math.max(0,Math.min(1,(value-lo)/(hi-lo)));
 return t*t*(3-2*t);
}
export function shapePortfolioBuild(point:{x:number;y:number},strength:number){
 if(!strength)return point;
 const {x,y}=point;
 if(x<=.16||x>=.78||y<=.08||y>=.65)return point;
 const back=smoothRange(x,.16,.36)*(1-smoothRange(x,.61,.78));
 const feet=1-smoothRange(y,.51,.65);
 const axis=.565-.36*x,depth=y-axis;
 const torso=back*depth*Math.exp(-((depth/.17)**2))*(1-.26*Math.tanh(depth/.055));
 const limb=(cx:number,cy:number,sx:number,sy:number)=>(x-cx)*Math.exp(-(((x-cx)/sx)**2+((y-cy)/sy)**2));
 const muscle=.66*limb(.32,.50,.105,.13)+.75*limb(.61,.45,.095,.14);
 const gain=.72*strength*feet*smoothRange(y,.08,.18);
 const built={x:x+gain*muscle*back,y:y+gain*.94*torso};
 if(strength<=0||x<=.44||y<=.12)return built;
 // The neutral winner's near foreleg broadens most behind the elbow.
 // Move the unified surface so each painted scale, chest marking and
 // independently earned ornament stays on the same piece of anatomy.
 const elbowX=.66-.10*y;
 const joint=(x-elbowX)/.078;
 const upperArm=Math.exp(-(((y-.48)/.18)**2));
 const register=.60*strength*feet*smoothRange(y,.12,.27)*smoothRange(x,.44,.50)*(1-smoothRange(x,.73,.78));
 const arm=joint*Math.exp(-joint*joint)*(.094-.034*Math.tanh(joint))*upperArm;
 const sternum=.033*Math.exp(-(((x-.716)/.065)**2+((y-.40)/.13)**2));
 return {x:built.x+register*(arm+sternum),y:built.y};
}

// World size already encodes the bounded, age-enveloped performance path.
// Emphasize exceptional histories and retain the ordinary animal near par.
export function bodyBuildFromScale(scale:number){
 const response=Math.max(-1,Math.min(1,Math.log(scale)/(scale>=1?Math.log(4):.85)));
 return response*Math.abs(response);
}
