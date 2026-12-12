// Continuous presentation-only hue shift; values and alpha remain bounded.
// It is not a token category, market forecast, or saved growth signal.
export function studyHueTarget(maturity:number,identity:string|null,hideBps?:number|null,breadthBps?:number|null,rankBps?:number|null):number|undefined {
 const valid=(value:number)=>Number.isSafeInteger(value)&&value>=0&&value<=10000;
 if(!valid(maturity)||(identity!==null&&!/^[a-f0-9]{64}$/.test(identity))||(hideBps!=null&&!valid(hideBps))||(breadthBps!=null&&!valid(breadthBps))||(rankBps!=null&&!valid(rankBps)))throw Error('Invalid study hue input');
 if(identity===null)return undefined;
 const seed=parseInt(identity.slice(40,44),16)/65535*2-1,pigment=parseInt(identity.slice(4,8),16)/65535*2-1,token=hideBps==null?0:hideBps/5000-1,breadth=breadthBps==null?0:breadthBps/5000-1;
 // Peer position adjusts existing pigment continuously. Missing or median
 // rank leaves the prior hue unchanged, and the shared hatchling remains 0.
 return Math.trunc(maturity*Math.max(-1,Math.min(1,.40*seed+.35*pigment+.15*token+.10*breadth+(rankBps==null?0:.25*(rankBps/5000-1)))))||0;
}

export function rotateStudyHuePixels(source:Uint8ClampedArray,width:number,height:number,hue:number):Uint8ClampedArray {
 if(!(source instanceof Uint8ClampedArray)||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||source.length!==width*height*4||!Number.isFinite(hue)||Math.abs(hue)>1)throw Error('Invalid study hue');
 if(hue===0)return new Uint8ClampedArray(source);
 const output=new Uint8ClampedArray(source),angle=hue*2.0943951023931953,c=Math.cos(angle),s=Math.sin(angle);
 // The 2D Gaussian is separable. Compute its exponential once per column and
 // row rather than once per visible pixel on every transition frame.
 const columns=Float64Array.from({length:width},(_,x)=>Math.exp(-(((((x+.5)/width)-.48)/.27)**2)));
 const rows=Float64Array.from({length:height},(_,y)=>.65*Math.exp(-(((((y+.5)/height)-.43)/.19)**2)));
 for(let py=0;py<height;py++)for(let px=0;px<width;px++){const i=(py*width+px)*4;if(!source[i+3])continue;const spatial=columns[px]*rows[py],r=source[i],g=source[i+1],b=source[i+2],y=.299*r+.587*g+.114*b,ii=.596*r-.274*g-.322*b,qq=.211*r-.523*g+.312*b,ir=ii*c-qq*s,qr=ii*s+qq*c;output[i]=Math.round(r+spatial*(y+.956*ir+.621*qr-r));output[i+1]=Math.round(g+spatial*(y-.272*ir-.647*qr-g));output[i+2]=Math.round(b+spatial*(y-1.106*ir+1.703*qr-b))}
 return output;
}
