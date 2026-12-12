import {useEffect,useRef,useState,type ComponentType} from 'react';
import {AccessibilityInfo,AppState} from 'react-native';
import type {ShapeStudyControls} from './shapeStudyGeometry';
import {interpolateShapeStudy} from './shapeStudyTransition';
import {shapeStudyBreath} from './shapeStudyIdle';

// Brief presentation transition between recorded targets; it adds no samples.
export default function AnimatedShapeCanvas({Canvas,width,controls,durationMs,visible=false}:{Canvas:ComponentType<{width:number;controls:ShapeStudyControls}>;width:number;controls:ShapeStudyControls;durationMs:number;visible?:boolean}) {
 const [shown,setShown]=useState(controls),current=useRef(controls),[reduceMotion,setReduceMotion]=useState(true),[active,setActive]=useState(AppState.currentState===null||AppState.currentState==='active'),[breath,setBreath]=useState(0);
 useEffect(()=>{let mounted=true,changed=false;void AccessibilityInfo.isReduceMotionEnabled().then(value=>{if(mounted&&!changed)setReduceMotion(value)}).catch(()=>{});const motion=AccessibilityInfo.addEventListener('reduceMotionChanged',value=>{changed=true;setReduceMotion(value)}),app=AppState.addEventListener('change',state=>setActive(state==='active'));return()=>{mounted=false;motion.remove();app.remove()}},[]);
 useEffect(()=>{
  const target={...controls},from=current.current;
  if((['body','head','tail','limbs'] as const).every(key=>from[key]===target[key])&&from.age===target.age&&from.hue===target.hue&&from.surface===target.surface&&from.indigo===target.indigo&&from.pattern===target.pattern&&from.bands===target.bands&&from.relief===target.relief&&from.sheen===target.sheen&&from.patternCenter===target.patternCenter&&from.bandsCenter===target.bandsCenter&&from.dorsal===target.dorsal&&from.throat===target.throat)return;
  if(reduceMotion||!active||durationMs<=0){current.current=target;setShown(target);return}
  let frame=0,start:number|null=null,last=-Infinity;
  const tick=(time:number)=>{if(start===null)start=time;const progress=Math.min(1,Math.max(0,(time-start)/durationMs));if(progress===1||time-last>=80){last=time;const next=interpolateShapeStudy(from,target,progress);current.current=next;setShown(next)}if(progress<1)frame=requestAnimationFrame(tick)};
  frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame);
 },[controls.body,controls.head,controls.tail,controls.limbs,controls.age,controls.hue,controls.surface,controls.indigo,controls.pattern,controls.bands,controls.relief,controls.sheen,controls.patternCenter,controls.bandsCenter,controls.dorsal,controls.throat,reduceMotion,active,durationMs]);
 useEffect(()=>{
  if(reduceMotion||!active||!visible){setBreath(0);return}
  const began=Date.now(),timer=setInterval(()=>setBreath(shapeStudyBreath(Math.max(0,Date.now()-began))),125);
  return()=>clearInterval(timer);
 },[reduceMotion,active,visible]);
 return <Canvas width={width} controls={{...shown,breath}}/>;
}
