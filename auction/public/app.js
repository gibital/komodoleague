import { awards, trace } from './awards.mjs';
import { guide } from './guide.mjs';
import { desk } from './desk.mjs';
import { showPortfolio, clearDrafts } from './portfolio.mjs';
import { renderVote } from './referendum.mjs';
import { wallets } from './wallet.mjs';
import { profiles } from './egg-profiles.mjs';
import { parseTicks, seal } from './seal.mjs';
const $ = (id) => document.getElementById(id);
const modal = $('modal');
const sol = (n) =>
  (n / 10).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 6 }) + ' SOL';
const lot = (id) => 'Egg ' + String(id + 1).padStart(2, '0');
const row = (key, value) =>
  '<div class="row"><span>' + key + '</span><strong>' + value + '</strong></div>';
let state,
  filter = false,
  busy = false,
  baseTime = 0,
  poolRevision = '',
  revision = '';
function message(id, text = '') {
  $(id).textContent = text;
  $(id).hidden = !text;
}
function read(b) {
  if (!b) return;
  try {
    return JSON.parse(localStorage.getItem('komodo:' + b.digest));
  } catch {
    return null;
  }
}
function remember(b) {
  try {
    localStorage.setItem('komodo:' + b.digest, JSON.stringify(b));
  } catch {
    throw Error('Enable local storage to keep the seal. No bid was sent.');
  }
}
async function request(action, body = {}) {
  const response = await fetch('/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ room: state?.room, ...body,
      ...(action === 'state' && state?.catalog ? { knownCatalog: state.room } : {}) }),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'Please refresh.');
  if (data.sameCatalog && state?.room === data.room) data.catalog = state.catalog;
  return data;
}
function accept(data) {
  if (!data.reader || (data.results && !data.league))
    throw Error('This tab is connected to an older rehearsal. Open the updated auction server.');
  const changed = state && state.phase !== data.phase;
  const signedOut = state?.identity && state.identity.address !== data.identity?.address;
  if (state?.league?.preparing && !data.league?.preparing) clearDrafts();
  if (signedOut || state?.room !== data.room) {
    clearDrafts();
    unsubscribe?.();
    unsubscribe = undefined;
    activeRoom = undefined;
    if (state && state.room !== data.room) {
      watchLeague(false);
      showModel(null);
      desk(null);
    }
    tradeKey = null;
  }
  if (state && (changed || signedOut || state.room !== data.room || state.owner !== data.owner)) {
    bidDrafts.clear();
    closeBidPanel();
  }
  if (state && state.latest !== data.latest && $('seal') && modal.open) {
    modal.close();
    $('panel').replaceChildren();
  }
  if (changed || signedOut || state?.room !== data.room) {
    walletPanel(false);
    modal.close();
    $('panel').replaceChildren();
  }
  const finishing = data.podium && !state?.podium;
  state = data;
  if (finishing) {
    modal.close();
    history.replaceState(null,'','#standings');
    window.scrollTo(0,0);
  }
  baseTime = Date.now();

  if (data.phase === 'closed' && changed) {
    filter = false;
    history.replaceState(null, '', '?season=' + data.room);
    window.scrollTo(0, 0);
  }
}
async function run(task) {
  if (busy) return;
  busy = true;
  try {
    await task();
    message('error');
    render();
  } catch (e) {
    message('error', e.message);
    if (modal.open) modal.close();
    $('error').scrollIntoView({ block: 'center' });
  } finally {
    busy = false;
  }
}
function start(room, bots = true, authResult, ref) {
  return run(async () => {
    const data = await request(room ? 'join' : 'create', { room, bots, ref, guided: location.pathname === '/demo' });
    accept(data);
    if (data.guided && data.canPractice && !data.identity) accept(await request('practice'));
    filter = false;
    history.replaceState(null, '', (clearing && !data.results ? '/clearing' : '/') + '?season=' + data.room + (room && data.league ? location.hash : ''));
    modal.close();
    window.scrollTo(0, 0);
    if (authResult && !data.results) {
      const outcome = new Map([
        ['connected', 'Your X handle will appear alongside your wallet on any eggs you win.'],
        ['expired', 'The connection window closed. Your sealed bids are unchanged.'],
        ['cancelled', 'You skipped X sign-in. Your sealed bids are unchanged.'],
        ['failed', 'X sign-in failed. Your sealed bids are unchanged.'],
      ]).get(authResult);
      if (outcome)
        display(
          'Competition profile',
          '<p>' + outcome + '</p><button class="submit" id="return">Back to eggs</button>',
        );
      if ($('return')) $('return').onclick = () => modal.close();
    }
  });
}
const refresh = () => state && run(async () => accept(await request('state')));
function tick() {
  if (!state) return;
  if (state.guided) {
    for(const id of ['timer','nest-clock','hatch-clock','vote-clock'])$(id).textContent='Paused';
    return;
  }
  if (state.phase === 'closed') {
    $('timer').textContent = 'Settled';
    if (state.league?.preparing) {
      const current = state.time + Math.floor((Date.now() - baseTime) / 1000);
      const countdown = deadline => {
        const left = Math.max(0, deadline - current);
        const days = Math.floor(left / 86400);
        return (days ? days + 'd ' : '') +
          [Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60]
            .map(n => String(n).padStart(2, '0')).join(':');
      };
      const { vote, tradingStart } = state.league;
      $('hatch-clock').textContent = countdown(tradingStart);
      if (vote?.key) $('vote-clock').textContent = countdown(vote.deadline);
      if (current >= (vote?.key ? vote.deadline : tradingStart)) refresh();
    }
    return;
  }
  const deadline = state.close;
  const left = Math.max(0, deadline - state.time - Math.floor((Date.now() - baseTime) / 1000));
  $('timer').textContent = [Math.floor(left / 60), left % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
  if (clearing) $('nest-clock').textContent = $('timer').textContent;
  if (!left) {
    $('timer').textContent = 'Settling…';
    refresh();
  }
}
function showMine(mine) {
  filter = mine;
  render();
  if (clearing && !mine) closeBidPanel();
  if (clearing && mine && state.mine.length && selectedEgg===undefined)
    selectEgg(state.mine[0].id);
  $('catalogue').scrollIntoView();
}
function status(b, result) {
  if (b?.outcome === 'won') return 'You won';
  if (b?.outcome === 'lost') return 'Outbid · Refunded';
  if (state.results) return result && result.awarded !== false ? 'Awarded' : 'Unclaimed';
  if (b && state.linked && !state.identity) return 'Sealed · Reconnect wallet';
  if (b) return read(b) ? 'Sealed · ' + sol(read(b).ticks) : 'Sealed on another device';
  return state.phase === 'bidding' ? 'From 0.1 SOL' : 'Bidding closed';
}
function bidderCount(result) {
  return result?.bidders == null
    ? ''
    : ' · ' + result.bidders + (result.bidders === 1 ? ' bidder' : ' bidders');
}
function renderPool() {
  const { summary, phase, eggs, bots } = state;
  $('pool').hidden = !summary;
  if (!summary) return;
  const settled = phase === 'closed';
  const amount = settled
    ? summary.totalBid
    : summary.collateral === null
      ? null
      : summary.collateral + (summary.boostUnits ?? 0) / 4;
  $('prizes').hidden = !state.feeTicks;
  if (state.feeTicks) {
    const prize = settled
      ? state.economics.prizeUnits
      : summary.prizeAsOf == null ? null : summary.prizeUnits;
    $('jackpot').textContent = prize == null ? 'Pending' : sol(prize / 4);
    $('nest-prize').textContent = $('jackpot').textContent;
    $('shares').textContent = [70, 25, 5]
      .map(
        (share, i) =>
          ['1st', '2nd', '3rd'][i] + ' · ' + (prize == null ? share + '%' : sol((prize * share) / 400)),
      )
      .join('   /   ');
    if (settled) {
      const { submissions, developerUnits, seatPrizeUnits, losingBoostUnits } = state.economics;
      const sources = [sol(submissions / 2) + ' from ' + submissions + ' submissions'];
      if (state.splitHostFee) sources.push(sol(seatPrizeUnits / 4) + ' from half of seat fees');
      sources.push(sol((losingBoostUnits ?? prize - submissions * 2) / 4) + ' from losing boosts');
      $('prizeNote').textContent =
        sources.join(' · ') + '. Separate developer fees total ' + sol(developerUnits / 4) + '.';
    } else {
      const stamp = prize == null ? 'Updates daily' : 'If bidding closed at ' +
        new Date(summary.prizeAsOf * 1000).toLocaleTimeString('en-GB', {
          hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
        }) + ' UTC';
      $('prizeNote').textContent =
        (summary.prizeUnavailable ? 'Daily prize update unavailable. ' : '') +
        stamp + ' · Includes 0.05 SOL per bid or raise, half of seat fees and losing boosts. ' +
        'The total can change until bidding closes.';
    }
  }
  $('nest-prize-note').textContent = $('prizeNote').textContent;
  const formatted = (amount / 10).toLocaleString('en-US', { maximumFractionDigits: 3 });
  $('poolLabel').textContent = settled ? 'Total bid across all eggs' : 'In escrow across all eggs';
  $('poolAmount').textContent = amount === null ? 'Pending' : formatted + ' SOL';
  if (settled) {
    const awarded = state.results.filter((r) => r.awarded).length;
    $('poolPeriod').textContent = awarded + ' of ' + eggs.length + ' seats awarded';
    $('poolNote').textContent = state.feeTicks
      ? 'Sum of final bids including boosts. Raises replace earlier bids.'
      : 'Sum of final bids across the auction.';
  } else {
    const stamp = new Date(summary.asOf * 1000).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
    });
    $('poolPeriod').textContent =
      amount === null ? 'Awaiting first daily snapshot' : 'Daily snapshot · ' + stamp + ' UTC';
    $('poolNote').textContent =
      'Only bids count. Updates need three distinct wallets since the last snapshot.' +
      (summary.daySeconds === 60 ? ' One minute represents a day here.' : '');
  }
  if (bots) $('poolNote').textContent += ' Includes simulated rivals.';
}
function inviteLink(bid, egg) {
  if (!bid?.invite || state.guided) return;
  const box = document.createElement('div');
  box.className = 'referral';
  const title = document.createElement('strong');
  title.textContent = 'Boost your bid on ' + egg.name;
  const desc = document.createElement('p');
  desc.textContent =
    'Get 0.025 SOL on this egg for every bid or raise from a new player who joins through your link. If you lose, the boosts go to the prize pool.';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'inline';
  button.id = 'copy-referral';
  button.textContent = 'Copy referral link';
  const url = new URL(clearing ? '/clearing' : '/', location.origin);
  url.searchParams.set('season', state.room);
  url.searchParams.set('ref', bid.invite);
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url.href);
      button.textContent = 'Link copied';
    } catch {
      const field = document.createElement('input');
      field.readOnly = true;
      field.value = url.href;
      field.setAttribute('aria-label', 'Referral link');
      button.replaceWith(field);
      field.select();
    }
  };
  box.append(title, desc, button);
  $('bid-details').append(box);
}
function renderX(container) {
  container.replaceChildren();
  if (state.guided || !state.mine.length || state.results) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  const blurb = document.createElement('div');
  const title = document.createElement('strong');
  const note = document.createElement('p');
  const action = document.createElement('button');
  action.type = 'button';
  action.className = 'social-action';
  const linked = state.xHandle;
  title.textContent = linked ? 'Connected as @' + linked : 'Compete under your X handle';
  note.textContent = linked
    ? 'Your handle will appear beside your winning wallets after settlement. Disconnect before bidding closes to keep it private.'
    : 'Optional. Show your X handle beside your wallet only on eggs you win. We never post for you.';
  action.textContent = linked ? 'Disconnect' : 'Connect X';
  action.disabled = !linked && !state.xEnabled;
  if (action.disabled) note.textContent += ' X sign-in is unavailable in this rehearsal.';
  action.onclick = () =>
    run(async () => {
      if (linked) {
        accept(await request('x-disconnect'));
        if (modal.open) modal.close();
      } else {
        const { url } = await request('x-connect');
        location.assign(url);
      }
    });
  blurb.append(title, note);
  container.append(blurb, action);
}
let unsubscribe, tradeKey, activeRoom, visibleSeat;
const short = (key) => key.slice(0, 5) + '…' + key.slice(-5);
const usdc = (raw) =>
  (Number(raw) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
  ' USDC';
const seats = () => state.mine.filter((b) => b.vault && b.holdings);
function walletPanel(visible) {
  $('wallet-panel').hidden = !visible;
  $('wallet').setAttribute('aria-expanded', String(visible));
}
function walletAction(action, provider) {
  return run(async () => {
    const room = state.room;
    let account;
    if (provider) {
      account = await provider.connect();
      const challenge = await request('challenge', { address: account.address });
      const signature = await account.sign(new TextEncoder().encode(challenge.message));
      const hex = Array.from(signature, (b) => b.toString(16).padStart(2, '0')).join('');
      accept(await request('verify', { signature: hex }));
    } else accept(await request(action));
    unsubscribe?.();
    unsubscribe = account?.watch(() => {
      if (state.room === room && state.identity?.address === account.address) disconnect();
    });
    walletPanel(false);
    if (state.results) navigate(seats()[0]?.id, true);
  });
}
function disconnect() {
  if (busy) return setTimeout(disconnect, 100);
  return walletAction('disconnect');
}
$('practice').onclick = () => walletAction('practice');
$('wallet').onclick = () => {
  if (state.identity) return disconnect();
  if (!$('wallet-panel').hidden) return walletPanel(false);
  const choices = wallets();
  const locked = state.latest && !state.linked && !state.results;
  $('wallet-hint').textContent = locked
    ? 'Your bids use this browser’s practice wallet. Use it after settlement to reopen your seats.'
    : (state.results
        ? 'Sign in with the wallet you used before bidding.'
        : 'Link a Solana wallet before your first bid to reopen winning seats on other devices.') +
      ' Sign a message only. All funds are simulated.' +
      (choices.length
        ? ''
        : ' No compatible wallet detected. Open this page in a browser with Solflare or Phantom.');
  $('wallet-options').replaceChildren(
    ...(locked
      ? []
      : choices.map((provider) => {
          const button = document.createElement('button');
          button.textContent = provider.name;
          button.className = 'outline';
          button.onclick = () => walletAction('verify', provider);
          return button;
        })),
  );
  walletPanel(true);
};

function navigate(id, replace = false) {
  modal.close();
  const hash = id == null ? '#standings' : '#vault-' + id;
  history[replace ? 'replaceState' : 'pushState'](null, '', hash);
  render();
  window.scrollTo(0, 0);
  $('league-title').focus({ preventScroll: true });
}
window.addEventListener('hashchange', () => {
  if (state?.league) {
    modal.close();
    render();
    window.scrollTo(0, 0);
  }
});
function portrait(card, entry, receipt) {
  const { id, returnPpm, rank, value } = entry;
  const egg = state.eggs[id];
  const result = state.results[id];
  const stage = state.league.preparing ? 'egg' : entry.growth < 50 ? 'hatchling' : entry.growth < 100 ? 'juvenile' : 'adult';
  if (!card.firstChild) {
    card.className = 'competitor';
    card.innerHTML =
      '<span class="portrait"><img loading="lazy" alt=""></span>' +
      '<span class="card-info"><span class="row"><span class="nameplate"><b></b><span class="creature"></span></span><strong></strong></span>' +
      '<span class="row amounts"><span></span><span></span></span><span class="row owner"><span></span><span></span></span></span>';
  }
  const img = card.querySelector('img');
  const path = state.league.preparing ? egg.image : '/portraits/' + egg.name.toLowerCase() + '-' + stage + '.webp?room=' + state.room;
  if (img.getAttribute('src') !== path) {
    img.className = stage;
    img.src = path;
    img.alt = egg.name + ' · ' + stage;
  }
  card.querySelector('b').textContent = state.league.preparing ? lot(id) : '#' + rank;
  card.querySelector('.creature').textContent = egg.name;
  const performance = card.querySelector('strong');
  performance.className = returnPpm < 0 ? 'negative' : returnPpm > 0 ? 'positive' : '';
  performance.textContent = state.league.preparing ? 'Unhatched' : (returnPpm > 0 ? '+' : '') + (returnPpm / 10000).toFixed(2) + '%';
  card.querySelector('.amounts span').textContent = 'Start · ' + sol(result.trading);
  card.querySelector('.amounts span:last-child').textContent = usdc(value);
  const owner = card.querySelector('.owner span');
  owner.title = result.winner;
  owner.textContent = (result.xHandle ? '@' + result.xHandle + ' · ' : '') + short(result.winner);
  card.querySelector('.owner span:last-child').textContent = receipt
    ? (state.models && !state.league.preparing ? 'Result & 3D ↗' : 'Result ↗') : lot(id);
  if (receipt) card.onclick = () => showLot(id);
}

function inspectVault(panel, entry) {
  const vault = state.league.vaults?.[entry.id];
  const coins = panel.querySelector('.coin-breakdown');
  const trades = panel.querySelector('.recent-trades ol');
  const item = (label, detail) => {
    const li = document.createElement('li');
    const text = document.createElement('span');
    const value = document.createElement('strong');
    text.textContent = label;
    value.textContent = detail;
    li.append(text, value);
    return li;
  };
  panel.querySelector('.vault-summary h3 span').textContent = usdc(entry.value);
  if (!vault) {
    coins.replaceChildren(item('Holdings unavailable', ''));
    trades.replaceChildren(item('History unavailable', ''));
    return;
  }
  const quantity = (units, symbol) => {
    const n = Number(units) / (symbol === 'SOL' ? 1e9 : symbol === 'USDC' ? 1e6 : 1e7);
    return n.toLocaleString('en-US', { maximumFractionDigits: n < .001 ? 9 : n < 1 ? 6 : 4 }) + ' ' + symbol;
  };
  const positions = vault.coins.slice().sort((a,b) => Number(b.value) - Number(a.value));
  const total = positions.reduce((sum,c) => sum + Number(c.value), 0);
  const holdings = positions.map(c => {
    const share = total ? Number(c.value) / total * 100 : 0;
    const li = item(quantity(c.units, c.symbol), share.toFixed(1) + '%');
    li.style.setProperty('--weight', share + '%');
    li.title = tokenAmount(c.units, c.symbol) + ' · ' + usdc(c.value);
    return li;
  });
  if (Number(vault.perpAdjustment)) holdings.push(item('Perps P&L', usdc(vault.perpAdjustment)));
  coins.replaceChildren(...holdings);
  const fills = vault.trades.map(t => {
    const when = t.opening ? 'Hatch' : 'Hour ' + t.hour;
    if (t.from) {
      const li = item(quantity(t.amount, t.from) + ' → ' + quantity(t.received, t.to), when);
      li.title = tokenAmount(t.amount, t.from) + ' → ' + tokenAmount(t.received, t.to);
      return li;
    }
    const amount = t.action === 'Opened' ? t.leverage + '×' : usdc(t.net);
    return item(t.action + ' ' + t.market + ' ' + t.side + ' · ' + amount, when);
  });
  trades.replaceChildren(...(fills.length ? fills : [item('No trades yet', '')]));
}

let model, selected;
function showModel(entry, vault) {
  const host = $('creature');
  if (!entry || !state.models) {
    model?.dispose();
    model = selected = undefined;
    host.replaceChildren();
    host.hidden = true;
    return;
  }
  const { id, growth, rank, returnPpm } = entry;
  const name = state.eggs[id].name;
  if (selected?.id !== id || selected.room !== state.room || selected.vault !== vault) {
    model?.dispose();
    model = undefined;
    const target = { id, room: state.room, vault, growth };
    selected = target;
    const panel = $('live-model').content.firstElementChild.cloneNode(true);
    panel.dataset.rig = name;
    panel.querySelector('h2').textContent = name;
    panel.querySelector('canvas').setAttribute('aria-label', name + ' · Drag or use arrow keys to orbit the camera');
    const back = panel.querySelector('.back-to-board');
    back.hidden = vault;
    if (location.hash === '#arena') back.textContent = 'Back to clearing ↑';
    back.onclick = () => {
      showModel(null);
      if(location.hash==='#arena')$('inspect').focus();
      else $('board').querySelector('[data-id="' + id + '"]')?.focus();
    };
    host.hidden = false;
    host.replaceChildren(panel);
    import('/models/league.mjs?habitat=3&room=' + state.room).then(({ mount }) => {
      if (selected === target) model = mount(panel, target);
    }).catch(() => {
      panel.querySelector('.rig-status').textContent = '3D viewer unavailable. Reload to retry.';
    });
  }
  selected.growth = growth;
  model?.grow(growth);
  inspectVault(host, entry);
  host.querySelector('.live-performance').textContent =
    'Rank ' + rank + '  ·  ' + (returnPpm > 0 ? '+' : '') + (returnPpm / 10000).toFixed(2) + '%';
}

let arena, arenaRoom, watched, pinned;
function watchLeague(enabled) {
  $('spectators').hidden = !enabled;
  if (!enabled) {
    $('inspect').onclick = null;
    arena?.dispose();
    arena = arenaRoom = watched = pinned = undefined;
    return;
  }
  function inspect(id, pin=false) {
    if (pin) pinned = pinned === id ? undefined : id;
    if (!pin && pinned != null && id !== pinned) return;
    watched = id;
    const row = state.league.board.find(b => b.id === watched);
    if (!row) return;
    $('arena-name').textContent = '#' + row.rank + ' · ' + state.eggs[watched].name + (watched === pinned ? ' · Pinned' : '');
    $('arena-performance').textContent = (row.returnPpm>0?'+':'') + (row.returnPpm/10000).toFixed(2) +
      '% · ' + usdc(row.value) + ' · ' + row.growth.toFixed(1)+'% growth';
    $('inspect').onclick = () => {
      showModel(row,false);
      $('creature').scrollIntoView({block:'center'});
    };
    arena?.update(state.league.board, watched);
  }
  if (!arenaRoom) {
    const session = arenaRoom = { room:state.room };
    const host=$('arena');
    host.querySelector('[role=status]').textContent='Preparing the clearing…';
    const canvas=host.querySelector('.arena-field canvas');
    canvas.replaceWith(canvas.cloneNode(false));
    import('/models/league.mjs?habitat=3&room='+state.room).then(({mountArena})=>{
      if(arenaRoom!==session)return;
      const entries=state.league.board.map(row=>({...row,name:state.eggs[row.id].name}));
      arena=mountArena(host,state.room,entries,inspect);
      inspect(watched ?? entries[0].id);
    }).catch(error=>{
      if(arenaRoom===session)host.querySelector('[role=status]').textContent='3D clearing unavailable. '+error.message;
    });
  }
  inspect(watched ?? state.league.board[0].id);
}
function fastForward(hours) {
  return run(async()=>{
    const finish=$('finish-season');
    if (finish && modal.open) {
      finish.disabled=true;
      finish.textContent='Settling portfolios and issuing awards…';
    }
    const data=await request('forward',{hours});
    accept(data);
    tradeKey=null;
    modal.close();
  });
}
for(const button of $('forward').querySelectorAll('button'))button.onclick=()=>{
  const hours=Number(button.dataset.hours);
  if(state.league.hour+hours<720)return fastForward(hours);
  display('Finish this season?', '<p>Run all remaining hourly rules and settle any open perpetuals. You cannot resume trading after the final mark.</p><button class="submit" id="finish-season">Finish simulation</button>');
  $('finish-season').onclick=()=>fastForward(hours);
};
function renderLeague() {
  const { hour, rate, board, preparing } = state.league;
  const owned = seats();
  const canView = !preparing && state.models && board.length>0;
  const viewing = canView && location.hash === '#arena';
  const personal = canView && owned.find(b=>location.hash==='#habitat-'+b.id);
  const requested = owned.find((b) => location.hash === '#vault-' + b.id);
  const seat = personal || requested || (location.hash === '#standings' || viewing ? null : owned[0]);
  const hash = viewing ? '#arena' : personal ? '#habitat-'+personal.id : seat ? '#vault-' + seat.id : '#standings';
  const target = seat ?? owned[0];
  $('league-tools').hidden=preparing||!board.length;
  $('watch').hidden=!canView;
  $('forward').hidden=!state.canForward;
  $('habitat-link').hidden=!target||!canView;
  $('vault-link').hidden=!target;
  if(target){
    $('habitat-link').href='#habitat-'+target.id;
    $('vault-link').href='#vault-'+target.id;
  }
  for(const link of $('scene-nav').children)link.setAttribute('aria-current',link.hash===hash?'page':'false');
  $('league').classList.toggle('personal',!!personal);
  const changedView = $('league').dataset.view!==hash;
  $('league').dataset.view=hash;
  watchLeague(viewing);
  if (location.hash !== hash) history.replaceState(null, '', hash);
  const changed = changedView || activeRoom !== state.room || visibleSeat !== seat?.id ||
    $('preparation').hidden === preparing;
  $('preparation').hidden = !preparing;
  $('league').classList.toggle('preparing', preparing);
  if (state.league.vote?.cap && $('confirm-reveal') && modal.open) modal.close();
  renderVote(state, seat, (seal, status) => run(async () => {
    try {
      accept(await request('vote', await seal()));
    } catch (error) {
      status.textContent = error.message;
    }
  }));
  $('hatch-note').textContent = 'Three days to select coins. ' +
    (state.league.daySeconds === 60 ? 'That’s three minutes here. ' : '') +
    (state.market ? 'All saved portfolios lock together for 30 trading days. Untouched seats start equally split across SOL, USDC and SKR.' :
      'This rehearsal lacks market fixtures. Selection and swaps are unavailable. All seats stay in SOL.');
  if(state.guided)$('hatch-note').textContent='The demo clock waits for you. Only saved allocations carry over at hatch.';
  if (!preparing && changed) modal.close();
  if (activeRoom !== state.room) {
    $('board').replaceChildren();
    const unclaimed = state.eggs.filter((e) => !state.results[e.id].awarded);
    $('unclaimed').hidden = !unclaimed.length;
    $('unclaimed').querySelector('summary').textContent = unclaimed.length + ' unclaimed eggs';
    $('unclaimed')
      .querySelector('div')
      .replaceChildren(
        ...unclaimed.map((egg) => {
          const button = document.createElement('button');
          button.textContent = lot(egg.id) + ' · ' + egg.name;
          button.onclick = () => showLot(egg.id);
          return button;
        }),
      );
  }
  activeRoom = state.room;
  visibleSeat = seat?.id;
  $('overview').hidden = !!seat || viewing;
  $('vault').hidden = !seat || !!personal;
  $('practice').hidden = !!state.identity || !state.canPractice;
  $('season-time').textContent =
    'Simulation · ' +
    (preparing ? 'Portfolio preparation' : hour === 720 ? 'Season complete' : 'Day ' + (Math.floor(hour / 24) + 1) + ' of 30 · Hour ' + hour);
  if (changed) {
    $('league-title').innerHTML = preparing
      ? (seat ? 'Choose <em>coins</em>' : 'Winning <em>eggs</em>')
      : viewing ? 'Spectator <em>clearing</em>' : personal ? 'My <em>habitat</em>' :
          (seat ? 'Trading <em>vault</em>' : 'League <em>standings</em>');
    document.title = $('league-title').textContent + ' · Komodo League';
    $('league-nav').hidden = !owned.length || !preparing;
    $('league-nav').textContent = seat ? '← Winning eggs' : 'Choose coins →';
    $('league-nav').onclick = () => navigate(seat ? undefined : owned[0]?.id);
    $('seats').hidden = !seat || owned.length < 2;
    $('seats').replaceChildren(
      ...owned.map((b) => {
        const button = document.createElement('button');
        button.textContent = state.eggs[b.id].name;
        button.setAttribute('aria-pressed', String(seat?.id === b.id));
        button.onclick = () => personal ? location.hash='#habitat-'+b.id : navigate(b.id);
        return button;
      }),
    );
  }
  if (preparing) [...$('seats').children].forEach((button, i) => {
    const egg = owned[i];
    button.textContent = state.eggs[egg.id].name + (egg.vote?.choice ? ' · Voted' : '') +
      (egg.revision ? ' · Saved' : '');
  });
  $('access').textContent = owned.length
    ? (state.identity.practice ? 'Practice wallet' : 'Connected wallet') +
      ' · ' +
      short(state.identity.address) +
      ' · ' +
      owned.length +
      (owned.length === 1 ? ' seat' : ' seats')
    : state.identity
      ? 'This wallet won no seats in this auction. You’re watching the league.'
      : state.canPractice
        ? 'You bid in this browser. Use your practice wallet to see your results and access any winning seats.'
        : preparing ? 'Connect your winning wallet to choose coins for each egg.' : 'Auction closed. Connect your winning wallet to open your trading vault.';
  $('field-size').textContent = seat
    ? state.eggs[seat.id].name + ' · ' + lot(seat.id)
    : board.length
      ? preparing ? board.length + ' seats awarded' : board.length + (board.length === 1 ? ' Komodo' : ' Komodos') + ' · Ranked by return'
      : 'No eggs received bids. Select New auction to try again.';
  $('benchmark').textContent = '1 SOL = ' + usdc(rate) + ' · Simulated';
  const focus = seat?.id ?? (selected?.vault || changedView ? undefined : selected?.id);
  trace(seat, state.league);
  showModel(preparing ? null : board.find((row) => row.id === focus), !!seat);
  desk(preparing || personal ? null : seat,state.league,body=>run(async()=>{
    try {
      const data=await request('trade',body);
      accept(data);
      render();
      if($('desk-status'))$('desk-status').textContent='Saved · '+data.mine.find(b=>b.id===body.id).desk.history[0].text;
    }catch(error){
      if($('desk-status'))$('desk-status').textContent=error.message;
    }
  }), body=>request('perp-quote',body), state.guided);
  if (seat && !personal) {
    portrait(
      $('seat-card'),
      board.find((row) => row.id === seat.id),
      false,
    );
    const key = JSON.stringify([state.room, seat.id, seat.holdings, seat.desk?.spot, seat.desk?.revision, seat.canTrade, preparing, seat.revision]);
    if (key !== tradeKey) {
      tradeKey = key;
      if (preparing) showPortfolio(state, seat, body => run(async () => {
        $('save-plan').disabled = true;
        $('plan-status').textContent = 'Saving to this vault…';
        try { accept(await request('portfolio', body)); }
        catch (error) {
          $('save-plan').disabled = false;
          $('plan-status').textContent = error.message;
        }
      }));
      else {
        tradePanel(state.eggs[seat.id]);
        $('spot-ticket').hidden=!!seat.desk && !$('desk').querySelector('[data-tab="spot"][aria-pressed="true"]');
      }
    }
    if (!preparing) {
      if ($('live-net')) $('live-net').textContent = usdc(seat.desk.position.net);
      for (const el of $('trade-body').querySelectorAll('[data-position]')) {
        const symbol = el.dataset.position;
        const scale = symbol === 'SOL' ? 1000000000n : symbol === 'USDC' ? 1000000n : 10000000n;
        el.textContent = usdc(BigInt(seat.holdings[symbol]) * BigInt(seat.prices[symbol]) / scale);
      }
    }
  } else {
    tradeKey = null;
    $('trade-body').replaceChildren();
    $('seat-card').replaceChildren();
    if(viewing || personal)return;
    const grid = $('board');
    const cards = new Map([...grid.children].map((card) => [Number(card.dataset.id), card]));
    board.forEach((entry, index) => {
      const card = cards.get(entry.id) || document.createElement('button');
      card.dataset.id = entry.id;
      portrait(card, entry, true);
      if (grid.children[index] !== card) grid.insertBefore(card, grid.children[index] ?? null);
    });
  }
}
function render() {
  if (!state) return;
  tick();
  // A snapshot can change without changing any of this player's egg cards.
  // Leave the grid and keyboard focus alone when only the pool has changed.
  const summaryKey = JSON.stringify([state.room, state.phase, state.summary]);
  if (summaryKey !== poolRevision) {
    renderPool();
    poolRevision = summaryKey;
  }
  const key = JSON.stringify([
    state.room,
    state.mine,
    state.latest,
    state.phase,
    state.solo,
    state.canSkipDay,
    state.canForward,
    state.models,
    state.xHandle,
    state.xEnabled,
    state.identity,
    state.linked,
    state.canPractice,
    state.league,
    state.podium, state.awardNotice,
    location.hash,
    filter,
  ]);
  if (key === revision) return;
  revision = key;
  const { phase, mine, results, solo } = state;
  if ($('social')) renderX($('social'));
  awards(state,()=>run(async()=>accept(await request('retry-trophies'))));
  $('wallet').hidden = false;
  $('wallet').textContent = state.identity
    ? 'Disconnect · ' + short(state.identity.address)
    : !results && !state.linked && state.latest
      ? 'Practice wallet'
      : 'Connect wallet';
  $('league').hidden = !results;
  $('rules').hidden = $('mine').hidden = !!results;
  $('auction-hero').hidden = !!results || clearing;
  $('catalogue').hidden = !!results;
  $('brand').href = results ? '#standings' : '#top';
  // Keep the restart controls above a long standings table after settlement.
  if (results && $('league').previousElementSibling !== $('sandbox')) $('league').before($('sandbox'));
  for (const node of document.querySelectorAll('.season-id')) node.textContent = 'Season ' + state.room.slice(0,6).toUpperCase();
  $('mode').textContent = state.guided ? 'Practice wallet · Simulated SOL · Time paused between moves' :
    'Simulated SOL · ' +
    (state.bots ? 'Includes simulated rivals' : 'Players only') +
    ' · ' +
    (solo ? 'Local rehearsal' : 'Shared rehearsal');
  $('phase').textContent = {
    bidding: 'Bidding closes in',
    closed: 'Auction closed',
  }[phase];
  $('next-day').hidden = !state.canSkipDay;
  $('advance').hidden = !solo || !!results || (state.guided && !mine.length);
  $('rivals').hidden = !state.rivalStats;
  if (state.rivalStats) {
    const { wallets, referred, positions, raises } = state.rivalStats;
    const metrics = [
      ['Simulated rivals', wallets],
      ['Joined by referral', referred],
      ['Bids across eggs', positions],
      ['Raises', raises],
    ];
    $('rivals').replaceChildren(
      ...metrics.map(([label, value]) => {
        const cell = document.createElement('div');
        const caption = document.createElement('span');
        caption.className = 'label';
        caption.textContent = label;
        const amount = document.createElement('strong');
        amount.textContent = value;
        cell.append(caption, amount);
        return cell;
      }),
    );
  }
  $('advance').textContent = 'Close bidding now';
  if (results) {
    if (clearing) setClearing(false);
    $('grid').replaceChildren();
    message('notice');
    renderLeague();
    guide(state, selectEgg, fastForward);
    return;
  }
  document.title = 'The first clutch · Komodo League';
  $('trade-body').replaceChildren();
  $('board').replaceChildren();
  $('seat-card').replaceChildren();
  $('mine').textContent = 'My bids · ' + mine.length;
  $('title').textContent = filter ? 'My bids' : clearing ? 'The first clutch' : 'All eggs';
  if (clearing && $('clearing').hidden) setClearing(true);
  guide(state, selectEgg, fastForward);
  $('all').setAttribute('aria-pressed', String(!filter));
  $('filter').setAttribute('aria-pressed', String(filter));
  let info = mine.length ? 'Bid sealed. Your bids settle automatically when bidding closes.' : '';
  if (state.referred)
    info += ' You joined by referral. Each submission boosts your inviter’s bid by 0.025 SOL.';
  message('notice', info);
  const fees = mine.reduce((n, b) => n + (b.submissions ?? 0), 0);
  $('ledger').textContent =
    !filter || !mine.length
      ? ''
      : ((!state.linked || state.identity) && read({ digest: state.latest })
          ? sol(state.funded - read({ digest: state.latest }).free - fees)
          : 'Balance unavailable') +
        ' in simulated escrow across ' +
        mine.length +
        (mine.length === 1 ? ' egg.' : ' eggs.');
  if (filter && fees) $('ledger').textContent += '  ·  Submission fees ' + sol(fees);
  const gridKey = JSON.stringify([state.room, filter, state.identity?.address, mine.map(b => b.digest)]);
  if (cardRevision === gridKey) return syncBidPanel();
  cardRevision = gridKey;
  const cards = state.eggs.flatMap(({ id, image, name }) => {
    const b = mine.find((x) => x.id === id);
    if (filter && !b) return [];
    const button = document.createElement('button');
    button.className = 'lot';
    button.dataset.egg = id;
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'bid-panel');
    button.innerHTML =
      '<span class="frame"><img loading="lazy" src="' +
      image +
      '" alt=""><span class="number">' +
      lot(id) +
      '</span></span><span class="row"><span class="name">' +
      name +
      '</span><span class="go" aria-hidden="true">↗</span></span><small>' +
      status(b) +
      '</small>';

    button.onclick = () => selectEgg(id);
    return [button];
  });
  $('grid').replaceChildren(...cards);
  syncBidPanel();
  syncClearing();
  if (!cards.length) {
    $('grid').innerHTML =
      '<p>No bids in this auction. <button id="browse" class="inline">Browse the eggs</button></p>';
    $('browse').onclick = () => showMine(false);
  }
}
function display(title, content, egg) {
  $('panel').innerHTML =
    (egg ? '<img class="feature" src="' + egg.image + '" alt="">' : '') +
    '<div class="copy"><span class="label">' +
    (egg ? lot(egg.id) + ' · Season ' + state.room.slice(0,6).toUpperCase() : 'Komodo League') +
    '</span><h2 id="dialogTitle">' +
    title +
    '</h2>' +
    content +
    '</div>';
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function tokenAmount(value, symbol) {
  const decimals = symbol === 'SOL' ? 9 : symbol === 'USDC' ? 6 : 7;
  const raw = String(value).padStart(decimals + 1, '0');
  return raw.slice(0, -decimals) + ('.' + raw.slice(-decimals)).replace(/\.?0+$/, '') + ' ' + symbol;
}
function tradePanel(egg) {
  const seat = state.mine.find((b) => b.id === egg.id);
  const symbols = Object.keys(seat.holdings);
  const spendable = symbol => symbol==='USDC' && seat.desk ? seat.desk.spot : seat.holdings[symbol];
  const detail = seat.canTrade
    ? '<p>Your selected coins are locked for the season. Jupiter trades against simulated Orca pools.</p>' +
      (seat.pairs ? '<p>Only screened pairs appear here. To switch between two other coins, trade through SOL or USDC.</p>' : '') +
      '<label for="from">Spend</label><div class="field"><select id="from"></select><input id="quantity" inputmode="decimal" autocomplete="off" aria-label="Amount to trade" placeholder="0.00"><button id="max" class="inline">Max</button></div>' +
      '<label for="to">Receive</label><div class="field"><select id="to"></select></div>' +
      '<div id="estimate"  aria-live="polite"></div><button id="swap" class="submit">Preview swap</button>'
    : '<p>Trading is closed or unavailable in this rehearsal. Your simulated funds are held in this egg’s vault.</p>';
  $('trade-body').innerHTML =
    '<span class="label">Vault balances</span>' +
    '<div class="winning-seat">' +
    symbols.map(s => row(tokenAmount(seat.holdings[s], s), '<span data-position="' + s + '"></span>')).join('') +
    '</div>' +
    (seat.desk ? '<div class="margin-summary">' + row('Realized perpetual P&amp;L',usdc(seat.desk.realized)) +
      (seat.desk.position ? row('Reserved margin',usdc(seat.desk.position.margin)) +
      row('Open P&amp;L','<span id="live-net"></span>') : '') + '</div>' : '') +
    '<p id="fill" role="status"></p>' +
    '<div id="spot-ticket">' + (seat.desk ? '<small>Available for spot · '+tokenAmount(seat.desk.spot,'USDC')+'</small>' : '') + detail + '</div>' +
    '<details><summary>Seat details</summary><p>A temporary local signer executes trades for your winning wallet. Withdrawals unlock after 30 simulated days.</p><code id="seat-address"></code></details>' +
    '<button class="inline" id="receipt">View auction receipt ↗</button>';
  $('receipt').onclick = () => showLot(egg.id);
  $('seat-address').textContent = seat.vault;

  if (!seat.canTrade) return;
  const side = $('from'),
    destination = $('to'),
    input = $('quantity'),
    button = $('swap'),
    estimate = $('estimate');
  let preview;
  function reset() {
    preview = null;
    estimate.textContent = '';
    button.textContent = 'Preview swap';
  }
  for (const symbol of symbols) side.add(new Option(symbol, symbol));
  destination.onchange = reset;
  side.onchange = () => {
    destination.replaceChildren(...(seat.pairs?.[side.value] ?? symbols.filter(s => s !== side.value)).map(s => new Option(s, s)));
    input.value = '';
    reset();
  };
  side.onchange();
  input.oninput = reset;
  $('max').onclick = () => {
    input.value = tokenAmount(spendable(side.value), side.value).split(' ')[0];
    reset();
  };
  button.onclick = () =>
    run(async () => {
      const digits = side.value === 'SOL' ? 9 : side.value === 'USDC' ? 6 : 7;
      const match = /^(\d{1,10})(?:[.,](\d+))?$/.exec(input.value.trim());
      const amount =
        match && (match[2] || '').length <= digits
          ? BigInt(match[1] + (match[2] || '').padEnd(digits, '0'))
          : 0n;
      if (!amount || amount > BigInt(spendable(side.value))) {
        reset();
        estimate.textContent = 'Enter a positive amount within this seat’s balance.';
        return;
      }
      const out = destination.value;
      const confirm = preview && preview.side === side.value && preview.to === out && preview.amount === String(amount);
      button.disabled = side.disabled = destination.disabled = input.disabled = $('max').disabled = true;
      try {
        if (confirm) {
          const data = await request('swap', { id: egg.id, key: preview.key });
          accept(data);
          const after = data.mine.find((b) => b.id === egg.id);
          const spent = BigInt(seat.holdings[side.value]) - BigInt(after.holdings[side.value]);
          const received = BigInt(after.holdings[out]) - BigInt(seat.holdings[out]);
          if (button.isConnected) {
            render();
            if ($('fill'))
              $('fill').textContent =
                'Swapped ' + tokenAmount(spent, side.value) + ' for ' + tokenAmount(received, out) + '.';
          }
        } else {
          const data = await request('quote', { id: egg.id, amount: String(amount), side: side.value, to: out });
          preview = data.preview;
          estimate.innerHTML =
            row('Jupiter route', preview.route) +
            row('Estimated receipt', tokenAmount(preview.received, out)) +
            row('Minimum receipt', tokenAmount(preview.minimum, out)) +
            '<p>2% impact limit · 1% slippage limit after this quote · Valid for 30 seconds</p>';
          button.textContent = 'Confirm simulated swap';
        }
      } catch (error) {
        reset();
        estimate.textContent = error.message;
      } finally {
        button.disabled = side.disabled = destination.disabled = input.disabled = false;
        if (button.isConnected) $('max').disabled = false;
      }
    });
}

function showLot(id) {
  const egg = state.eggs[id],
    b = state.mine.find((b) => b.id === id);
  const result = state.results?.[id];
  let content = '<p>' + status(b, result) + bidderCount(result) + '</p>';
  if (result?.winner) {
    content +=
      '<div class="winning-seat"><div class="row"><strong>Winning wallet</strong><button id="copy-wallet" class="inline">Copy</button></div><code id="address"></code>' +
      (result.xHandle
        ? '<a class="inline" target="_blank" rel="noopener noreferrer" id="profile"></a>'
        : '') +
      row('Starting balance', sol(result.trading)) +
      (b?.vault ? '<button id="open-seat" class="submit">' +
        (state.league.preparing ? 'Choose coins' : 'Open trading vault') + '</button>' : '') +
      '</div>';
  }
  if (b?.outcome) {
    content += '<h3>Your bid</h3>';
    content +=
      row('Your maximum', sol(b.max)) +
      (b.submissions ? row('Submission fees × ' + b.submissions, sol(b.submissions)) : '') +
      (b.credits
        ? row('Referral boosts', sol(b.credits / 4)) + row('Effective bid', sol(b.max + b.credits / 4))
        : '') +
      (b.credits && b.outcome === 'lost' ? row('Boosts to prize pool', sol(b.credits / 4)) : '') +
      (b.outcome === 'won' && 'runnerUp' in b
        ? row('Runner-up bid', b.runnerUp === null ? 'None' : sol(b.runnerUp))
        : '') +
      row('Seat fee', sol(b.price)) +
      (state.splitHostFee && b.outcome === 'won'
        ? row('Host and prize pool', sol(b.price / 2) + ' each')
        : '') +
      (result?.winner ? '' : row('Starting balance', sol(b.trading))) +
      row('Back to you', sol(b.returned));
    if (b.trading)
      content +=
        '<p>This balance is reserved for ' +
        egg.name +
        '’s competition seat. Withdrawals unlock after 30 simulated days.</p>';
  }
  if (b?.outcome === 'won')
    content +=
      '<a id="share" class="submit" target="_blank" rel="noopener noreferrer">Draft a post on X ↗</a>';
  display(egg.name, content, egg);
  if (result?.awarded && state.models && !state.league.preparing) {
    const view = document.createElement('button');
    view.className = 'submit';
    view.id = 'view-model';
    view.textContent = 'View ' + egg.name + ' in 3D';
    view.onclick = () => {
      modal.close();
      showModel(state.league.board.find((row) => row.id === id), visibleSeat !== undefined);
      $('creature').scrollIntoView({ block: 'start' });
      $('creature').querySelector('canvas')?.focus({ preventScroll: true });
    };
    $('panel').querySelector('.copy h2').after(view);
  }
  if (result?.winner) {
    $('address').textContent = result.winner;
    $('copy-wallet').onclick = async (event) => {
      const button = event.currentTarget;
      try {
        await navigator.clipboard.writeText(result.winner);
        button.textContent = 'Copied';
      } catch {
        button.textContent = 'Select address below';
      }
    };
    if (result.xHandle) {
      $('profile').href = 'https://x.com/' + encodeURIComponent(result.xHandle);
      $('profile').textContent = '@' + result.xHandle + ' ↗';
    }
  }
  if ($('open-seat')) $('open-seat').onclick = () => navigate(egg.id);
  if ($('share')) {
    const text =
      'I won ' +
      egg.name +
      ' in the Komodo League auction rehearsal! My simulated starting balance is ' +
      sol(b.trading) +
      '.';
    $('share').href = 'https://x.com/intent/tweet?text=' + encodeURIComponent(text);
  }
}

const bidPanel = $('bid-panel');
const narrowCatalogue = window.matchMedia?.('(max-width: 890px)');
const bidDrafts = new Map();
let selectedEgg, panelRevision, cardRevision, lastSeal;

function selectedCard() {
  return $('grid').querySelector('[data-egg="' + selectedEgg + '"]');
}

function placeBidPanel() {
  const card = selectedCard();
  if (!card) return;
  if (!clearing && narrowCatalogue?.matches) {
    // Continue the selected card below its two-column row, even in My bids.
    const cards = [...$('grid').querySelectorAll('.lot')];
    const index = cards.indexOf(card);
    const end = cards[index + 1 - index % 2] ?? card;
    if (end.nextElementSibling !== bidPanel) end.after(bidPanel);
  } else if (bidPanel.parentNode !== $('auction-layout')) {
    $('auction-layout').append(bidPanel);
  }
}
narrowCatalogue?.addEventListener('change', placeBidPanel);

function closeBidPanel(focus = false) {
  const card = selectedCard();
  card?.setAttribute('aria-expanded', 'false');
  bidPanel.hidden = true;
  $('auction-layout').classList.remove('selecting');
  $('auction-layout').append(bidPanel);
  $('bid-details').replaceChildren();
  selectedEgg = panelRevision = lastSeal = undefined;
  syncClearing(true);
  if (focus) (clearing ? $('nest-canvas') : card)?.focus();
}
$('close-bid').onclick = () => closeBidPanel(true);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !modal.open && !bidPanel.hidden) closeBidPanel(true);
});

