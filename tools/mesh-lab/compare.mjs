import {readFile,stat,mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {loadReview} from '../creature-review/mesh-review.mjs';
import {clayView,reviewAngles} from '../creature-review/mesh-clay.mjs';
import {reduceMaster} from './reduce.mjs';
const {PNG}=createRequire(new URL('../../mobile/package.json',import.meta.url))('pngjs');

export function difference(a,b){
 if(a.width!==b.width||a.height!==b.height)throw Error('Inconsistent dimensions');
 let changed=0,union=0,shared=0,lightError=0;
 const data=Buffer.alloc(a.data.length);
 for(let i=0;i<data.length;i+=4){
  const p=a.data[i],q=b.data[i],delta=Math.abs(p-q);
  // The clay renderer reserves dark blue (19,25,31) for background.
  const aInside=p!==19,bInside=q!==19;
  if(aInside||bInside)union++;
  if(aInside!==bInside){
   changed++;
   data[i]=255;data[i+1]=94;data[i+2]=44;
  }else if(aInside){
   shared++;lightError+=delta;
   data[i]=Math.min(255,24+delta*3);data[i+1]=Math.min(255,37+delta*3);data[i+2]=Math.min(255,43+delta*3);
  }else{data[i]=12;data[i+1]=18;data[i+2]=22}
  data[i+3]=255;
 }
 return {image:{data,width:a.width,height:a.height},outlineChanged:union?changed/union:null,meanShadingDifference:shared?lightError/shared:null};
}

function page(entries){
 const count=n=>n.toLocaleString('en-US');
 const controls=Object.keys(reviewAngles).map((view,i)=>`<button data-angle="${view}" aria-pressed="${!i}">${['+Z','−Z','+X','−X','Top','Underneath','Three-quarter','Reverse'][i]}</button>`).join('');
 const cards=entries.map(e=>`<article><h2>${e.target?count(e.target)+' target':'Original'}</h2><div>${count(e.triangles)} faces · ${(e.bytes/1048576).toFixed(2)} MB</div><a href="${e.id}-positiveZ.png"><img alt="Geometry" src="${e.id}-positiveZ.png"></a>${e.target?'<a href="'+e.id+'-positiveZ-diff.png"><img alt="Difference from original" src="'+e.id+'-positiveZ-diff.png"></a><a href="'+e.id+'.glb" download>Save GLB</a>':''}</article>`).join('');
 return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Komodo · Mesh review</title>
 <style>body{background:#0c1216;color:#eceddf;font:16px system-ui;margin:4vw}h1{font:36px Georgia}p,article div{color:#b5c6c1;max-width:72ch}button{font:inherit;color:inherit;border:1px solid #405353;background:none;padding:.6em 1em;border-radius:6px;margin:.2em;cursor:pointer}button[aria-pressed=true]{color:#091b19;background:#c5ebbb}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:16px}article{min-width:0}h2{font-size:20px;margin-bottom:6px}img{display:block;width:100%;margin:12px 0}a{color:#c5ebbb}</style>
 <h1>Komodo · Geometry comparison</h1><p>Each angle uses the original camera and light. Select an image for full resolution. In the lower row, orange shows a changed outline and lighter areas show stronger changes in shading. No textures or animation.</p>
 <nav>${controls}</nav><main>${cards}</main>
 <script>document.querySelectorAll('button').forEach(b=>b.onclick=()=>{document.querySelectorAll('button').forEach(c=>c.setAttribute('aria-pressed',String(b===c)));document.querySelectorAll('img').forEach(img=>{const src=img.getAttribute('src').replace(/-[a-zA-Z]+(-diff)?[.]png$/, '-'+b.dataset.angle+(img.alt==='Geometry'?'':'-diff')+'.png');img.src=src;img.parentElement.href=src})})</script></html>`;
}

export async function compare(input,out,targets=[300000,100000,40000]){
 if(!(await stat(input)).isFile()||(await stat(input)).size>100000000)throw Error('Expected local GLB under 100 MB');
 const bytes=await readFile(input),master=await loadReview(bytes);
 await mkdir(out,{recursive:true});
 const folder=await mkdtemp(join(out,master.report.header.sha256.slice(0,12)+'-'));
 const entries=[],baseline=new Map();
 const save=(name,image)=>writeFile(join(folder,name+'.png'),PNG.sync.write(image));
 for(const target of [null,...targets.filter(n=>n<master.report.header.triangles)]){
  const id=target?'lod'+target:'source';
  const {geometry,report,parts,output}=target?await reduceMaster(bytes,target):master;
  const entry={id,target,triangles:report.header.triangles,vertices:report.vertices,bytes:report.header.bytes,sha256:report.header.sha256,connectivity:report.connectivity,parts,views:{}};
  if(target)await writeFile(join(folder,id+'.glb'),output);
  for(const [view,angles] of Object.entries(reviewAngles)){
   const ref=baseline.get(view),frame=clayView(geometry,angles,1280,960,ref?.camera);
   await save(id+'-'+view,frame.image);
   if(!ref){baseline.set(view,frame);continue}
   const {image,...metrics}=difference(ref.image,frame.image);
   await save(id+'-'+view+'-diff',image);
   entry.views[view]=metrics;
  }
  entries.push(entry);
 }
 await writeFile(join(folder,'index.html'),page(entries));
 await writeFile(join(folder,'metrics.json'),JSON.stringify(entries,null,2)+'\n');
 return {folder,entries};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==4)throw Error('Usage: node tools/mesh-lab/compare.mjs INPUT.glb OUTPUT_DIRECTORY');
 const {folder,entries}=await compare(process.argv[2],process.argv[3]);
 console.log(folder,entries.map(({triangles,bytes})=>({triangles,bytes})));
}
