import { profiles } from './egg-profiles.mjs';
import { coinColor } from './portfolio.mjs';

export function recordFor(state, seat) {
  const { id, allocations, initial, hatchedAt } = seat;
  const { name, image } = state.eggs[id];
  const [gender, story] = profiles[name];
  const season = state.room.slice(0,6).toUpperCase();
  const lot = String(id+1).padStart(2,'0');
  return {
    id, name, image, gender, story, season, lot, allocations,
    date: hatchedAt ? new Date(hatchedAt*1000).toISOString().slice(0,10) : 'Hour 0',
    balance: (Number(initial)/1e9).toLocaleString('en-US',{maximumFractionDigits:9}) + ' SOL',
    portrait: '/portraits/'+name.toLowerCase()+'-hatchling.webp?room='+state.room,
    colors: allocations.slice().sort((a,b)=>b[1]-a[1]).slice(0,3).map(([s],i)=>coinColor(s,i)),
  };
}

async function paintRecord(canvas, data) {
  const image = new Image();
  image.src = data.portrait;
  await Promise.all([image.decode(),document.fonts.load('600 104px Cormorant'),document.fonts.load('600 28px Archivo')]);
  const { name, gender, season, lot, date, balance, allocations } = data;
  const columns = allocations.length <= 6 ? 2 : 3;
  const rows = Math.ceil(allocations.length / columns);
  canvas.width = 1080;
  canvas.height = 1208 + rows*51;
  canvas.setAttribute('aria-label',name+' · '+gender+' · Egg '+lot+' · Season '+season+' · '+date+
    ' · Starting balance '+balance+' simulated · '+allocations.map(([s,w])=>s+' '+w/100+'%').join(', '));
  const g = canvas.getContext('2d');
  const gold='#ebc884', ivory='#fff5dc', sage='#c1d6bc';
  g.fillStyle='#0a211b';
  g.fillRect(0,0,1080,canvas.height);
  const write = (label,size,x,y,color=ivory,font='Archivo',align='center',limit=940) => {
    g.font='600 '+size+'px '+font;
    g.textAlign=align;
    g.fillStyle=color;
    g.fillText(label,x,y,limit);
  };
  g.drawImage(image,0,0,1080,1080);
  const shade=g.createLinearGradient(0,0,0,1080);
  for(const [at,color] of [[0,'#031a14e8'],[.25,'#031a1400'],[.57,'#031a1400'],[.9,'#0a211b'],[1,'#0a211b']])
    shade.addColorStop(at,color);
  g.fillStyle=shade;
  g.fillRect(0,0,1080,1080);
  g.strokeStyle='#d6b274a8';g.lineWidth=2;
  g.strokeRect(32,32,1016,canvas.height-64);
  g.letterSpacing='5px';
  write('KOMODO LEAGUE',30,540,104);
  write('FIRST BREATH',24,540,750,gold);
  g.letterSpacing='0px';
  write(name,120,540,865,ivory,'Cormorant');
  write(gender+'   ·   Egg '+lot+'   ·   Season '+season+'   ·   '+date,29,540,925,sage);
  write(balance+'   /   '+allocations.length+' opening assets',36,540,1003);
  let left=86;
  for(const [i,[s,weight]] of allocations.entries()) {
    const width = weight/10000*908;
    g.fillStyle=coinColor(s,i);g.fillRect(left,1047,width-2,10);left+=width;
    const col = 944/columns, x = 86+(i%columns)*col, y = 1120+51*Math.floor(i/columns);
    write(s,27,x,y,ivory,'Archivo','left',col-160);
    write(weight/100+'%',27,x+col-36,y,gold,'Archivo','right',115);
  }
  write('SIMULATED SEASON     ◆     KOMODOLEAGUE.COM',22,540,canvas.height-76,sage);
}

