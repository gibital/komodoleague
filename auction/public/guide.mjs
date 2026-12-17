import { capLabel } from './ballot.mjs';
import { singleReview } from './referendum.mjs';

const $ = id => document.getElementById(id);
const click = id => () => $(id).click();

// Keep the tour varied across replays in this tab. Draw only on a button
// press, independently of the simulated rivals, the wallet and bid amounts.
const drawKey = 'komodo:demo-draw';
let memory;
export function drawEgg(eggs, current, previous = {}, random = Math.random) {
  const ids = eggs.map(egg => egg.id);
  const remaining = new Set(Array.isArray(previous?.remaining) ? previous.remaining : []);
  let pool = ids.filter(id => remaining.has(id));
  if (!pool.some(id => id !== current)) pool = ids;
  const choices = pool.filter(id => id !== current);
  if (!choices.length) return null;
  // Avoid repeating the final egg when starting a new shuffle.
  const fresh = choices.filter(id => id !== previous?.last);
  const candidates = fresh.length ? fresh : choices;
  const last = candidates[Math.floor(random() * candidates.length)];
  return { last, remaining: pool.filter(id => id !== last) };
}

export function surpriseEgg(eggs, current) {
  if (!memory) {
    try { memory = JSON.parse(sessionStorage.getItem(drawKey)); } catch { /* Memory only. */ }
  }
  const draw = drawEgg(eggs, current, memory);
  if (!draw) return;
  memory = draw;
  try { sessionStorage.setItem(drawKey, JSON.stringify(draw)); } catch { /* Memory only. */ }
  return draw.last;
}

export function guide(state, pick, jump) {
  const bar=$('guide'), next=$('guide-next');
  bar.hidden=!state.guided;
  $('demo').hidden=!!state.guided;
  $('empty').hidden=!!state.guided;
  if (!state.guided) return;
  $('new').href='/demo';
  $('next-day').hidden=true;
  const combined = singleReview(state) || !state.league;
  const stage=(n,label,text,action,fn)=>{
    bar.dataset.step = n;
    const step = combined && n > 3 ? n - 1 : n;
    $('guide-stage').textContent = `Guided season   /   ${step} of ${combined ? 5 : 6}   ·   ${label}   ·   Simulated SOL`;
    $('guide-text').textContent=text;
    $('guide-action').textContent = action;
    next.onclick=fn;
  };
  const {league,mine}=state;
  const choosing = !league && !mine.length;
  next.querySelector('svg').toggleAttribute('hidden', !choosing);
  const won=mine.find(r=>r.outcome==='won');
  const seats = mine.filter(r=>r.vault && r.holdings);
  const seat = seats.find(r => location.hash === '#vault-' + r.id || location.hash === '#habitat-' + r.id) ?? seats[0];
  if (!league?.preparing || !seat) $('guide-context').textContent = '';
  if (!league) {
    if (!mine.length) return stage(1,'Blind auction','Pick an egg or try Surprise me. A simulated 50 SOL wins a seat. No wallet needed.','Surprise me',pick);
    return stage(1,'Bid sealed','Your bid is locked. Settle all 30 auctions to see who won.','Close bidding',click('advance'));
  }
  if (state.linked && !state.solo) return stage(2,'Wallet sign-in','Reconnect the wallet you bid with to open your seats.','Connect wallet',click('wallet'));
  if (league.hour===720) return stage(6,'Season complete','See the prize transfers and open each champion’s NFT below.','Play again',()=>location.assign('/demo'));
  if (!state.solo) return stage(2,'Spectator','You’re viewing another player’s season.','Play your own',()=>location.assign('/demo'));
  if (!won) return stage(2,'Spectator','Your bids were outbid. Try the suggested bid to play a seat.','Play again',()=>location.assign('/demo'));
  if (!seat) return stage(2,'Seat won','You won '+state.eggs[won.id].name+'. Open your practice wallet to manage the portfolio.', 'Open seat',click('practice'));
  const name=state.eggs[seat.id].name;
  if (league.preparing) {
    const builder = $('builder');
    if (!builder) return stage(2,'Portfolio','Choose the coins you can trade this season.','Choose coins',()=>location.hash='vault-'+seat.id);
    const context = [name, builder.dataset.summary, league.vote?.key ? '' : capLabel(league.vote.cap)].filter(Boolean).join(' · ');
    if ($('guide-context').textContent !== context) $('guide-context').textContent = context;
    if (singleReview(state)) return stage(2, 'Portfolio', 'Pick a mix or build your own. Review your coins and optional vote together.',
      'Review & hatch', click('hatch'));
    if (builder.dataset.dirty === 'true') return stage(2,'Portfolio','Save your mix for this egg before continuing.',
      'Save ' + name, click('save-plan'));
    if (league.vote?.key) return stage(3,'Leverage vote','Vote below or abstain. Reveal the league cap when you’re ready.','Reveal vote',click('reveal'));
    return stage(3,'Hatching','Season limit · '+capLabel(league.vote.cap)+'. Hatching locks the saved coins for 30 days.','Hatch '+name,click('hatch'));
  }
  if (!league.hour && !seat.desk?.revision) {
    return stage(4,'Trading strategy',name+' has hatched. '+(league.vote?.cap === 0 ? 'Spot only this season.' : 'League cap · '+capLabel(league.vote.cap)+'.')+' Trade manually or set a rule.', 'Choose strategy',()=>{
      const openRules = () => {
        const button = document.querySelector('[data-tab="rules"]');
        if (!button) return;
        button.click();
        button.focus({preventScroll:true});
        $('desk').scrollIntoView({block:'start'});
      };
      if ($('rule-form')) return openRules();
      // The view is built by the app's hashchange handler, which can run after a paint.
      window.addEventListener('hashchange', openRules, {once:true});
      location.hash = 'vault-' + seat.id;
    });
  }
  if (league.hour<336) return stage(5,'Evolution','Watch '+name+' grow in My habitat. Each week advances 168 hours of prices and trades.','Advance 7 days',()=>jump(168));
  return stage(5,'League race','Compare returns in the 3D clearing or finish the season to settle the prizes.','Finish season',()=>document.querySelector('[data-hours="720"]').click());
}
