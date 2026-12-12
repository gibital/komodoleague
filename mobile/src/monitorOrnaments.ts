import type {Object3D} from 'three';
import type {MeshHour} from './meshPreviewPose';
import {monitorSurface} from './monitorSurface.ts';
import {monitorSail} from './monitorSail.ts';
import {plateTexture} from './plateTexture.ts';
import {monitorPlates} from './monitorPlates.ts';

export function monitorOrnaments(root:Object3D){
 const surface=monitorSurface(root);
 if(!surface)return [];
 const map=plateTexture();
 const sail=monitorSail(root,surface,map);
 const chest=monitorPlates(root,surface,'chest',map),crown=monitorPlates(root,surface,'crown',map);
 return [
  ...(sail?[{...sail,update:(hour:MeshHour)=>sail.update(hour.sail??0)}]:[]),
  ...(chest?[{...chest,update:(hour:MeshHour)=>chest.update(hour.skin?.chest??0)}]:[]),
  ...(crown?[{...crown,update:(hour:MeshHour)=>crown.update(hour.crown??0)}]:[])
 ];
}