let cardVersion=0;
async function openRecord(data) {
  const card=document.getElementById('birth-card');
  const canvas=card.querySelector('canvas'), status=card.querySelector('p');
  const [save,share]=card.querySelectorAll('.birth-options button');
  const version=++cardVersion;
  status.textContent='Preparing birth record…';
  canvas.hidden=share.hidden=save.disabled=true;
  card.onclose=()=>{
    if (card.open) return;
    cardVersion++;
    save.onclick=share.onclick=null;
    canvas.width=0;
    canvas.removeAttribute('aria-label');
    canvas.hidden=true;
    status.textContent='';
  };
  card.showModal();
  try {
    const portrait=document.createElement('canvas');
    await paintRecord(portrait,data);
    if (version!==cardVersion || !card.open) return;
    canvas.width=portrait.width;
    canvas.height=portrait.height;
    canvas.setAttribute('aria-label',portrait.getAttribute('aria-label'));
    canvas.getContext('2d').drawImage(portrait,0,0);
    canvas.hidden=false;
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if (!blob) throw Error('PNG unavailable');
    if (version!==cardVersion || !card.open) return;
    const file=new File([blob],data.name+'-'+data.season+'-first-breath.png',{type:blob.type});
    save.disabled=false;
    save.onclick=()=>{
      const link=document.createElement('a');
      link.href=URL.createObjectURL(file);link.download=file.name;link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    };
    share.hidden=!navigator.canShare?.({files:[file]});
    share.onclick=async()=>{
      try { await navigator.share({files:[file],title:data.name+' · Komodo League'}); }
      catch(error) { if(error.name!=='AbortError') status.textContent='Sharing failed. Save the PNG instead.'; }
    };
    status.textContent='Save a copy to keep the opening mix after this season expires.';
  } catch { if (version===cardVersion && card.open) status.textContent='Could not prepare the birth record. Reopen to retry.'; }
}

// Sound only starts on a player gesture. Schedule short envelopes off the
// animation clock so hiding the page or skipping cannot leave a loop playing.
let audio;
export function enableSound() {
  if (!window.AudioContext || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try {
    audio ??= new AudioContext();
    audio.resume().catch(()=>{});
  } catch { /* Playback is optional. */ }
}
function beat(crack) {
  if (audio?.state !== 'running') return;
  const t=audio.currentTime;
  const gain=audio.createGain();
  let source;
  if (crack) {
    source=audio.createBufferSource();
    source.buffer=audio.createBuffer(1,Math.floor(audio.sampleRate*.19),audio.sampleRate);
    const samples=source.buffer.getChannelData(0);
    for (let i=0;i<samples.length;i++) samples[i]=(Math.random()-.5)*Math.cos(i*.002)**4;
  } else {
    source=audio.createOscillator();
    source.frequency.setValueAtTime(117,t);
    source.frequency.exponentialRampToValueAtTime(49,t+.14);
  }
  gain.gain.setValueAtTime(.0001,t);
  gain.gain.exponentialRampToValueAtTime(crack ? .11 : .085,t+.012);
  gain.gain.exponentialRampToValueAtTime(.0001,t+.18);
  source.connect(gain).connect(audio.destination);
  source.start();source.stop(t+.19);
}

export function attachBirth(panel, data, auto) {
  const stage=panel.querySelector('.rig-stage'), tools=panel.querySelector('.birth-tools');
  const replay=tools.querySelector('.birth-replay');
  tools.hidden=false;
  tools.querySelector('.birth-record').onclick=()=>openRecord(data);
  const overlay=document.createElement('div');
  overlay.className='first-breath';
  overlay.hidden=true;
  overlay.innerHTML='<div><span>First breath</span><strong></strong><small></small></div><button>Skip</button>';
  stage.append(overlay);
  const title=overlay.querySelector('strong'), note=overlay.querySelector('small');
  const events=[.23,.43,1.04,1.22,1.76,1.96,2.08,2.19];
  let cue, revealed;
  const birth={
    ...data, played:!auto,
    begin() {
      overlay.style.setProperty('--glow','0');
      cue=0; revealed=false;
      overlay.hidden=false;
      replay.disabled=true;
      overlay.classList.remove('revealed');
      title.textContent='Egg '+data.lot;
      note.textContent='Season '+data.season;
    },
    ready(enabled) { replay.hidden=!enabled; },
    frame(t) {
      if(events[cue]<=t) { beat(cue>=5);cue++; }
      overlay.style.setProperty('--glow', String(.65 * Math.exp(-((t-2.08)**2)/.015)));
      if(!revealed && t>=3.16) {
        revealed=true;
        overlay.classList.add('revealed');
        title.textContent=data.name;
        note.textContent=data.gender+'  ·  '+data.balance+'  ·  Hour 0';
      }
    },
    finish() {
      overlay.hidden=true;
      replay.disabled=false;
    },
    error() { replay.textContent='Hatch unavailable · Retry'; },
  };
  overlay.querySelector('button').onclick=()=>birth.skip?.();
  replay.onclick=()=>{
    enableSound();
    replay.textContent='↻ Replay hatch';
    stage.scrollIntoView({block:'center'});
    birth.replay?.();
  };
  return birth;
}
