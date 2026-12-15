const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;');
const title=s=>s[0].toUpperCase()+s.slice(1);
function diagram(row,front){
  const x=front?2:0, w=front?340:680;
  const X=a=>(w/2+300*a).toFixed(1),Y=b=>(245-300*b).toFixed(1);
  const line=points=>points.map(p=>X(p[x])+','+Y(p[1])).join(' ');
  const shape=row[front?'front':'side'].map(([u,lo,hi])=>
    'M'+X(u)+' '+Y(lo)+'V'+Y(hi)).join('');
  const skeleton=row.chains.map(c=>'<polyline points="'+line(c.map(k=>row.points[k]))+'"/>').join('');
  const markers=Object.entries(row.points).map(([key,p])=>
    '<circle cx="'+X(p[x])+'" cy="'+Y(p[1])+'" r="3" fill="'+(row.feet.some(f=>f.key===key)?'#ffd381':'#b6f6db')+'"><title>'+key+'</title></circle>').join('');
  const ridge=line(row.sections.map(s=>[s.x,s.top,s.axis]));
  return `<svg role="img" aria-label="${front?'Front':'Side'} projection" viewBox="0 0 ${w} 266">
    <path d="M0 245H${w} M${w/2} 0V245" stroke="#527168" stroke-dasharray="4 5"/>
    <path d="${shape}" stroke="#355d51" stroke-width="1.65"/>
    <g fill="none" stroke="#8fd3ba" stroke-width="1.6">${skeleton}
    <polyline stroke="#ffd381" points="${ridge}"/></g>${markers}</svg>`;
}
function card(row){
  const heading=title(row.name)+' · '+(row.age==='young'?'Hatchling':title(row.age));
  const badge=row.issues.length?row.issues.join(' · '):'Within thresholds';
  if(row.error)return '<article>'+heading+' · '+esc(row.error)+'</article>';
  const {offset,bend,stagger,level,leak,mismatch,imbalance}=row.metrics;
  return `<article class="${row.issues.length?'flag':''}">
    <header><b>${heading}</b><span>${badge}</span></header>
    <section>${diagram(row,false)}${diagram(row,true)}</section>
    <div>${[['Offset',offset],['Body axis',bend],['Stagger',stagger],['Foot level',level],['Foreign weights',leak],['Walk path',mismatch],['Stride or lift',imbalance]].map(([k,v])=>'<label>'+k+'<strong>'+v+'%</strong></label>').join('')}</div>
    <details><summary>Foot measurements</summary>
    <table><tr><th>Foot</th><th>Stride</th><th>Lift</th><th>Foreign weights</th><th>Other bones</th></tr>
    ${row.feet.map(f=>'<tr><td>'+f.key+'</td><td>'+f.stride+'%</td><td>'+f.lift+'%</td><td>'+f.leak+'%</td><td>'+f.foreign.join(', ')+'</td></tr>').join('')}</table></details></article>`;
}
export function reportPage(rows){
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Komodo League · Anatomy review</title><style>
  body{background:#0b1b17;color:#f9f5e7;font:16px/1.5 system-ui;margin:4vw auto;padding:0 4vw;max-width:1140px}
  h1,b{font:normal 42px Georgia}b{font-size:25px}h1{margin:.4em 0}
  span,summary,small{color:#ace5ca}small{letter-spacing:.17em}.flag span{color:#ffd381}
  section,div,header{display:flex;align-items:center;justify-content:space-between}div,header{flex-wrap:wrap;gap:12px}
  svg:first-child{width:66.66%}svg+svg{width:33.33%}article{background:#102a22;padding:22px;margin:22px 0;border-radius:14px}
  label,p,details{font-size:14px;color:#bed1c8}strong{display:block;font-size:19px;color:white}details{margin:12px 0;overflow:auto}summary{cursor:pointer}
  table{width:100%;text-align:left}td,th{padding:6px}input{accent-color:#abead0}body:has(input:checked) article:not(.flag){display:none}
  </style><body><small>KOMODO LEAGUE &nbsp; / &nbsp; RIG REVIEW</small>
  <h1>Anatomy &amp; gait</h1>
  <p>${rows.length} age rigs · ${rows.filter(r=>r.issues.length).length} for inspection · 60 walk samples per rig</p>
  <p>Side and front envelopes show vertical extents. Mint marks the skeleton. Gold marks sole centers and ridge samples. Hover over joints for names. A flag calls for review. A stagger or an offset can be a deliberate pose.</p>
  <details><summary>How to read the numbers</summary>
  <p>Offset measures the lateral distance of the feet’s center from the origin. Body axis measures the greatest displacement of a trunk or head section from that center. Stagger compares left and right sole positions along the body. Foot level measures floor height differences. Thresholds are 6%, 3.5%, 6.5% and 2.2% of hip-to-shoulder span. Stride and lift use that same span.</p>
  <p>Foreign weights flag more than 5% mean influence on a sole from outside its limb. Walk path flags over 8% root mean square error between mirrored steps half a cycle apart, relative to stride. Stride or lift flags a left/right difference over 12% of the larger motion. A short step is below 6% span in travel or 2.2% in lift. These are screening heuristics. They cannot certify toe anatomy or natural motion.</p></details>
  <label><input type="checkbox"> Show flagged rigs only</label>
  ${rows.map(card).join('')}</body></html>`;
}
