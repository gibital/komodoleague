// Local art pipeline only. No credentials, data URIs or signed URLs in the ledger.
import {readFileSync,existsSync,writeFileSync,mkdirSync,renameSync,unlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import catalog from '../../auction/review/catalog.js';
// Preserve the original three payloads so the ledger can resume earlier jobs.
const ids={pumice:'A034',fresco:'A064',mosaic:'A084'};
const concepts=new Map(catalog.map(entry=>[entry.name.toLowerCase(),entry]));
const identity={
 pebble:{eyes:'amber',traits:'the chestnut brown scales, irregular rounded cream spots, speckled pale muzzle, warm honey amber irises, cream throat and ringed tapering tail'},
 dewdrop:{eyes:'light blue',traits:'the near-black jade scales with rows of small pearl seafoam spots'},
 skitter:{eyes:'gold-green',traits:'the dark red and auburn hide, black racing stripes and sand mask reaching the shoulder'},
 minnow:{eyes:'pale blue',traits:'the midnight blue scales, silvery iridescent belly and bright lateral stripe'},
 clove:{eyes:'honey',traits:'the chocolate hide, cinnamon star-shaped rosettes and soft umber snout'},
 mica:{eyes:'chartreuse',traits:'the pale silver-gray scales with graphite diamonds and shimmering silver tips'},
 sprig:{eyes:'moss green',traits:'the olive scales, bright broken lime stripe down the ridge and green eyebrow'},
 pocket:{eyes:'chestnut',traits:'the buff hide, dark chocolate saddle blotches and ochre cheeks'},
 flint:{eyes:'orange',traits:'the tapered gray-black head, small rust eyebrow, charcoal scales and diagonal gray markings'},
 wisp:{eyes:'ice gray',traits:'the smoke-lavender gray scales, pearl throat and swirling smoky neck markings'},
 vellum:{eyes:'russet',traits:'the cream scales with fine sepia woodgrain ripples and brown mask'},
 dapple:{eyes:'deep green',traits:'the black-olive hide, clusters of irregular golden spots and ochre toes'},
 tamarind:{eyes:'bronze',traits:'the chestnut copper scales, velvet-black band across the eyes and russet tail with ivory bands'},
 comet:{eyes:'amber',traits:'the blue-black scales, long tapering orange streak behind each eye down the flank and ochre throat'},
 saffron:{eyes:'blue-black',traits:'the turmeric yellow scales, maroon netting on the flanks and burgundy tail bands'},
 ochre:{eyes:'dark copper',traits:'the red oxide clay scales, broad sand-yellow throat and salmon cheeks'},
 amber:{eyes:'deep bronze',traits:'the honey-caramel scales flecked with black pepper and dark forefeet'},
 sedge:{eyes:'golden',traits:'the reedy brown and olive scales, vertical pale straw bars and cream lower jaw'},
 slate:{eyes:'storm blue',traits:'the powder blue-gray plates edged in charcoal, white chin and paired dark bands on the forelegs'},
 harbor:{eyes:'silver',traits:'the deep petrol-teal skin, peach coral chin and neck shading into pale flanks and lightly ringed tail'},
 meridian:{eyes:'amber',traits:'the black umber hide and single bright ivory stripe along the spine that forks on the crown of the skull'},
 gnomon:{eyes:'dark brown',traits:'the dark chocolate hide, angular warm golden wedges across the shoulders and golden brow scales'},
 cairn:{eyes:'lemon yellow',traits:'the pale granite gray scales, stacked dark gray oval markings down the sides and rough chin'},
 granite:{eyes:'reddish brown',traits:'the charcoal scales with coarse salt and pepper gray and peach flecks and a pale peach jawline'},
 basalt:{eyes:'red amber',traits:'the near-black matte scales and charcoal flanks with thin vermilion seams at throat and tail'},
 vesper:{eyes:'bronze',traits:'the dusky aubergine-indigo scales, pale rose-gold freckles clustered over the shoulders and soft pale throat'},
 onyx:{eyes:'emerald green',traits:'the glossy obsidian black scales, thin silver streak behind each eye and fine silver markings on the toes'},
};
const dir='artifacts/trio',ledger=dir+'/jobs.json';
const costs={plate:9,mesh:35,rig:5};
const budget=4410;
const batchSize=18;
const routes={plate:'image-to-image',mesh:'image-to-3d',rig:'rigging'};
const sha=data=>createHash('sha256').update(data).digest('hex');
export function requestFor(stage,name,age,previous){
 if(!concepts.has(name)||!['young','juvenile','adult'].includes(age)||!Object.hasOwn(routes,stage))throw Error('Unknown job');
 if(stage==='plate'){
  const uri=(p,mime)=>'data:image/'+mime+';base64,'+readFileSync(p).toString('base64');
  if(!Object.hasOwn(ids,name)){
   const entry=concepts.get(name);
   const {eyes='',traits='the exact eye color, scales, facial markings, flank patterns, throat and tail in the reference'}=identity[name]??{};
   const eyeColor=eyes?eyes+' ':'';
   const phase=age==='young'?'hatchling':age;
   const [,hatchling,juvenile,adult]=entry.sources;
   const concept=stage=>uri(new URL('../../auction/review/'+{hatchling,juvenile,adult}[stage],import.meta.url),'webp');
   const reference_image_urls=[concept(phase)];
   if(phase!=='juvenile')reference_image_urls.push(concept('juvenile'));
   const build={
    hatchling:'Freshly hatched. Endearingly oversized head and large round glossy '+eyeColor+'eyes, slim baby body and delicate little legs.',
    juvenile:'Adolescent. Lanky, agile build with long athletic limbs, youthful snout, growing shoulders and a slender waist.',
    adult:'Fully mature. Majestic high powerful forequarters, strong sculpted shoulders, lean waist, long muscular legs, broad stern skull, deep-set '+eyeColor+'eyes and subtle natural dorsal scutes.',
   }[phase];
   return {ai_model:'nano-banana-pro',aspect_ratio:'16:9',reference_image_urls,
    prompt:'Create a single full-body 3D rigging reference of '+entry.name+', the exact '+phase+' Komodo monitor in the first image. '+build+
     (phase==='juvenile'?'':' The second image is only a guide to markings and the full tail, never to age or pose.')+
     ' Match '+traits+'. One photoreal cinematic game creature in diffuse neutral studio lighting. Pale grey seamless empty background. No beach, water, egg, scenery, floor shadow, text or accessories. Facing LEFT, mostly side view turned 25 degrees toward camera, camera slightly elevated. Symmetrical neutral quadruped standing pose, mouth closed, head raised, straight spine, long tail fully extended straight to the right. Four legs clearly separated, feet flat, five separated clawed toes per foot, belly well clear of ground. Include the entire animal from nose to tail tip with margin. One subject, one view.'};
  }
  const refs=[uri('docs/design/hatchlings/'+ids[name]+'-'+name+'.jpg','jpeg')];
  const adult=age==='adult';
  if(age==='juvenile'){
   refs.splice(0,1,...['young','adult'].map(a=>uri(dir+'/'+name+'-'+a+'-plate.png','png')));
  }
  if(adult)refs.push(uri('mobile/assets/komodo-arena-concept.png','png'));
  const subject=age==='juvenile'?'Show ONE subadult Komodo monitor at the midpoint in physical development between the hatchling in reference ONE and the mature monitor in reference TWO. Preserve their exact individual identity, markings, amber eye, dark and gold pattern, long striped tail, pose, foot positions and proportions halfway between both references. A youthful face, slender but growing muscular shoulders, proud lifted neck, athletic legs, sleek waist, modest fine scutes. No extra ornamentation, no horns.':adult?'Show the majestic adult form of the hatchling in image ONE. Preserve its exact distinctive colors, face markings, eye color, scale pattern and tail bands. Use image TWO for adult anatomy and presence only. A massive yet lean athletic adult Komodo monitor with raised proud forequarters, powerful long legs, muscular shoulders, narrow waist, stern intelligent deep-set eyes, broad chiselled skull, and a natural ridge of modest swept overlapping dorsal scutes growing from the nape. No clothing, metal, armor, horns or extraneous spikes.':'Repose the exact baby Komodo monitor in image one. Preserve its distinctive colors, face markings, eye color, scale pattern and tail bands. Freshly hatched, slender, long-legged with delicate toes, slightly oversized head and bright alert eyes. No egg.';
  return {ai_model:'nano-banana-pro',aspect_ratio:'16:9',reference_image_urls:refs,prompt:subject+' Single exquisite cinematic wildlife creature, photoreal sculptural game character reference for 3D rigging, crisp fine pebbled scales, evenly lit in diffuse neutral studio light. Pure pale grey seamless empty background. NO scenery, floor shadow, base, text, inset or frame. Full body centered with margin. Facing LEFT, mostly side view rotated 25 degrees toward camera, slightly elevated camera. Symmetric neutral standing quadruped bind pose. Head up, mouth shut, spine straight, long tapered tail fully extended straight behind to the right, no curling. All four strong limbs clearly separated from torso and one another, all four feet flat, belly well off ground, each claw separated, tail tip fully visible. One animal, one view.'};
 }
 if(!previous?.id||previous.status!=='SUCCEEDED')throw Error('Complete the preceding step first');
 if(stage==='mesh')return {input_task_id:previous.id,ai_model:'meshy-7.5',geometry_resolution:'4k',should_texture:true,enable_pbr:true,should_remesh:true,target_polycount:100000,target_formats:['glb']};
 return {input_task_id:previous.id,animation_type:'quadruped'};
}
export function reserved(jobs){
 return Object.values(jobs).reduce((sum,j)=>sum+Math.max(costs[j.stage],j.charge||0),0);
}
async function api(route,body){
 const r=await fetch('https://api.meshy.ai/openapi/v1/'+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+process.env.MESHY_API_KEY,'Content-Type':'application/json'},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(90000),redirect:'error'});
 const data=await r.json();
 if(!r.ok){
  const error=Error('Meshy HTTP '+r.status+' '+String(data.message||'').replaceAll(process.env.MESHY_API_KEY,'[redacted]').replace(/(data:|https:).*/g,'[redacted]').slice(0,170));
  error.queueFull=r.status===429&&String(data.message).includes('NoMorePendingTasks');
  throw error;
 }
 return data;
}
async function download(url,path,glb){
 const u=new URL(url);
 if(u.protocol!=='https:'||!u.hostname.endsWith('.meshy.ai'))throw Error('Unexpected asset origin');
 const r=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(120000)});
 if(!r.ok)throw Error('Asset HTTP '+r.status);
 const bytes=Buffer.from(await r.arrayBuffer());
 if(glb?bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(8)!==bytes.length:!['89504e47','ffd8ffe0','ffd8ffe1','52494646'].includes(bytes.toString('hex',0,4)))throw Error('Unexpected file format');
 writeFileSync(path+'.part',bytes,{mode:0o600});renameSync(path+'.part',path);
 return sha(bytes);
}
async function main([stage,...names]){
 if(!process.env.MESHY_API_KEY||!names.length||!Object.hasOwn(routes,stage))throw Error('Provide MESHY_API_KEY, stage and names');
 mkdirSync(dir,{recursive:true,mode:0o700});
 const lock=dir+'/.lock';
 writeFileSync(lock,String(process.pid),{flag:'wx'});
 try{
  const jobs=existsSync(ledger)?JSON.parse(readFileSync(ledger)): {};
  function save(){writeFileSync(ledger+'.tmp',JSON.stringify(jobs,null,2)+'\n',{mode:0o600});renameSync(ledger+'.tmp',ledger)}
  const queue=[...new Set(names)];
  for(let i=0;i<queue.length;i+=batchSize){
   await batch(queue.slice(i,i+batchSize));
   if(process.exitCode)break;
  }
  console.log('Reserved',reserved(jobs),'balance',(await api('balance')).balance);
  async function batch(labels){
   for(const label of labels){
    if(!/^[a-z]+-(young|juvenile|adult)$/.test(label))throw Error('Invalid label');
    const [name,age]=label.split('-'),key=label+'-'+stage;
    if(!jobs[key]&&existsSync(new URL('./rigs/'+label+'-rig.glb',import.meta.url))){
     throw Error('Source rig already exists for '+label+'. Restore the Meshy ledger before resuming.');
    }
    const payload=requestFor(stage,name,age,jobs[label+(stage==='mesh'?'-plate':'-mesh')]);
    const digest=sha(JSON.stringify(payload));
    if(!jobs[key]){
     const {balance}=await api('balance');
     if(!Number.isInteger(balance)||balance<costs[stage]||reserved(jobs)+costs[stage]>budget)throw Error('Budget exceeded');
     jobs[key]={stage,digest,status:'SUBMITTING',balanceBefore:balance};save();
     // Only a confirmed queue rejection can clear a pending submission.
     // Leave ambiguous network failures in the ledger for reconciliation.
     const {result}=await api(routes[stage],payload).catch(error=>{
      if(error.queueFull){delete jobs[key];save()}
      throw error;
     });
     if(!/^[a-f0-9-]{36}$/i.test(result))throw Error('Missing task ID');
     Object.assign(jobs[key],{id:result,status:'PENDING'});save();
     console.log(key,'submitted',costs[stage]);
    }
    if(!jobs[key].id||jobs[key].digest!==digest)throw Error('Reconcile previous submission before retrying '+key);
   }
   const pending=new Set(labels);
   for(let i=0;i<180&&pending.size;i++){
    for(const label of pending){
     const key=label+'-'+stage,j=jobs[key],file=dir+'/'+key+(stage==='plate'?'.png':'.glb');
     if(j.sha256&&existsSync(file)&&sha(readFileSync(file))===j.sha256){pending.delete(label);continue}
     const data=await api(routes[stage]+'/'+j.id);
     if(j.status!==data.status||i%5===0)console.log(key,data.status,data.progress);
     j.status=data.status;if(Number.isInteger(data.consumed_credits))j.charge=data.consumed_credits;save();
     if(j.status==='SUCCEEDED'){
      const url=stage==='plate'?data.image_urls[0]:stage==='mesh'?data.model_urls.glb:data.result.rigged_character_glb_url;
      j.sha256=await download(url,file,stage!=='plate');save();pending.delete(label);
     }else if(['FAILED','CANCELED','EXPIRED'].includes(j.status)){pending.delete(label);process.exitCode=1}
    }
    if(pending.size)await sleep(8000);
   }
   if(pending.size)throw Error('Polling timeout, rerun the same command to resume');
  }
 }finally{unlinkSync(lock)}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main(process.argv.slice(2)).catch(e=>{console.error(e.cause?.code||e.message.split('https://')[0].slice(0,210));process.exitCode=1});