function selectEgg(id) {
  if (id === selectedEgg) return closeBidPanel(true);
  selectedCard()?.setAttribute('aria-expanded', 'false');
  selectedEgg = id;
  lastSeal = undefined;
  syncBidPanel();
  syncClearing();
  bidPanel.scrollTop = 0;
  $('bid-title').focus({ preventScroll: true });
  if (clearing) {
    if (narrowCatalogue?.matches) bidPanel.scrollIntoView({block:'nearest'});
    return;
  }
  if (narrowCatalogue?.matches) bidPanel.scrollIntoView({ block: 'start' });
  else {
    selectedCard().scrollIntoView({ block: 'nearest' });
    if (bidPanel.getBoundingClientRect().bottom > window.innerHeight)
      bidPanel.scrollIntoView({ block: 'nearest' });
  }
}

function syncBidPanel() {
  if (selectedEgg === undefined) return;
  const card = selectedCard();
  if (!card) return closeBidPanel();
  card.setAttribute('aria-expanded', 'true');
  placeBidPanel();
  const egg = state.eggs[selectedEgg];
  const bid = state.mine.find(b => b.id === selectedEgg);
  const key = JSON.stringify([selectedEgg, state.latest, state.linked, state.identity, state.xHandle, bid?.digest]);
  if (key !== panelRevision) {
    const [gender, story] = profiles[egg.name];
    $('auction-layout').classList.add('selecting');
    $('bid-egg').src = egg.image;
    $('bid-lot').textContent = lot(egg.id) + ' · ' + gender;
    $('bid-title').textContent = egg.name;
    $('egg-story').textContent = story;
    bidPanel.hidden = false;
    panelRevision = key;
    renderBidForm(egg, bid);
  }
  // A referral can arrive while the player is typing. Never reset the input.
  if ($('bid-boost')) {
    const bonus = bid.credits / 4;
    $('bid-boost').textContent = '+' + sol(bonus);
    $('bid-effective').textContent = sol(read(bid).ticks + bonus);
  }
}

