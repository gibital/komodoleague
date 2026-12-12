import type {ShapeStudyControls} from './shapeStudyGeometry';

// Display interpolation only: canonical recorded observations never change.
export function interpolateShapeStudy(from:ShapeStudyControls,to:ShapeStudyControls,progress:number):ShapeStudyControls {
 const keys=['body','head','tail','limbs'] as const;
 if(!Number.isFinite(progress)||progress<0||progress>1||keys.some(key=>![from?.[key],to?.[key]].every(value=>Number.isFinite(value)&&value>=0&&value<=1)))throw Error('Invalid shape transition');
 if([from.age,to.age,from.surface,to.surface,from.indigo,to.indigo,from.pattern,to.pattern,from.bands,to.bands,from.relief,to.relief,from.sheen,to.sheen,from.patternCenter,to.patternCenter,from.bandsCenter,to.bandsCenter,from.dorsal,to.dorsal,from.throat,to.throat].some(value=>value!==undefined&&(!Number.isFinite(value)||value<0||value>1)))throw Error('Invalid shape transition');
 if([from.hue,to.hue].some(value=>value!==undefined&&(!Number.isFinite(value)||Math.abs(value)>1)))throw Error('Invalid shape transition');
 if(progress===0)return {...from};
 if(progress===1)return {...to};
 const t=progress*progress*(3-2*progress);
 const shape=Object.fromEntries(keys.map(key=>[key,from[key]+(to[key]-from[key])*t])) as ShapeStudyControls;
 if(from.age!==undefined||to.age!==undefined)shape.age=(from.age??0)+((to.age??0)-(from.age??0))*t;
 if(from.hue!==undefined||to.hue!==undefined)shape.hue=(from.hue??0)+((to.hue??0)-(from.hue??0))*t;
 if(from.surface!==undefined||to.surface!==undefined)shape.surface=(from.surface??0)+((to.surface??0)-(from.surface??0))*t;
 if(from.indigo!==undefined||to.indigo!==undefined)shape.indigo=(from.indigo??0)+((to.indigo??0)-(from.indigo??0))*t;
 if(from.pattern!==undefined||to.pattern!==undefined)shape.pattern=(from.pattern??0)+((to.pattern??0)-(from.pattern??0))*t;
 if(from.bands!==undefined||to.bands!==undefined)shape.bands=(from.bands??0)+((to.bands??0)-(from.bands??0))*t;
 if(from.relief!==undefined||to.relief!==undefined)shape.relief=(from.relief??0)+((to.relief??0)-(from.relief??0))*t;
 if(from.sheen!==undefined||to.sheen!==undefined)shape.sheen=(from.sheen??0)+((to.sheen??0)-(from.sheen??0))*t;
 if(to.patternCenter!==undefined||from.patternCenter!==undefined)shape.patternCenter=to.patternCenter??from.patternCenter;
 if(to.bandsCenter!==undefined||from.bandsCenter!==undefined)shape.bandsCenter=to.bandsCenter??from.bandsCenter;
 if(from.dorsal!==undefined||to.dorsal!==undefined)shape.dorsal=(from.dorsal??0)+((to.dorsal??0)-(from.dorsal??0))*t;
 if(from.throat!==undefined||to.throat!==undefined)shape.throat=(from.throat??0)+((to.throat??0)-(from.throat??0))*t;
 return shape;
}
