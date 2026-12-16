const $ = id => document.getElementById(id);
export const percent = n => Math.abs(n) < 50 ? '0.00%' : (n>0?'+':'')+(n/10000).toFixed(2)+'%';
let current, scene;
export function awards(state, retry) {
  const root = $('podium'), {podium,awardNotice,room} = state;
  const key = podium ? room+':'+!!podium[0].nft : awardNotice;
  if (key === current) return;
  scene?.dispose();
  scene = undefined;
  current = key;
  root.replaceChildren();
  root.hidden = !key;
  if (!key) return;
  if (!podium) { root.textContent = awardNotice; return; }
  const sol = n => (n / 1e9).toLocaleString('en-US',{maximumFractionDigits:9}) + (state.format ? ' test SOL' : ' SOL');
  root.innerHTML = `<div class="ceremony">
    <div class="victory">
    <div class="regalia" aria-hidden="true"><svg viewBox="0 0 70 40" fill="currentColor">
      <path d="M7 10 23 22 35 3 47 22 63 10 55 31H15Z M16 34H54L53 37H17Z"/>
      <path d="M35 15 39 22 35 28 31 22Z" fill="#553619"/>
      <circle cx="5" cy="7" r="2.5"/><circle cx="65" cy="7" r="2.5"/>
    </svg></div>
    <h2>League <em>champions</em></h2>
    <span class="label">Season ${room.slice(0,6).toUpperCase()} &nbsp; ◆ &nbsp; Hour 720</span></div>
    <canvas class="arena-sky" aria-hidden="true"></canvas>
    <div class="arena-field"><canvas aria-hidden="true"></canvas><div class="arena-targets"></div></div>
    <span class="arena-mode"></span><div role="status"></div>
  </div><div class="medals"></div>
  <div class="settled">${sol(podium.reduce((n,r)=>n+r.lamports,0))} paid in simulation <span>·</span> ${podium[0].nft?'3 Core NFTs minted':'Mint pending'}</div>
  <p class="award-policy">Each wallet qualifies once with its best return. Lower egg numbers break exact ties.
    Prizes and Metaplex Core NFTs live in this season’s Solana simulation (LiteSVM). They have no cash value.</p>`;
  const cards=root.querySelector('.medals');
  for (const row of podium) {
    const card = document.createElement('article');
    const medal = ['Gold','Silver','Bronze'][row.rank-1];
    card.className='medal place-'+row.rank;
    card.innerHTML=`<div class="recipient"><div class="label">${medal} · ${[70,25,5][row.rank-1]}% share</div>
      <h3>${row.name}</h3></div>
      <div class="winnings"><strong>${sol(row.lamports)}</strong><p class="winning-rate">${percent(row.returnPpm)} return</p></div>
      <details><summary>${row.nft?'View NFT portrait & receipt':'Payout receipt'}</summary>
      <div class="certificate"><span>Winning wallet</span><code>${row.bidder}</code>
      ${row.owner!==row.bidder?'<span>Practice recipient</span><code>'+row.owner+'</code>':''}
      <span>Prize transaction</span><code>${row.payout}</code></div></details>`;
    const details=card.querySelector('details');
    details.id='medal-'+row.id;
    if (row.nft) {
      const photo=row.nft.uri.replace('.json','.png?portrait=2');
      details.querySelector('.certificate').insertAdjacentHTML('afterbegin',`
        <a href="${photo}" target="_blank" rel="noopener"><img loading="lazy" width="900" height="900" alt="${row.name} at hour 720, ${medal} medal portrait for season ${room.slice(0,6).toUpperCase()}"></a>
        <div class="tools"><a download="${row.name}-${room.slice(0,6)}.png" href="${photo}">Save portrait ↓</a>
        <a href="${row.nft.uri}" target="_blank" rel="noopener">Metadata ↗</a></div>
        <span>Core asset · Verified locally</span><code>${row.nft.address}</code>
        <span>Mint transaction</span><code>${row.nft.signature}</code>`);
      const image=details.querySelector('img');
      image.onerror=()=>{image.alt='Portrait unavailable. Open the link to retry.';};
      details.ontoggle=()=>{if(details.open && !image.src)image.src=photo;};
    }
    cards.append(card);
  }
  if(awardNotice) {
    const btn=document.createElement('button');
    btn.textContent='Retry minting';
    btn.onclick=retry;
    cards.after(awardNotice,btn);
  }
  const stage=root.querySelector('.ceremony');
  const status=stage.querySelector('[role=status]');
  status.textContent='Calling the champions…';
  import('/models/league.mjs?habitat=9&room='+room).then(({mountArena})=>{
    if (!stage.isConnected) return;
    scene=mountArena(stage,room,podium,(id,open)=>{
      if (!open) return;
      const details=$('medal-'+id);
      details.open=true;
      details.querySelector('summary').focus({preventScroll:true});
      details.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    },true);
    scene.update(podium);
  }).catch(()=>{status.textContent='3D podium unavailable. All receipts are below.';});
}

export function trace(seat, league) {
  const root=$('performance');
  root.hidden=!seat?.performance?.length || league.preparing;
  if(root.hidden)return;
  const values=seat.performance, entry=league.board.find(r=>r.id===seat.id);
  const min=Math.min(0,...values), max=Math.max(0,...values);
  const y=v=>48-44*(v-min)/(max-min||1);
  const x=i=>1+298*Math.min(i*24,league.hour)/Math.max(1,league.hour);
  const points=values.map((v,i)=>x(i)+','+y(v)).join(' ');
  root.innerHTML=`<div><span class="label">Portfolio · #${entry.rank}</span><strong>${percent(entry.returnPpm)}</strong></div>
    <svg viewBox="0 0 300 52" role="img" aria-label="Return since hatch, daily through hour ${league.hour}">
      <path d="M0 ${y(0)}h300" stroke="#a4b99f" stroke-dasharray="3 4"/>
      <polyline points="${points}" fill="none" class="${entry.returnPpm < 0 ? 'loss' : 'gain'}" stroke-width="2.5"/>
      <circle cx="${x(values.length-1)}" cy="${y(values.at(-1))}" r="3" fill="#11291d"/>
    </svg><div><span class="label">Growth · ${entry.growth.toFixed(1)}%</span>
    <strong>${entry.growth<50?'Hatchling':entry.growth<100?'Juvenile':'Adult'}</strong></div>
    <small>${league.hour && entry.growthDelta != null ? 'Last hour · ' + (entry.growthDelta > 0 ? '+' : '') + entry.growthDelta.toFixed(2) + ' growth points' : league.hour ? 'Season complete' : 'Growth begins with the first hourly mark.'}</small>`;
}