function renderBidForm(egg, bid) {
  const id = egg.id;
  const host = $('bid-details');
  const old = read(bid);
  const wallet = state.latest ? read({ digest: state.latest }) : { free: state.funded };
  if (state.linked && !state.identity) {
    host.innerHTML = '<p>Reconnect your bidding wallet to manage this egg.</p><button id="reconnect-bid" class="submit">Connect wallet</button>';
    $('reconnect-bid').onclick = () => {
      if ($('wallet-panel').hidden) $('wallet').click();
      $('wallet').focus();
    };
    return;
  }
  if (!wallet || (bid && !old)) {
    host.innerHTML = '<p>Return to the original browser to bid. Your existing bids settle automatically.</p>';
    return;
  }
  const fee = state.feeTicks ?? 0;
  const previous = old?.ticks ?? 0;
  const limit = wallet.free - fee + previous;
  const min = previous + 1;
  const sealed = bid && lastSeal === bid.digest;
  host.innerHTML =
    (sealed ? '<div id="bid-success" role="status" tabindex="-1">Bid sealed · ' + sol(previous) + ' on ' + egg.name + '</div>' : '') +
    (old ? '<div class="sealed-amounts">' +
      row('Your sealed maximum', sol(previous)) +
      (bid.credits != null ? row('Referral boosts', '<span id="bid-boost"></span>') +
        row('Effective bid', '<span id="bid-effective"></span>') : '') + '</div>' : '') +
    row('Available to bid and pay fees', sol(wallet.free)) +
    (limit < min ? '<p>Insufficient balance for another submission.</p>' :
      '<form id="bid"><label for="amount">' + (old ? 'New maximum bid' : 'Your maximum bid') + '</label>' +
      '<div class="field"><button type="button" id="less" aria-label="Decrease by 0.1 SOL">−</button>' +
      '<input id="amount" inputmode="decimal" autocomplete="off" required aria-describedby="warning">' +
      '<strong>SOL</strong><button type="button" id="more" aria-label="Increase by 0.1 SOL">+</button></div>' +
      '<div id="warning" role="alert"></div><div id="estimate"></div>' +
      '<button class="submit" id="review-bid">Review ' + (old ? 'raise' : 'bid') + '</button>' +
      '<p class="bid-note">Simulated SOL · ' + (fee ? 'The 0.1 SOL fee applies even if you lose.' : 'Losing bids are refunded.') +
      '</p></form>');
  if (state.guided && sealed) {
    const close=document.createElement('button');
    close.textContent='Close bidding and see results';
    close.className='submit';
    close.onclick=()=>$('advance').click();
    $('bid-success').after(close);
    $('bid-success').scrollIntoView({block:'center'});
  }
  inviteLink(bid, egg);
  if (sealed && state.mine.length === 1) {
    const invite = document.createElement('div');
    invite.id = 'invite';
    host.append(invite);
    renderX(invite);
  }
  if (sealed) {
    bidPanel.scrollTop = 0;
    $('bid-success').focus({ preventScroll: true });
    $('bid-success').scrollIntoView({ block: 'nearest' });
  }
  if (limit < min) return;
  const field = $('amount');
  field.value = bidDrafts.get(id) ?? (state.guided && !old && limit>=500 ? '50.0' : (min / 10).toFixed(1));
  function validate() {
    const ticks = parseTicks(field.value, limit);
    const ok = ticks !== null && ticks >= min;
    $('review-bid').disabled = !ok;
    field.setAttribute('aria-invalid', String(!ok));
    $('less').disabled = ok && ticks === min;
    $('more').disabled = ok && ticks === limit;
    $('warning').textContent = ok ? '' : 'Use 0.1 SOL steps from ' + sol(min) + ' to ' + sol(limit) + '.';
    $('estimate').innerHTML = ok
      ? row(old ? 'Additional escrow' : 'To escrow', sol(ticks - previous)) +
        (fee ? row('Submission fee', sol(fee)) + row('Total due now', sol(ticks - previous + fee)) : '') +
        row('Minimum to trade if you win', sol(Math.min(ticks, 10))) +
        row('Seat fee cap before boosts', sol(Math.max(0, ticks - 10)))
      : '';
    return ok ? ticks : null;
  }
  field.oninput = () => {
    bidDrafts.set(id, field.value);
    validate();
  };
  for (const [key, step] of [['less', -1], ['more', 1]]) {
    $(key).onclick = () => {
      const next = (parseTicks(field.value, limit) ?? min) + step;
      field.value = (Math.min(limit, Math.max(min, next)) / 10).toFixed(1);
      field.oninput();
    };
  }
  $('bid').onsubmit = event => {
    event.preventDefault();
    const ticks = validate();
    if (ticks === null || busy) return;
    const due = ticks - previous + fee;
    display('Seal ' + (old ? 'raise' : 'bid') + ' for ' + egg.name + '?',
      row(lot(id) + ' · Maximum bid', sol(ticks)) +
      (old ? row('Additional escrow', sol(ticks - previous)) : '') +
      (fee ? row('Submission fee', sol(fee)) : '') +
      row('Total due now', sol(due)) + row('Remaining balance', sol(wallet.free - due)) +
      '<p>Your maximum stays locked until settlement. You can raise it but cannot lower or withdraw it.' +
      (fee ? ' You pay the fee even if you lose.' : '') + '</p>' +
      '<p>' + (state.identity ? 'Wallet ' + short(state.identity.address) : 'Practice wallet in this browser') +
      ' · Simulated SOL. Winning wallets and starting balances become public after settlement.</p>' +
      '<button class="submit" id="seal">Seal ' + sol(ticks) + ' bid</button>' +
      '<button class="inline" id="edit-bid">Edit amount</button>');
    $('edit-bid').onclick = () => { modal.close(); field.focus(); };
    $('seal').onclick = () => run(async () => {
      const button = $('seal');
      button.disabled = true;
      $('edit-bid').disabled = true;
      button.textContent = 'Sealing…';
      const proof = await seal(state, id, ticks, read);
      remember(proof.record);
      accept(await request('bid', proof.request));
      bidDrafts.delete(id);
      lastSeal = proof.record.digest;
      modal.close();
    });
  };
  validate();
}
$('dismiss').onclick = () => modal.close();
$('mine').onclick = $('filter').onclick = () => showMine(true);
$('all').onclick = () => showMine(false);
$('rules').onclick = () =>
  display(
    'How bidding works',
    '<p>Each egg awards one seat. Bid on several eggs to compete with separate balances. All SOL is simulated.</p>' +
      '<p><strong>Seal your maximum.</strong> Use 0.1 SOL steps. Your device proves each increase fits your available balance. Only the increase goes into escrow.</p>' +
      (state?.feeTicks
        ? '<p><strong>Submission fee.</strong> Every accepted bid and raise costs 0.1 SOL extra. Half goes to the top three traders, split 70% / 25% / 5%. Direct bids send the other half to the developer.</p><p><strong>Referral links.</strong> Each egg you bid on has its own link. Each submission by a new player who joins through that link sends 0.025 SOL to the developer and adds 0.025 SOL to your bid before ranking. Losing boosts go to the prize pool. Your own submission fees are returned only if the auction is cancelled.</p>'
        : '') +
      '<p><strong>Daily prize pool.</strong> Once a day, see what the top three would share if bidding closed then. The total includes half of seat fees and losing boosts across all eggs. On quiet days, changes may give clues about other bids.</p>' +
      '<p><strong>Daily escrow.</strong> The total includes all eggs. It updates only after at least three wallets have bid or raised since the last update. Standings stay hidden.</p>' +
      '<p><strong>Settlement.</strong> Bids open automatically after closing. The earliest bid to reach its final boosted amount wins ties. Losing bidders recover their own maximum. Everyone sees the total, bidder counts, winning wallets and starting balances. Winners see the runner-up bid. Connecting X is optional and displays your handle only on eggs you win.</p>' +
      '<p><strong>Local test.</strong> The operator controls the decryption key and could read bids early. Keep browser storage to make further bids.</p>' +
      '<p><strong>Win a seat.</strong> Pay the next highest bid plus 0.1 SOL, or 0.1 SOL if alone. We cap the fee so you keep at least 1 SOL to trade, or your entire bid if smaller.</p>' +
      (state?.splitHostFee
        ? '<p>The host and prize pool split the seat fee equally. A lower runner-up bid leaves you more to trade.</p>'
        : '') +
      row('Winning bid', '10 SOL') +
      row('Runner-up', '6 SOL') +
      row('Seat fee', '6.1 SOL') +
      (state?.splitHostFee ? row('Host and prize pool', '3.05 SOL each') : '') +
      row('Trading balance', '3.9 SOL') +
      '<p><strong>Choose your coins.</strong> All winners have three days after bidding closes to save a portfolio per egg. That’s three minutes here. New seasons allow up to 30 coins per egg, including SOL and USDC. At hatch, each list locks for the full 30 trading days.</p>' +
      '<p><strong>Vote on leverage.</strong> Each winning egg can vote for 2×, 5×, 10×, 25× or 50× in the first two days of selection. The lower median sets the cap. No votes means 10×. Votes can change until the reveal. This cap applies to simulated perpetuals. Automated rules use spot trades.</p>' +
      '<p>To try a shared auction on this Mac, open this page’s full URL in another browser profile. Shared auctions follow the timer.</p>',
  );
