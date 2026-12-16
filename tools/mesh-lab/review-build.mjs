// Offline derivatives only. Source rigs and the surface solver stay in mesh-lab.
import { NodeIO } from '@gltf-transform/core';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, renameSync, unlinkSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openStages } from './stage-motion.mjs';
import { adultIris } from './stage-iris.mjs';
import { PNG } from '../../mobile/node_modules/pngjs/lib/png.js';
import { vertexStride } from './monitor.mjs';
import { build } from 'esbuild';
import { stageLimit } from '../../mobile/src/stageProgress.ts';
import { buildSurface } from './surface-build.mjs';
import { reviewRigs, surfaceRigs } from './review-roster.mjs';

process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
const dest = 'auction/review/build';
const dir = 'artifacts/trio';
const ages = ['young', 'juvenile', 'adult'];
const io = new NodeIO();
const run = (script, ...args) => execFileSync(process.execPath, ['tools/mesh-lab/' + script, ...args], {stdio:'inherit'});
mkdirSync(dest, { recursive:true });
mkdirSync(dir + '/playable', { recursive:true });
const changed = (file,inputs) => !existsSync(file) ||
  inputs.some(input=>!existsSync(input)||statSync(input).mtimeMs>statSync(file).mtimeMs);
const registrationSources = ['stage-map.mjs','stage-face.mjs','stage-register.mjs']
  .map(file=>'tools/mesh-lab/'+file);

