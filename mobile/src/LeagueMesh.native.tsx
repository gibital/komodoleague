import {useEffect,useRef,useState} from 'react';
import {AccessibilityInfo,AppState,Platform,Text,TouchableOpacity,View} from 'react-native';
import {GLView,type ExpoWebGLRenderingContext} from 'expo-gl';
import {Color,DirectionalLight,HemisphereLight,OrthographicCamera,Scene,WebGLRenderer} from 'three';
import type {LeagueMeshProps} from './LeagueMesh';
import {loadNativeCreatureAsset} from './nativeCreatureAsset';
import {disposeModel} from './disposeModel';
import {createCreatureRenderLoop} from './creatureRenderLoop';
import type {MotionMode} from './monitorMotion';
import {leagueTraits} from './decisionTraits';
import {monitorCamera,visibleDetails,type Detail} from './monitorCamera';
import {prepareMeshPreview} from './meshPreviewPose';

// Development-only inspection of an unapproved GLB. Draw on demand, and
// acknowledge a replay sample only after its actual frame reached Expo GL.
export default function LeagueMesh(props:LeagueMeshProps){
 const latest=useRef(props),turns=useRef(0),draw=useRef<(()=>void)|null>(null),release=useRef<(()=>void)|null>(null);
 const [faces,setFaces]=useState(0),[animated,setAnimated]=useState(false),[reduced,setReduced]=useState(true),[mode,setMode]=useState<MotionMode>('idle');
 const [detail,setDetail]=useState<Detail|null>(null);
 const available=visibleDetails(props.hour);
 const focus=useRef<Detail|null>(null);
 focus.current=detail&&available.includes(detail)?detail:null;
 const selected=useRef<MotionMode>('still');
 selected.current=reduced?'still':mode;
 useEffect(()=>{
  let active=true;
  const sub=AccessibilityInfo.addEventListener('reduceMotionChanged',v=>{active=false;setReduced(v)});
  AccessibilityInfo.isReduceMotionEnabled().then(v=>{if(active)setReduced(v)}).catch(()=>{});
  return ()=>{active=false;sub.remove()};
 },[]);
 latest.current=props;
 useEffect(()=>()=>{release.current?.()},[props.asset]);
 const {time,scale,maturity,sail,crown,build,posture,skin}=props.hour;
 useEffect(()=>{draw.current?.()},[time,scale,maturity,sail,crown,mode,reduced,detail,
  skin?.bands,skin?.chest,skin?.claws,skin?.phoenix,skin?.mark,skin?.accent,
  build?.lean,build?.response,build?.haunch,build?.holdingsFlank,
  posture?.poise,posture?.marketCrouch,posture?.neckPitch,posture?.holdingsCurl]);
 async function start(gl:ExpoWebGLRenderingContext){
  release.current?.();
  let stopped=false,loop:ReturnType<typeof createCreatureRenderLoop>|undefined;
  let loaded:Awaited<ReturnType<typeof loadNativeCreatureAsset>>|undefined,renderer:WebGLRenderer|undefined;
  let subscription:ReturnType<typeof AppState.addEventListener>|undefined;
  function cleanup(){
   if(stopped)return;
   stopped=true;
   loop?.dispose();
   subscription?.remove();
   if(loaded){disposeModel(loaded.gltf.scene);loaded.disposeFiles()}
   renderer?.dispose();
   if(release.current===cleanup){release.current=null;draw.current=null}
  }
  function fail(){if(stopped)return;cleanup();latest.current.onUnavailable()}
  release.current=cleanup;
  try{
   loaded=await loadNativeCreatureAsset(props.asset);
   if(stopped){disposeModel(loaded.gltf.scene);loaded.disposeFiles();return}
   const prepared=prepareMeshPreview(loaded.gltf.scene);
   const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
   if(width<=0||height<=0)throw Error('Invalid preview size');
   const canvas={width,height,style:{},addEventListener(){},removeEventListener(){},setAttribute(){}} as unknown as HTMLCanvasElement;
   renderer=new WebGLRenderer({canvas,context:gl as unknown as WebGLRenderingContext});
   renderer.setSize(width,height,false);
   const stage=new Scene(),aspect=width/height;
   stage.background=new Color('#101d1b');
   const half=.56/Math.min(1,aspect);
   const camera=new OrthographicCamera(-half*aspect,half*aspect,half,-half,.01,10);
   const frameCamera=monitorCamera(camera,prepared);
   const key=new DirectionalLight(0xffe1b0,2.3),rim=new DirectionalLight(0x8ce6d6,1.8);
   key.position.set(-3,4,5);rim.position.set(1,3,-4);
   stage.add(prepared.pivot,new HemisphereLight(0xfff6e3,0x496653,1.45),key,rim);
   setFaces(prepared.faces);
   setAnimated(prepared.animated);
   let seconds=0,lastTime:number|undefined,active=AppState.currentState==='active'||AppState.currentState===null;
   loop=createCreatureRenderLoop({
    requestFrame:requestAnimationFrame,cancelFrame:cancelAnimationFrame,
    canRender:()=>!stopped&&active,
    reducedMotion:()=>!prepared.animated||selected.current==='still',
    draw:delta=>{
     try{
      const {hour,onRendered}=latest.current;
      seconds+=delta;
      prepared.apply(hour,turns.current,seconds,selected.current);
      frameCamera(focus.current);
      renderer!.render(stage,camera);
      if(Platform.OS==='ios')gl.getError();
      gl.endFrameEXP();
      if(lastTime!==hour.time){lastTime=hour.time;onRendered(hour.time)}
     }catch{fail()}
    }
   });
   draw.current=()=>{lastTime=undefined;loop?.requestDraw()};
   subscription=AppState.addEventListener('change',s=>{active=s==='active';loop?.resetClock();loop?.requestDraw()});
   loop.requestDraw();
  }catch{fail()}
 }
 return <View>
  <GLView key={props.asset} msaaSamples={0} style={{width:'100%',aspectRatio:1.1}} onContextCreate={start} accessible accessibilityLabel="3D mesh review"/>
  <Text style={{color:'#b1c5b1',marginTop:6}}>{faces?faces.toLocaleString()+' base triangles · Growth follows age and portfolio history.':'Preparing 3D preview…'}</Text>
  {animated&&available.length>0&&<View style={{flexDirection:'row',gap:14,flexWrap:'wrap'}}>
   {[null,...available].map(key=><TouchableOpacity key={key??'full'} accessibilityRole="button" accessibilityState={{selected:focus.current===key}}
    style={{minHeight:44,justifyContent:'center'}} onPress={()=>{turns.current=0;setDetail(key);draw.current?.()}}>
    <Text style={{color:focus.current===key?'#edcc91':'#c1ee97'}}>{key?leagueTraits[key].name:'Full body'}</Text>
   </TouchableOpacity>)}
  </View>}
  {animated&&(reduced?<Text style={{color:'#b1c5b1'}}>Motion paused for reduced motion.</Text>:<View style={{flexDirection:'row',gap:22}}>{(['still','idle','walk'] as const).map(m=><TouchableOpacity key={m} accessibilityRole="button" accessibilityState={{selected:m===mode}} style={{minHeight:44,justifyContent:'center'}} onPress={()=>setMode(m)}><Text style={{color:m===mode?'#edcc91':'#c1ee97'}}>{m==='still'?'Still':m==='idle'?'Breathe':'Walk in place'}</Text></TouchableOpacity>)}</View>)}
  <View style={{flexDirection:'row',gap:22}}>{[-1,1].map(direction=><TouchableOpacity key={direction} accessibilityRole="button" style={{minHeight:44,justifyContent:'center'}} onPress={()=>{turns.current=(turns.current+direction+8)%8;draw.current?.()}}><Text style={{color:'#c1ee97'}}>{direction<0?'Rotate left':'Rotate right'}</Text></TouchableOpacity>)}</View>
 </View>;
}