$('reveal').onclick = () => {
  display('Reveal the leverage cap?', '<p>End voting for all eggs in this solo rehearsal. Uncast votes count as abstentions. You’ll have one more minute to finish your portfolio.</p>' +
    '<button id="confirm-reveal" class="submit">Close voting and reveal</button>');
  $('confirm-reveal').onclick = () => run(async () => {
    $('confirm-reveal').disabled = true;
    accept(await request('reveal'));
    modal.close();
    $('referendum').scrollIntoView({ block: 'center' });
  });
};
$('hatch').onclick = () => {
  if (state.guided && $('builder')?.dataset.dirty === 'true') {
    $('plan-status').textContent='Save or reset your changes before hatching.';
    $('plan-status').scrollIntoView({block:'center'});
    return;
  }
  display('Hatch all eggs?', '<p>Skip the remaining preparation time for this solo rehearsal. Only saved allocations will be used. Coin selection cannot change once trading begins.</p>' +
    '<button id="confirm-hatch" class="submit">Lock portfolios and hatch</button>');
  $('confirm-hatch').onclick = () => run(async () => {
    $('confirm-hatch').disabled = true;
    accept(await request('hatch'));
    if(state.guided && seats().length) {
      history.replaceState(null,'','#habitat-'+seats()[0].id);
      $('creature').classList.add('hatching');
      setTimeout(()=>$('creature').classList.remove('hatching'),2000);
    }
    modal.close();
    window.scrollTo(0, 0);
  });
};
$('next-day').onclick = () =>
  run(async () => {
    const button = $('next-day');
    button.disabled = true;
    button.textContent = 'Advancing…';
    try {
      accept(await request('day'));
    } finally {
      button.disabled = false;
      button.textContent = 'Next day';
    }
  });
