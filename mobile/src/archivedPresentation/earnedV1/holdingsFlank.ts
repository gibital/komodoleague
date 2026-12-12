import type {ShapeHistorySample} from '../../RecordedShapeHistory';

// Center on the paper game's cash signature. Each observed allocation
// contributes once; neither a gap nor a missing signature fabricates a mix.
export function holdingsFlankHistory(history:readonly ShapeHistorySample[]){
 let intensity=0;
 return history.map(sample=>{
  const hide=sample.studyTokenHideBps;
  if(hide!==undefined&&Number.isSafeInteger(hide)&&hide>=0&&hide<=10000){
   const age=sample.profile.weights.maturity/10000;
   intensity+=.12*(Math.sqrt(age)*(hide-5000)/5000-intensity);
  }
  return intensity;
 });
}

export function holdingsFlankFragment(source:string){
 const output='gl_FragColor=vec4(color,alpha);';
 if(source.split(output).length!==2)throw Error('Unsupported holdings flank shader');
 return 'uniform float holdingsFlank;\n'+source.replace(output,`
 if(abs(holdingsFlank)>.00001){
  vec2 hideUv=vec2(vUv.x,1.0-vUv.y);
  float axis=hideUv.y+.43*hideUv.x-.59;
  vec2 region=vec2((hideUv.x-.435)/.260,axis/.132);
  float flank=1.0-smoothstep(.60,1.0,length(region));
  float light=dot(color,vec3(.2126,.7152,.0722));
  float wave=axis*86.0+1.30*sin(hideUv.x*22.0)+.35*sin(hideUv.x*59.0);
  float crossWave=hideUv.x*108.0+2.4*sin(axis*33.0)+.65*sin(hideUv.y*44.0);
  float ribbon=smoothstep(.43,.88,cos(wave));
  float lattice=smoothstep(.64,1.10,cos(wave)+.67*cos(crossWave));
  float marking=holdingsFlank<0.0?ribbon:lattice;
  vec3 marked=holdingsFlank<0.0?clamp(light*vec3(2.0,1.29,.52),0.0,1.0):clamp((light+.16*sqrt(light))*vec3(1.38,1.76,1.65),0.0,1.0);
  float strength=smoothstep(.015,.67,abs(holdingsFlank))*flank;
  color=mix(color,marked,strength*marking*.85);
 }
 `+output);
}
