import type {MeshHour} from './meshPreviewPose';
export type LeagueMeshProps={asset:number;hour:MeshHour;onRendered:(time:number)=>void;onUnavailable:()=>void};
// Native-only development feature. The web resolver never supplies a GLB.
export default function LeagueMesh(_props:LeagueMeshProps){return null}