$('advance').onclick = () => {
  display(
    'Close bidding now?',
    state.canSkipDay !== undefined && state.bots
      ? '<p>Fast-forward through all remaining rival bids and settle every egg. This can take around 15 seconds.</p>'
      : '<p>This ends bidding on all 30 eggs and settles every seat.</p>',
  );
  const button = document.createElement('button');
  button.className = 'submit';
  button.textContent = 'Close and settle';
  button.onclick = () =>
    run(async () => {
      button.disabled = true;
      button.textContent = 'Verifying bids and settling…';
      accept(await request('advance'));
      if(state.guided && state.canPractice) accept(await request('practice'));
      modal.close();
    });
  $('panel').querySelector('.copy').append(button);
};
setInterval(tick, 1000);
setInterval(() => {
  if (!document.hidden && !state?.guided && (!state?.results || state.identity || state.league?.hour < 720)) refresh();
}, 3000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
const params = new URLSearchParams(location.search);
let clearing = ['/demo','/clearing'].includes(location.pathname);
let nest, loadVersion=0;
const catalogueParent = $('catalogue').parentNode;
const sceneWrap = document.createElement('div');
sceneWrap.id = 'nest-wrap';
sceneWrap.className = 'wrap';
$('auction-hero').before(sceneWrap);

function clearScene() {
  loadVersion++;
  nest?.dispose();
  nest=undefined;
}
async function openScene(cpu=false) {
  clearScene();
  const version=loadVersion;
  $('nest-canvas').replaceWith($('nest-canvas').cloneNode(false));
  $('nest-message').hidden=false;
  $('nest-home').hidden=$('nest-recovery').hidden=$('nest-hint').hidden=true;
  $('nest-mode').textContent='';
  $('nest-clock').textContent=$('timer').textContent;
  $('nest-status').textContent='Preparing the clearing…';
  function failed(reason) {
    if(version!==loadVersion)return;
    $('nest-message').hidden=$('nest-recovery').hidden=false;
    $('nest-cpu').hidden=cpu;
    $('nest-status').textContent=reason;
    $('nest-mode').textContent='3D unavailable';
    $('catalogue').classList.add('nest-unavailable');
  }
  try {
    const {mount}=await import('./build/clearing.mjs');
    if(version!==loadVersion)return;
    const view=await mount({eggs:state.eggs,seed:state.room,choose:selectEgg,failed,cpu});
    if(version!==loadVersion)return view.dispose();
    nest=view;
    $('catalogue').classList.remove('nest-unavailable');
    $('nest-mode').textContent=cpu?'CPU':'WebGL 2';
    $('nest-message').hidden=true;
    syncClearing();
  } catch(error){failed(error.message);}
}
function setClearing(enabled) {
  clearing=enabled;
  $('clearing').hidden=!enabled;
  $('nest-intro').hidden=!enabled||selectedEgg!==undefined;
  $('grid').hidden=enabled;
  $('auction-hero').hidden=enabled||!!state.results;
  $('change-view').textContent=enabled?'Catalogue':'3D clearing ↗';
  $('new').href=enabled?'/clearing':'/';
  $('empty').href=enabled?'/clearing?players=only':'/?players=only';
  $('catalogue').classList.toggle('in-clearing',enabled);
  if(enabled){
    sceneWrap.append($('catalogue'));
    openScene();
  }else{
    clearScene();
    catalogueParent.querySelector('footer').before($('catalogue'));
  }
  if(!state.results) {
    if (state.guided) $('new').href='/demo';
    history.replaceState(null,'',(enabled?'/clearing':'/')+'?season='+state.room);
    $('title').textContent=filter?'My bids':enabled?'The first clutch':'All eggs';
    placeBidPanel();
    syncClearing();
  }
}
function syncClearing(reset=false) {
  if(!clearing||!state||state.results)return;
  const ids=state.eggs.filter(egg=>!filter||state.mine.some(b=>b.id===egg.id)).map(e=>e.id);
  $('nest-intro').hidden=selectedEgg!==undefined;
  $('nest-home').hidden=selectedEgg===undefined;
  const list=$('nest-list');
  list.replaceChildren(new Option(ids.length?'Find an egg':'No bids yet',''),
    ...ids.map(id=>new Option(lot(id)+' · '+state.eggs[id].name+
      (state.mine.some(b=>b.id===id)?' · Sealed':''),String(id))));
  list.value=selectedEgg===undefined?'':String(selectedEgg);
  $('nest-prev').disabled=$('nest-next').disabled=list.disabled=!ids.length;
  $('nest-instructions').textContent=ids.length?'Select an egg to bid':'No bids yet · Choose All 30 to browse';
  for (const [button,step] of [['nest-prev',-1],['nest-next',1]]) {
    $(button).onclick=()=>{
      const i=selectedEgg===undefined?(step>0?-1:0):ids.indexOf(selectedEgg);
      const other=ids[(i+step+ids.length)%ids.length];
      if(other!==selectedEgg)selectEgg(other);
    };
  }
  nest?.update(selectedEgg,ids,reset);
}
$('nest-list').onchange=e=>e.target.value===''?closeBidPanel():selectEgg(Number(e.target.value));
$('nest-home').onclick=()=>closeBidPanel(true);
$('nest-retry').onclick=()=>openScene();
$('nest-cpu').onclick=()=>openScene(true);
$('change-view').onclick=$('nest-flat').onclick=()=>{
  if(!state||state.results)return;
  setClearing(!clearing);
  $('catalogue').scrollIntoView();
};

// A fresh page gives each auction its own URL and leaves the previous room
// in browser history. Background refreshes cannot swallow the navigation.
start(params.get('season') ?? params.get('room'), params.get('players') !== 'only', params.get('x'), params.get('ref'));
