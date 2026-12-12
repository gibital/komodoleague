// Stage a single model for local Expo review without disturbing Sentinel.
import {NodeIO} from '@gltf-transform/core';
import {mkdir} from 'node:fs/promises';
import {juvenileFit} from './trio-growth.mjs';
const name=process.argv[2];
if(!['pumice','fresco','mosaic'].includes(name))throw Error('Choose pumice, fresco or mosaic');
const io=new NodeIO(),doc=await io.read('artifacts/trio/'+name+'-adult-body.glb');
const scene=doc.getRoot().listScenes()[0];
scene.setExtras({...scene.getExtras(),komodoJuvenile:await juvenileFit(name)});
await mkdir('mobile/.mesh-preview',{recursive:true});
await io.write('mobile/.mesh-preview/'+name+'.glb',doc);
console.log('Staged',name,'for native development review');