async function pack(name) {
  for (const age of ages) {
    const label = name + '-' + age;
    const body = dir + '/' + label + '-body.glb';
    const playable = dir + '/playable/' + label + '.glb';
    if (!existsSync(body)) run('trio-rig.mjs', label);
    if (!existsSync(playable)) run('bake-motion.mjs', body, playable);
  }
  const path = dir + '/' + name + '.morph';
  if (changed(path,[...registrationSources,...ages.map(age=>dir+'/'+name+'-'+age+'-body.glb')]))
    run('stage-register.mjs', name);
  const {maps,stages} = await openStages(name);
  const adultSkin = adultIris(name,stages);
  const assets = [];
  for (const [i,age] of ages.entries()) {
    const doc = await io.read(dir + '/playable/' + name + '-' + age + '.glb');
    const root = doc.getRoot(), mesh = root.listMeshes()[0], prim = mesh.listPrimitives()[0];
    const count = prim.getAttribute('POSITION').getCount();
    if (maps[i].indexOf.length !== count) throw Error('Regenerate registration for ' + name);
    // The browser interpolates position offsets before skinning. Each surface
    // retains its own skeleton, material, UVs and animation tracks.
    const names = [];
    function target(key, delta) {
      const attr = doc.createAccessor().setBuffer(root.listBuffers()[0]).setType('VEC3').setArray(delta);
      prim.addTarget(doc.createPrimitiveTarget(key).setAttribute('POSITION', attr));
      names.push(key);
    }
    // The solver's still pose inclines the tail slightly. The animation
    // clips already include that bend, so only use this offset when still.
    const bind = prim.getAttribute('POSITION').getArray();
    const rest = stages[i].rest;
    target('still', bind.map((value,k) => rest[Math.floor(k/3)*vertexStride+k%3] - value));
    if (i > 0) target('previous', maps[i][i-1].delta);
    if (i < 2) target('next', maps[i][i+1].delta);
    if (i === 2) target('beyond', maps[i][1].excess.map(d => -d * (stageLimit - 2)));
    mesh.setWeights(names.map(() => 0));
    const mat = prim.getMaterial();
    if (age === 'adult' && adultSkin) {
      // Match the original RGB atlas. An added alpha channel changes the
      // downsampling filter and softens scales across the whole body.
      mat.getBaseColorTexture().setImage(PNG.sync.write(
        {width:2048,height:2048,data:adultSkin},{colorType:2}));
    }
    for (const tex of root.listTextures()) {
      const normal = tex === mat.getNormalTexture();
      const size = tex === mat.getMetallicRoughnessTexture() ? 512 : normal ? 1024 : 1536;
      const input = dest + '/texture-' + process.pid + '.png';
      writeFileSync(input, tex.getImage());
      try {
        const jpeg = execFileSync('magick', [input,'-resize',size+'x'+size,'-strip','-sampling-factor','4:4:4',
          '-quality', normal ? '95' : '90','jpeg:-'], {maxBuffer:16e6,timeout:30000});
        tex.setImage(jpeg).setMimeType('image/jpeg');
      } finally {
        unlinkSync(input);
      }
    }
    const bytes = Buffer.from(await io.writeBinary(doc));
    console.log(name,age,count,names,bytes.length);
    assets.push(bytes.toString('base64'));
  }
  // A classic script also works in the file:// reviewer without a fetch or a CDN.
  const file = dest + '/' + name + '.js';
  const extra = surfaceRigs.includes(name)
    ? 'document.currentScript.surface=' + JSON.stringify(await buildSurface(name,{maps,stages})) + ';\n' : '';
  writeFileSync(file + '.tmp', 'document.currentScript.rigs=' + JSON.stringify(assets) + ';\n'+extra);
  renameSync(file + '.tmp', file);
}
if (!process.argv.includes('--ui')) {
  const selected=process.argv.find(arg=>arg.startsWith('--name='))?.slice(7);
  if (selected!==undefined && !reviewRigs.includes(selected)) throw Error('Unknown preview name');
  for (const name of selected ? [selected] : reviewRigs) {
    // Game startup reuses complete local rig packs. The artwork review
    // command also rebuilds packs after offline solver edits.
    if (process.argv.includes('--game') && existsSync(dest+'/'+name+'.js')) continue;
    const inputs=[...registrationSources,dir+'/'+name+'.morph','tools/mesh-lab/review-build.mjs',
      ...ages.flatMap(age=>[dir+'/'+name+'-'+age+'-body.glb',dir+'/playable/'+name+'-'+age+'.glb'])];
    if (surfaceRigs.includes(name)) inputs.push(...['surface-fit','surface-build','surface-repair','surface-limbs','surface-tail','anatomy'].map(x=>'tools/mesh-lab/'+x+'.mjs'));
    if (name==='mosaic') inputs.push('tools/mesh-lab/stage-iris.mjs');
    if (!process.argv.includes('--missing') || changed(dest+'/'+name+'.js',inputs)) await pack(name);
  }
}
if (process.argv.includes('--game')) {
  const { herdPack } = await import('./arena-build.mjs');
  for (const name of surfaceRigs) {
    const source = dest+'/'+name+'.js', output = dest+'/'+name+'.glb';
    if (changed(output,[source,'tools/mesh-lab/arena-build.mjs','tools/mesh-lab/shared-surface.mjs',
      'tools/mesh-lab/surface-repair.mjs','mobile/src/stageProgress.ts'])) await herdPack(source,output);
  }
}
if (!process.argv.includes('--assets')) {
  await build({absWorkingDir:process.cwd(),entryPoints:['auction/wallet-message.mjs'],
    outfile:'auction/public/build/wallet-message.mjs',bundle:true,format:'esm',minify:true,target:'es2022'});
  await build({absWorkingDir:process.cwd(),entryPoints:['tools/mesh-lab/clearing-viewer.mjs'],
    outfile:'auction/public/build/clearing.mjs',bundle:true,format:'esm',minify:true,legalComments:'inline',target:'es2020'});
  for (const [file,format] of [['viewer.js','iife'],['league.mjs','esm']]) {
    await build({absWorkingDir:process.cwd(),entryPoints:['tools/mesh-lab/review-viewer.mjs'],outfile:dest+'/'+file,
      bundle:true,format,minify:true,legalComments:'inline',target:'es2020'});
  }
}
