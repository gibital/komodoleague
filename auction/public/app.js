import { recordFor, attachBirth, enableSound } from './birth.mjs';
import { awards, trace, percent as returnLabel } from './awards.mjs';
import { dataCredit } from './markets.mjs';
import { guide, surpriseEgg } from './guide.mjs';
import { available, bindPair, displayUnits, pairButtons, units } from './trade-pair.mjs';
import { desk } from './desk.mjs';
import { showPortfolio, clearDrafts, portfolioIntent, hasEdits } from './portfolio.mjs';
import { renderVote, reviewVote, singleReview } from './referendum.mjs';
import { walletPicker, providerFor } from './wallet-picker.mjs';
import { watchProviders } from './wallet.mjs';
import { profiles } from './egg-profiles.mjs';
import { bidPresets, parseTicks, seal } from './seal.mjs';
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
  // Existing local servers can still return the original, untagged 404.
  if (response.status === 404 && (data.code === 'SEASON_UNAVAILABLE' ||
      (!data.code && data.error?.includes('auction has expired')))) endSession();
  if (!response.ok) throw Error(data.error || 'Please refresh.');
  if (data.sameCatalog && state?.room === data.room) data.catalog = state.catalog;
  return data;
}
function endSession() {
  if (!$('expired').hidden) return;
  clearScene();
  watchLeague(false);
  showModel(null);
  picker.close();
  modal.close();
  $('season-details').close();
  $('birth-card').close();
  unsubscribe?.();
  document.querySelector('body > header').hidden = $('top').hidden = true;
  document.body.classList.remove('in-nest');
  $('expired').hidden = false;
  $('restart').href = state?.guided || !state ? '/demo' : $('new').href;
  document.title = 'Season ended · Komodo League';
  finishLaunch();
  $('expired-title').focus();
}
function accept(data) {
  if (!data.reader || (data.results && !data.league))
    throw Error('This tab is connected to an older rehearsal. Open the updated auction server.');
  const changed = state && state.phase !== data.phase;
  const signedOut = state?.identity && state.identity.address !== data.identity?.address;
  if (state?.league?.preparing && !data.league?.preparing) {
    clearDrafts();
    if (state.room === data.room && !signedOut && data.models && data.league?.hour === 0) {
      const owned = data.mine.filter(s => s.vault && s.holdings);
      const focus = owned.find(s => location.hash === '#vault-' + s.id) ?? owned[0];
      if (focus && location.hash !== '#standings') history.replaceState(null,'','#habitat-'+focus.id);
    }
  }
  if (signedOut || state?.room !== data.room) {
    clearDrafts();
    unsubscribe?.();
    unsubscribe = undefined;
    walletAccount = undefined;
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
  if (state?.room !== data.room) $('season-details').close();
  if (changed || signedOut || state?.room !== data.room) {
    $('birth-card').close();
    picker.close();
    modal.close();
    $('panel').replaceChildren();
  }
  const finishing = data.podium && !state?.podium;
  const restored = !state?.identity || signedOut;
  state = data;
  if (restored) restoreWatch();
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
  if (busy || !$('expired').hidden) return;
  busy = true;
  try {
    await task();
    message('error');
    render();
  } catch (e) {
    if (!$('expired').hidden) return;
    message('error', e.message);
    if (modal.open) modal.close();
    $('error').scrollIntoView({ block: 'center' });
  } finally {
    busy = false;
  }
}
const seasonPanel = $('season-panel');
function showSeasons(open) {
  seasonPanel.hidden = !open;
  $('seasons').setAttribute('aria-expanded', String(open));
}
$('seasons').onclick = async () => {
  showSeasons(seasonPanel.hidden);
  if (seasonPanel.hidden) return;
  const list = $('season-list');
  list.textContent = 'Checking your seasons…';
  try {
    const {seasons} = await request('seasons');
    list.replaceChildren(...seasons.map(s => {
      const link = document.createElement('a');
      link.href = '/?season=' + s.id;
      const name = document.createElement('strong');
      name.textContent = 'Season ' + s.id.slice(0,6).toUpperCase();
      const phase = document.createElement('span');
      phase.textContent = s.phase;
      link.append(name, s.format, phase);
      if (s.id === state.room) link.setAttribute('aria-current','page');
      return link;
    }));
    if (!seasons.length) list.textContent = 'No saved seasons in this browser.';
  } catch (error) { list.textContent = error.message; }
};
seasonPanel.addEventListener('keydown', event => {
  if (event.key === 'Escape') { showSeasons(false); $('seasons').focus(); }
});
function start(room, bots = true, authResult, ref) {
  return run(async () => {
    const data = await request(room ? 'join' : 'create', { room, bots, ref, format:room ? undefined : params.get('format') ?? undefined,
      signed: !room && params.get('wallet') === 'sign' ? true : undefined, guided: location.pathname === '/demo' });
    if (!room && data.guided) clearing = true;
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
const refresh = () => state && !picker.open() && run(async () => accept(await request('state')));
function tick() {
  if (!state || !$('expired').hidden) return;
  $('vote-prefix').hidden = !!state.guided;
  if (state.guided) {
    for(const id of ['timer','nest-clock','hatch-clock'])$(id).textContent='Paused';
    $('vote-clock').textContent='Open until reveal';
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
  $('timer').textContent = (left >= 3600 ? [Math.floor(left / 3600), Math.floor(left / 60) % 60, left % 60] : [Math.floor(left / 60), left % 60])
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
  $('nest-clock').textContent = $('timer').textContent;
  if (!left) {
    $('timer').textContent = 'Settling…';
    refresh();
  }
}
function showMine(mine) {
  $('egg-query').value = '';
  filter = mine;
  render();
  searchEggs();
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
const overview = $('season-details');
const guideDock = $('guide-next').parentElement;
$('season-stats').before($('next-day'), $('advance'));
$('season-open').onclick = () => overview.showModal();
$('season-close').onclick = () => overview.close();
$('season-rules').onclick = () => {
  overview.close();
  $('rules').click();
};

function placeAuctionActions() {
  const inNest = clearing && !state.results;
  document.body.classList.toggle('in-nest', inNest);
  const destination = !inNest ? guideDock : $('bid-success') ? $('bid-action') : $('nest-action');
  if ($('guide-next').parentElement !== destination) destination.append($('guide-next'));
  $('guide-next').hidden = !state.guided;
  if (inNest && $('advance').parentElement !== $('nest-action')) {
    $('nest-action').append($('advance'));
    $('sandbox').querySelector('.tools').prepend($('next-day'));
  } else if (!inNest && $('advance').parentElement !== $('season-stats').parentElement) {
    $('season-stats').before($('next-day'), $('advance'));
  }
}

function renderPool() {
  const { summary, phase } = state;
  const settled = phase === 'closed';
  $('prizes').hidden = !state.feeTicks;
  if (state.feeTicks) {
    const prize = settled
      ? state.economics.prizeUnits
      : summary.prizeAsOf == null ? null : summary.prizeUnits;
    const prizeSol = units => state.format
      ? (units / 1000).toLocaleString('en-US',{maximumFractionDigits:9}) + ' test SOL'
      : sol(units);
    $('jackpot').textContent = prize == null ? 'Pending' : prizeSol(prize / 4);
    $('season-pool').textContent = $('jackpot').textContent;
    $('shares').textContent = [70, 25, 5]
      .map(
        (share, i) =>
          ['1st', '2nd', '3rd'][i] + ' · ' + (prize == null ? share + '%' : prizeSol((prize * share) / 400)),
      )
      .join('   /   ');
    if (state.canceled) {
      $('prizeNote').textContent = 'All submission fees refunded.';
    } else if (settled) {
      const { submissions, developerUnits, seatPrizeUnits, losingBoostUnits } = state.economics;
      const sources = [prizeSol(submissions / 2) + ' from ' + submissions + ' submissions'];
      if (state.splitHostFee) sources.push(prizeSol(seatPrizeUnits / 4) + ' from half of seat fees');
      sources.push(prizeSol((losingBoostUnits ?? prize - submissions * 2) / 4) + ' from losing boosts');
      $('prizeNote').textContent =
        sources.join(' · ') + '. Separate developer fees total ' + prizeSol(developerUnits / 4) + '.';
    } else {
      const stamp = prize == null ? (state.format ? 'Next snapshot pending' : 'Updates daily') : 'If bidding closed at ' +
        new Date(summary.prizeAsOf * 1000).toLocaleTimeString('en-GB', {
          hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
        }) + ' UTC';
      $('prizeNote').textContent =
        (summary.prizeUnavailable ? 'Prize update unavailable. ' : '') +
        stamp + ' · Includes ' + prizeSol(0.5) + ' per bid or raise, half of seat fees and losing boosts. ' +
        'The total can change until bidding closes.';
    }
  }
  $('season-open').querySelector('.label').textContent = state.feeTicks ? 'Prize pool' : 'Season';
  if (!state.feeTicks) $('season-pool').textContent = 'Practice';
}
function inviteLink(bid, egg) {
  if (!bid?.invite || state.guided) return;
  const box = document.createElement('details');
  box.className = 'referral';
  const title = document.createElement('summary');
  title.textContent = 'Share referral link';
  const desc = document.createElement('p');
  desc.textContent =
    'Each bid or raise by a new player who joins through your link adds 0.025 SOL to your bid on ' + egg.name + '. If you lose, the boosts go to the prize pool.';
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
let unsubscribe, tradeKey, activeRoom, visibleSeat, walletAccount;
const short = (key) => key.slice(0, 5) + '…' + key.slice(-5);
const usdc = (raw) =>
  (Number(raw) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
  ' USDC';
const seats = () => state.mine.filter((b) => b.vault && b.holdings);
async function ownerRequest(action,intent,maximum) {
  if (!state.signed) return request(action,intent);
  const view = state;
  const owner = view.identity?.address;
  if (!owner) throw Error('Connect your bidding wallet.');
  const {walletMessage} = await import('./build/wallet-message.mjs');
  const ticket = await request('prepare-wallet',{action,intent});
  const {wire,recipient} = await walletMessage(view,owner,action,intent,ticket);
  if (!ticket.simulated || ticket.owner !== owner || ticket.recipient !== recipient ||
    !Number.isSafeInteger(ticket.change) || ticket.fee !== 5000) throw Error('Invalid wallet preview.');
  const title = {
    bid:'Confirm sealed bid', portfolio:'Save allocation',
    withdraw:'Claim remaining escrow', release:'Claim seat collateral',
  }[action];
  const amount = n=>(n/1e9).toLocaleString('en-US',{maximumFractionDigits:9})+' test SOL';
  const detail = action === 'bid' ?
    row('Maximum', maximum) + row('New deposit',amount(view.latest ? 0 : 45000000)) +
    row('Fee from escrow',amount(1000000)) :
    action === 'portfolio' ? row('Selected coins',String(intent.allocations.length)) : '';
  const label = intent.id === undefined ? '' : row('Seat',lot(intent.id));
  display(title, '<p>Local simulation passed. Your extension uses the devnet signing interface. This transaction stays on this computer.</p>' +
    label + detail + row('Transaction fee',amount(ticket.fee)) +
    row('Wallet change including rent',amount(ticket.change)) +
    '<p>Signing wallet and fee payer</p><code id="owner-address"></code>' +
    '<p>Destination</p><code id="owner-destination"></code>' +
    '<button class="submit" id="approve-owner">Review in wallet</button>' +
    '<button class="inline" id="cancel-owner">Cancel</button>');
  $('owner-address').textContent = owner;
  $('owner-destination').textContent = recipient;
  try {
    await new Promise((resolve,reject)=>{
      const cancel = ()=>reject(Error('Wallet review closed. Nothing was submitted.'));
      modal.addEventListener('close',cancel,{once:true});
      $('cancel-owner').onclick = ()=>modal.close();
      $('approve-owner').onclick = ()=>{
        modal.removeEventListener('close',cancel);
        resolve();
      };
    });
    $('approve-owner').disabled = $('cancel-owner').disabled = true;
    $('approve-owner').textContent = 'Waiting for wallet…';
    let account = walletAccount;
    if (!account) {
      const provider = providerFor(view);
      if (provider) {
        account = await provider.connect(true);
        if (account.address === owner) {
          walletAccount = account;
          bindProvider(provider,owner);
        }
      }
    }
    if (account?.address !== owner) throw Error('Disconnect and reconnect the original wallet.');
    if (Date.now()/1000 >= ticket.until) throw Error('Approval expired. Review the action again.');
    const signed = await account.signTransaction(wire);
    if (!modal.open || view.room !== state.room || state.identity?.address !== owner)
      throw Error('Approval canceled. Nothing was submitted.');
    return await request('submit-wallet',{ticket:ticket.id,signed:btoa(String.fromCharCode(...signed))});
  } finally {
    modal.close();
  }
}

function renderClaims() {
  const box = $('wallet-claims');
  box.hidden = true;
  box.replaceChildren();
  if (!state.signed || !state.identity || !state.results) return;
  function claim(label,action,intent) {
    const button = document.createElement('button');
    button.className = 'outline';
    button.textContent = label;
    button.onclick = ()=>run(async()=>accept(await ownerRequest(action,intent)));
    box.append(button);
  }
  if (state.refundable) claim('Claim unused escrow','withdraw',{});
  if (state.releasable) for (const seat of state.mine)
    if (seat.vault && !seat.released) claim('Claim '+state.eggs[seat.id].name+' collateral','release',{id:seat.id});
  if (state.signature) {
    const receipt = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Last local wallet signature';
    const code = document.createElement('code');
    code.textContent = state.signature;
    receipt.append(summary,code);
    box.append(receipt);
  }
  box.hidden = !box.childElementCount;
}
function bindProvider(provider,address) {
  unsubscribe?.();
  const room = state.room;
  unsubscribe = provider?.watch(address,()=>{
    if (state.room !== room || state.identity?.address !== address) return;
    // A signature in progress must never be submitted for the previous account.
    walletAccount = undefined;
    if (modal.open && $('approve-owner')) modal.close();
    disconnect(true);
  });
}

function restoreWatch() {
  if (!state?.identity || state.identity.practice || walletAccount) return;
  const provider = providerFor(state);
  if (provider) bindProvider(provider,state.identity.address);
}
watchProviders(restoreWatch);

async function connectWallet(provider,signal,progress) {
  const room = state.room;
  const current = () => {
    signal.throwIfAborted();
    if (state.room !== room) throw Error('Season changed.');
  };
  const account = await provider.connect(state.signed);
  current();
  const auth = async (action,body) => {
    try { return await request(action,body); }
    catch (error) {
      error.userMessage = error.message;
      throw error;
    }
  };
  const challenge = await auth('challenge',{address:account.address});
  current();
  progress('sign');
  const signature = await account.sign(new TextEncoder().encode(challenge.message));
  current();
  if (provider.authorized(account.address) === false)
    throw Error('Account changed during sign-in.');
  progress('verify');
  const hex = Array.from(signature,b=>b.toString(16).padStart(2,'0')).join('');
  const data = await auth('verify',{signature:hex});
  return {account,provider,data};
}

function activateWallet({account,provider,data}) {
  const egg = selectedEgg;
  accept(data);
  walletAccount = account;
  bindProvider(provider,account.address);
  picker.render();
  message('error');
  if (state.results && !state.canceled) navigate(seats()[0]?.id,true);
  else {
    render();
    if (egg !== undefined && !state.results) {
      if (selectedEgg !== egg) selectEgg(egg);
      $('amount')?.focus({preventScroll:true});
    }
  }
}

function disconnect(changed=false) {
  const address = state.identity?.address;
  if (!address) return;
  if (busy) return setTimeout(()=>{
    if (state.identity?.address === address) disconnect(changed);
  },100);
  return run(async()=>{
    const provider = !state.identity.practice && providerFor(state);
    const egg = selectedEgg;
    const data = await request('disconnect');
    accept(data);
    if (provider && !changed) {
      // A slow or missing extension must not block revoking the League session.
      Promise.resolve().then(()=>provider.disconnect()).catch(()=>{});
    }
    picker.feedback(changed ? 'Wallet changed. Reconnect to continue.' : 'Wallet disconnected');
    if (state.results && !state.canceled) navigate(undefined,true);
    else if (!state.results && egg !== undefined) {
      render();
      if (selectedEgg !== egg) selectEgg(egg);
    }
  });
}
const picker = walletPicker({
  view:()=>state,connect:connectWallet,activate:activateWallet,disconnect,
  practice:()=>$('practice').click(),
});
$('practice').onclick = () => run(async()=>{
  accept(await request('practice'));
  if (state.results && !state.canceled) navigate(seats()[0]?.id,true);
});

function navigate(id, replace = false) {
  modal.close();
  const hash = id == null ? '#standings' : '#vault-' + id;
  history[replace ? 'replaceState' : 'pushState'](null, '', hash);
  render();
  window.scrollTo(0, 0);
  ($('portfolio-title') ?? $('league-title')).focus({ preventScroll: true });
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
  performance.className = returnPpm <= -50 ? 'negative' : returnPpm >= 50 ? 'positive' : '';
  performance.textContent = state.league.preparing ? 'Unhatched' : returnLabel(returnPpm);
  card.querySelector('.amounts span').textContent = 'Start · ' + sol(result.trading);
  card.querySelector('.amounts span:last-child').textContent = usdc(value);
  const owner = card.querySelector('.owner span');
  owner.title = result.winner;
  owner.textContent = (result.xHandle ? '@' + result.xHandle + ' · ' : '') + short(result.winner);
  card.querySelector('.owner span:last-child').textContent = receipt
    ? (state.models && !state.league.preparing ? 'Result & 3D ↗' : 'Result ↗') : lot(id);
  if (receipt) card.onclick = () => showLot(id);
}

const quantity = (amount, symbol) => {
  const n = units(amount, symbol);
  return n.toLocaleString('en-US', { maximumFractionDigits: n < .001 ? 9 : n < 1 ? 6 : 4 }) + ' ' + symbol;
};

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
    const preview = document.createElement('img');
    preview.className = 'model-preview';
    preview.alt = '';
    const age = growth < 50 ? 'hatchling' : growth < 100 ? 'juvenile' : 'adult';
    preview.src = '/portraits/' + name.toLowerCase() + '-' + age + '.webp?room=' + state.room;
    selected = target;
    const panel = $('live-model').content.firstElementChild.cloneNode(true);
    const owner = vault && seats().find(s=>s.id === id);
    if (owner && owner.allocations?.length) {
      const key = 'komodo:hatch:'+state.room+':'+id;
      let auto = state.league.hour === 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      try {
        auto = auto && !sessionStorage.getItem(key);
        if (auto) sessionStorage.setItem(key,'1');
      } catch { /* Replay remains available. */ }
      target.birth = attachBirth(panel,recordFor(state,owner),auto);
      if (auto) preview.src = state.eggs[id].image;
    }
    panel.querySelector('.rig-stage').prepend(preview);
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
    import('/models/league.mjs?habitat=10&room=' + state.room).then(({ mount }) => {
      if (selected === target) model = mount(panel, target);
    }).catch(() => {
      panel.querySelector('.rig-status').textContent = '3D viewer unavailable. Reload to retry.';
    });
  }
  selected.growth = growth;
  model?.grow(growth);
  inspectVault(host, entry);
  showReturn(host.querySelector('.place'), host.querySelector('.yield'), rank, returnPpm);
}

function showReturn(place, rate, rank, ppm) {
  place.textContent = rank;
  place.setAttribute('aria-label', 'Rank ' + rank);
  place.parentElement.dataset.rank = rank;
  rate.dataset.sign = Math.abs(ppm) < 50 ? 0 : Math.sign(ppm);
  rate.textContent = returnLabel(ppm);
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
    $('arena-name').textContent = state.eggs[watched].name;
    $('arena-pin').hidden = watched !== pinned;
    showReturn($('arena-rank'), $('arena-performance'), row.rank, row.returnPpm);
    $('arena-value').textContent = usdc(row.value);
    $('arena-growth').textContent = row.growth.toFixed(1) + '%';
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
    import('/models/league.mjs?habitat=10&room='+state.room).then(({mountArena})=>{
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
let compactRanks;
function rankLayout(compact) {
  $('board').classList.toggle('compact', compact);
  $('rank-list').setAttribute('aria-pressed', String(compact));
  $('rank-cards').setAttribute('aria-pressed', String(!compact));
}
const narrowRanks = matchMedia('(max-width: 680px)');
narrowRanks.onchange = () => rankLayout(compactRanks ?? narrowRanks.matches);
$('rank-list').onclick = () => rankLayout(compactRanks = true);
$('rank-cards').onclick = () => rankLayout(compactRanks = false);
rankLayout(narrowRanks.matches);

function updateResults(owned, board) {
  const mine = board.filter(row => owned.some(seat => seat.id === row.id));
  const jump = id => {
    if (location.hash !== '#standings') navigate(null);
    const card = $('board').querySelector('[data-id="' + id + '"]');
    card?.focus({preventScroll:true});
    card?.scrollIntoView({block:'center'});
  };
  const rank = !state.league.preparing && mine.length ? state.eggs[mine[0].id].name + ' · #' + mine[0].rank : '';
  if ($('my-rank').textContent !== rank) $('my-rank').textContent = rank;
  const find = $('find-seat');
  find.hidden = !mine.length;
  find.textContent = mine.length > 1 ? 'Next of ' + mine.length + ' seats ↓' : 'My seat ↓';
  find.onclick = () => {
    const index = mine.findIndex(row => String(row.id) === find.dataset.last);
    const id = mine[(index+1) % mine.length].id;
    find.dataset.last = id;
    jump(id);
  };
  const result = $('season-result');
  const best = mine[0];
  result.hidden = !best || !state.podium;
  if (result.hidden) return;
  const bronze = state.podium.find(row => row.rank === 3);
  const medal = state.podium.find(row => row.id === best.id);
  const gap = bronze && (bronze.returnPpm - best.returnPpm) / 10000;
  const detail = medal ? ['Gold','Silver','Bronze'][medal.rank-1] + ' · ' + [70,25,5][medal.rank-1] + '% of prizes'
    : !bronze ? '' : gap < 0.005 ? 'Within 0.005 points of bronze' : gap.toFixed(2) + ' percentage points behind bronze';
  const summary = [state.eggs[best.id].name, '#' + best.rank + ' of ' + board.length, returnLabel(best.returnPpm), detail].filter(Boolean).join(' · ');
  if (result.firstElementChild.textContent !== summary) result.firstElementChild.textContent = summary;
  result.querySelector('button').onclick = () => jump(best.id);
}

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
  const next = target?.desk?.rules.filter(r => r.next < 720).sort((a,b) => a.next - b.next)[0];
  $('next-order').textContent = !target ? '' : next
    ? 'H' + next.next + ' · Check ' + next.percent + '% ' + next.side + ' → ' + next.to
    : 'No active rules · Manual trading';
  const replay = state.league.historyStart;
  $('season-progress').textContent = [
    preparing ? 'Coin selection' : hour === 720 ? 'Season complete' : 'Day ' + (Math.floor(hour/24)+1) + ' · H' + hour,
    replay && 'Replay ' + new Date(replay + hour * 3600000).toISOString().slice(0,10),
    seat && state.eggs[seat.id].name, !state.guided && 'Simulated SOL'
  ].filter(Boolean).join(' · ');
  updateResults(owned, board);
  // Keep a single finish control once the guide offers settlement.
  $('forward').querySelector('[data-hours="720"]').hidden =
    !!state.guided && state.solo && owned.length > 0 && hour >= 336;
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
  if (changed) {
    // Keep the primary scene and navigation together. The vote is still open during preparation.
    if (preparing) (seat ? $('vault') : $('seats')).after($('referendum'));
    else $('season-details').append($('referendum'));
    if (preparing && seat) $('preparation').prepend($('league-nav'));
    else $('league-title').after($('league-nav'));
    if (personal) $('creature').after($('performance'));
    else $('league-tools').after($('performance'));
  }
  $('vote-link').hidden = !preparing || !seat || singleReview(state) || !state.league.vote?.key;
  $('vote-link').onclick = () => $('referendum').scrollIntoView({ block: 'center' });
  if (state.league.vote?.cap != null && $('confirm-reveal') && modal.open) modal.close();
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
  if(state.format)$('hatch-note').textContent = (state.format === 'sprint' ? 'Five minutes' : 'Six hours') +
    ' to save your coins. The default is an equal split of SOL, USDC and SKR. Trades use simulated prices.';
  if(state.guided)$('hatch-note').textContent=singleReview(state) ? 'Review your portfolio and vote together at hatch.' : 'The demo clock waits for you. Only saved allocations carry over at hatch.';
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
    button.textContent = state.eggs[egg.id].name + (egg.vote?.choice != null ? ' · Voted' : '') +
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
      : state.canceled ? 'Season canceled · Deposits refunded' : 'No eggs received bids. Select New auction to try again.';
  const { historyStart } = state.league;
  $('benchmark').textContent = '1 SOL = ' + usdc(rate);
  if (historyStart) {
    $('benchmark').append(' · ', dataCredit());
  } else $('benchmark').append(' · Simulated');
  // The trading desk already has a seat card, balances and a habitat tab.
  const focus = personal?.id ?? (seat || selected?.vault || changedView ? undefined : selected?.id);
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
  }), body=>request('perp-quote',body), state.guided || !!historyStart);
  if (seat && !personal) {
    if (!preparing) portrait(
      $('seat-card'),
      board.find((row) => row.id === seat.id),
      false,
    );
    const key = JSON.stringify([state.room, seat.id, seat.holdings, seat.desk?.spot, seat.desk?.revision, seat.canTrade, preparing, seat.revision, state.league.vote?.cap]);
    if (key !== tradeKey) {
      tradeKey = key;
      if (preparing) showPortfolio(state, seat, body => run(async () => {
        $('save-plan').disabled = true;
        $('plan-status').textContent = 'Saving to this vault…';
        try { accept(await ownerRequest('portfolio',body)); }
        catch (error) {
          $('save-plan').disabled = false;
          $('plan-status').textContent = error.message;
        }
      }), () => guide(state, pickSurprise, fastForward));
      else {
        tradePanel(state.eggs[seat.id]);
        $('spot-ticket').hidden=!!seat.desk && !$('desk').querySelector('[data-tab="spot"][aria-pressed="true"]');
      }
    }
    if (!preparing) {
      if ($('live-net')) $('live-net').textContent = usdc(seat.desk.position.net);
      for (const el of $('balances').querySelectorAll('[data-position]')) {
        const symbol = el.dataset.position;
        const holding = state.league.vaults[seat.id].coins.find(c => c.symbol === symbol);
        el.textContent = usdc(holding.value);
      }
    }
  } else {
    tradeKey = null;
    $('trade-body').replaceChildren();
    $('seat-card').replaceChildren();
    $('balances').hidden = true;
    if(viewing || personal)return;
    const grid = $('board');
    const cards = new Map([...grid.children].map((card) => [Number(card.dataset.id), card]));
    board.forEach((entry, index) => {
      const card = cards.get(entry.id) || document.createElement('button');
      card.dataset.id = entry.id;
      portrait(card, entry, true);
      card.classList.toggle('owned', owned.some(s => s.id === entry.id));
      if (grid.children[index] !== card) grid.insertBefore(card, grid.children[index] ?? null);
    });
  }
}
function render() {
  if (!state || !$('expired').hidden) return;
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
    state.podium, state.awardNotice, state.signature, state.refundable, state.releasable,
    location.hash,
    filter,
  ]);
  if (key === revision) return;
  revision = key;
  const { phase, mine, results, solo } = state;
  if ($('social')) renderX($('social'));
  awards(state,()=>run(async()=>accept(await request('retry-trophies'))));
  renderClaims();
  $('seasons').hidden = !!state.guided;
  picker.render();
  $('league').hidden = !results || !!state.canceled;
  $('rules').hidden = $('mine').hidden = $('season-rules').hidden = !!results;
  $('nest-stamp').hidden = !!(results || state.guided);
  $('auction-hero').hidden = !!results || clearing;
  $('catalogue').hidden = !!results;
  $('brand').href = results ? '#standings' : '#top';
  if (!results || state.canceled) {
    $('season-result').hidden = true;
    $('referendum').hidden = true;
    $('season-progress').textContent = state.canceled ? 'Auction canceled' : 'Blind auction · Simulated SOL';
  }
  $('new').textContent = results ? 'Play again' : 'New auction';
  $('new').hidden = !!state.guided && state.league?.hour === 720;
  for (const node of document.querySelectorAll('.season-id')) node.textContent = 'Season ' + state.room.slice(0,6).toUpperCase();
  $('speed').textContent = state.guided ? 'Time advances when you choose.' : 'One minute represents a day.';
  $('mode').textContent = state.guided ? 'Guided demo · Simulated SOL · Time paused between moves' :
    'Simulated SOL · ' +
    (state.bots ? 'Includes simulated rivals' : 'Players only') +
    ' · ' +
    (solo ? 'Local rehearsal' : 'Shared rehearsal');
  if (state.format) {
    $('new').href = (clearing ? '/clearing' : '/') + '?format=' + state.format;
    $('empty').href = $('new').href + '&players=only';
    $('mode').textContent = (state.format === 'sprint' ? 'One-hour sprint' : 'Beta rehearsal') +
      ' · Simulated SOL · 100× test rate' + (state.bots ? ' · Includes rivals' : '');
    $('speed').textContent = state.format === 'sprint' ? 'Trading lasts 40 minutes.' : 'Trading lasts 72 hours.';
    $('next-day').textContent = 'Next snapshot';
    if (state.signed) {
      $('mode').textContent = 'Wallet · ' + state.format + ' · Local signatures only · No network funds';
      $('new').href += '&wallet=sign';
      $('empty').href += '&wallet=sign';
    }
  }
  $('phase').textContent = {
    bidding: 'Bidding closes in',
    closed: 'Auction closed',
  }[phase];
  $('next-day').hidden = !state.canSkipDay;
  $('advance').hidden = !solo || !!results || state.guided;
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
  $('advance').textContent = 'Close bidding';
  if (results) {
    if (selectedEgg !== undefined) closeBidPanel();
    if (clearing) setClearing(false);
    $('grid').replaceChildren();
    message('notice');
    if (!state.canceled) renderLeague();
    guide(state, pickSurprise, fastForward);
    return;
  }
  document.title = 'The first clutch · Komodo League';
  $('trade-body').replaceChildren();
  $('board').replaceChildren();
  $('seat-card').replaceChildren();
  $('clutch-prompt').textContent = !mine.length ? 'Choose an egg to bid.'
    : state.guided ? 'Bid sealed. Pick another egg or close bidding.' : 'Bid sealed. You can bid on more eggs.';
  $('browse-bids').textContent = $('mine').textContent = mine.length ? 'My bids · ' + mine.length : 'My bids';
  $('title').textContent = filter ? 'Eggs you bid on' : clearing ? 'The first clutch' : 'All eggs';
  if (clearing && $('clearing').hidden) setClearing(true);
  guide(state, pickSurprise, fastForward);
  $('all').setAttribute('aria-pressed', String(!filter));
  $('filter').setAttribute('aria-pressed', String(filter));
  let info = !clearing && mine.length ? 'Bid sealed. Your bids settle automatically when bidding closes.' : '';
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
  searchEggs();
  syncBidPanel();
  syncClearing();
  if (!cards.length) {
    $('grid').innerHTML =
      '<p>No bids in this auction. <button id="browse" class="inline">Browse the eggs</button></p>';
    $('browse').onclick = () => showMine(false);
  }
}
function searchEggs() {
  const query = $('egg-query').value.trim().toLowerCase();
  let count = 0;
  for (const card of $('grid').querySelectorAll('.lot')) {
    const id = Number(card.dataset.egg);
    card.hidden = !!query && !state.eggs[id].name.toLowerCase().includes(query) &&
      !lot(id).toLowerCase().includes(query);
    if (!card.hidden) count++;
  }
  $('egg-count').textContent = !query ? '' : count ? count + (count === 1 ? ' egg' : ' eggs') : 'No matching eggs';
  if (selectedCard()?.hidden) closeBidPanel();
  else if (selectedEgg !== undefined) placeBidPanel();
}
$('egg-query').oninput = searchEggs;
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
  const decimals = (symbol === 'SOL' || symbol === 'test SOL') ? 9 : symbol === 'USDC' ? 6 : 7;
  const raw = String(value).padStart(decimals + 1, '0');
  return raw.slice(0, -decimals) + ('.' + raw.slice(-decimals)).replace(/\.?0+$/, '') + ' ' + symbol;
}
function tradePanel(egg) {
  const seat = state.mine.find((b) => b.id === egg.id);
  const symbols = Object.keys(seat.holdings);
  const spendable = symbol => available(seat, symbol);
  const detail = seat.canTrade
    ? `<fieldset id="swap-controls">
         <legend>Spot swap</legend>
         ${pairButtons('from','to')}
         <div class="amount-box">
           <div><label for="quantity">Amount</label><span id="spendable"></span></div>
           <div><input id="quantity" inputmode="decimal" autocomplete="off" aria-label="Amount to trade" placeholder="0.00"><strong id="spend-symbol"></strong></div>
           <div class="fractions">${[25,50,75,100].map(n => '<button type="button" data-fraction="'+n+'">'+(n===100?'Max':n+'%')+'</button>').join('')}</div>
         </div>
         <div id="estimate" aria-live="polite"></div>
         <button id="swap" class="submit">Preview swap</button>
       </fieldset>
       <p class="route-note">${state.format ? 'Paper trades leave your collateral untouched.' : 'Jupiter routes through simulated Orca pools.'}
         ${seat.pairs ? 'Only screened pairs are available.' : ''}</p>`
    : '<p>Trading is closed or unavailable in this rehearsal. Your simulated funds are held in this egg’s vault.</p>';
  $('balances').hidden = false;
  $('balances').innerHTML =
    '<span class="label">Vault balances</span>' +
    '<div class="winning-seat">' +
    symbols.map(s => row(quantity(seat.holdings[s], s), '<span data-position="' + s + '"></span>')).join('') +
    '</div>' +
    (seat.desk ? '<div class="margin-summary">' + row('Realized perpetual P&amp;L',usdc(seat.desk.realized)) +
      (seat.desk.position ? row('Reserved margin',usdc(seat.desk.position.margin)) +
      row('Open P&amp;L','<span id="live-net"></span>') : '') + '</div>' : '') +
    '<details><summary>Exact quantities</summary>' + symbols.map(s => '<p>' + tokenAmount(seat.holdings[s], s) + '</p>').join('') + '</details>';
  $('trade-body').innerHTML =
    '<p id="fill" role="status"></p>' +
    '<div id="spot-ticket">' + detail + '</div>' +
    '<details><summary>Seat details</summary><p>' +
    (state.signed ? 'Your wallet controls this seat. Paper trades use simulated prices. Claim collateral after the competition.' :
      'A temporary local signer executes trades for your winning wallet. Withdrawals unlock after 30 simulated days.') +
    '</p><code id="seat-address"></code></details>' +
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
    for (const shortcut of controls.querySelectorAll('[data-fraction]')) shortcut.setAttribute('aria-pressed','false');
    estimate.textContent = '';
    button.textContent = 'Preview swap';
  }
  const controls = $('swap-controls');
  function updatePair(clear) {
    if (clear) input.value = '';
    $('spend-symbol').textContent = side.value;
    $('spendable').textContent = 'Available ' + displayUnits(spendable(side.value),side.value) + ' ' + side.value;
    $('spendable').title = tokenAmount(spendable(side.value), side.value);
    reset();
  }
  bindPair('from', 'to', () => seat, symbols[0], updatePair);
  updatePair(true);
  input.oninput = reset;
  for (const shortcut of controls.querySelectorAll('[data-fraction]')) {
    shortcut.onclick = () => {
      const amount = BigInt(spendable(side.value)) * BigInt(shortcut.dataset.fraction) / 100n;
      input.value = tokenAmount(amount, side.value).split(' ')[0];
      reset();
      shortcut.setAttribute('aria-pressed','true');
    };
  }
  button.onclick = () =>
    run(async () => {
      const digits = side.value === 'SOL' ? 9 : side.value === 'USDC' ? 6 : 7;
      const match = /^(\d{1,12})(?:[.,](\d+))?$/.exec(input.value.trim());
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
      controls.disabled = true;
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
            row('Route', preview.route) +
            row('Estimated receipt', tokenAmount(preview.received, out)) +
            row('Minimum receipt', tokenAmount(preview.minimum, out)) +
            '<p>2% impact limit · 1% slippage limit after this quote · Valid for 30 seconds</p>';
          button.textContent = 'Confirm simulated swap';
        }
      } catch (error) {
        reset();
        estimate.textContent = error.message;
      } finally {
        controls.disabled = false;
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
      (b.outcome === 'canceled' ? row('Fees returned',sol(b.submissions)) : '') +
      row('Seat fee', sol(b.price)) +
      (state.splitHostFee && b.outcome === 'won'
        ? row('Host and prize pool', sol(b.price / 2) + ' each')
        : '') +
      (result?.winner ? '' : row('Starting balance', sol(b.trading))) +
      row('Back to you', sol(b.returned)) +
      (b.collateral ? row('Locked collateral', tokenAmount(b.collateral,'test SOL')) : '');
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
      if (visibleSeat === id) { location.hash = 'habitat-' + id; return; }
      showModel(state.league.board.find((row) => row.id === id), false);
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
    const cards = [...$('grid').querySelectorAll('.lot:not([hidden])')];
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
  if (focus) (clearing ? $('nest-canvas') : card)?.focus({preventScroll:true});
}
$('close-bid').onclick = () => closeBidPanel(true);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !overview.open && !picker.open() && !modal.open && !bidPanel.hidden) closeBidPanel(true);
});

function pickSurprise() {
  if (busy || !state.guided || state.mine.length || state.results) return;
  const id = surpriseEgg(state.eggs, selectedEgg);
  if (id === undefined) return;
  if (filter) showMine(false);
  $('egg-query').value = '';
  searchEggs();
  selectEgg(id);
}

function selectEgg(id) {
  if (id === selectedEgg) return closeBidPanel(true);
  selectedCard()?.setAttribute('aria-expanded', 'false');
  selectedEgg = id;
  lastSeal = undefined;
  syncBidPanel();
  syncClearing();
  bidPanel.scrollTop = 0;
  $('bid-title').focus({ preventScroll: true });
  if (clearing) return;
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
    const [gender] = profiles[egg.name];
    $('auction-layout').classList.add('selecting');
    $('bid-egg').src = egg.image;
    $('bid-lot').textContent = lot(egg.id) + ' · ' + gender;
    $('bid-title').textContent = egg.name;
    bidPanel.hidden = false;
    panelRevision = key;
    renderBidForm(egg, bid);
    if (clearing) placeAuctionActions();
  }
  // A referral can arrive while the player is typing. Never reset the input.
  if ($('bid-boost')) {
    const bonus = bid.credits / 4;
    $('boost-details').hidden = !bonus;
    $('bid-boost').textContent = '+' + sol(bonus);
    $('bid-effective').textContent = sol(read(bid).ticks + bonus);
  }
}

function renderBidForm(egg, bid, raising = false) {
  const id = egg.id;
  const host = $('bid-details');
  const old = read(bid);
  const wallet = state.latest ? read({ digest: state.latest }) : { free: state.funded };
  if ((state.linked || state.signed) && !state.identity) {
    host.innerHTML = '<p>Connect your bidding wallet to manage this egg.</p><button id="reconnect-bid" class="submit">Connect wallet</button>';
    $('reconnect-bid').onclick = picker.choose;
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
  function focusStep(element) {
    bidPanel.scrollTop = 0;
    element.focus({preventScroll:true});
    element.scrollIntoView({block:'nearest'});
  }
  if (old && !raising) {
    host.innerHTML =
      '<h3 id="bid-success" tabindex="-1" role="status">Bid sealed</h3>' +
      row('Your maximum', sol(previous)) +
      (bid.credits != null ? '<div id="boost-details" hidden>' +
        row('Referral boosts', '<span id="bid-boost"></span>') +
        row('Effective bid', '<span id="bid-effective"></span>') + '</div>' : '') +
      (limit >= min ? '<button id="raise-bid" class="' + (state.guided ? 'bid-back' : 'submit') + '">Raise bid</button>' :
        '<p>Insufficient balance for another submission.</p>');
    if ($('raise-bid')) $('raise-bid').onclick = () => {
      renderBidForm(egg,bid,true);
      if (clearing) placeAuctionActions();
      focusStep($('amount'));
    };
    inviteLink(bid,egg);
    if (state.xEnabled && !state.guided && state.mine.length === 1 && !state.xHandle) {
      const invite = document.createElement('div');
      invite.id = 'invite';
      host.append(invite);
      renderX(invite);
    }
    if (lastSeal === bid.digest) focusStep($('bid-success'));
    return;
  }
  if (limit < min) {
    host.innerHTML = '<p>Insufficient balance for another submission.</p>';
    return;
  }
  const presets = bidPresets(state, previous, limit, read);
  const formatAmount = ticks => (ticks/10).toFixed(1);
  const feeNote = fee ? 'Includes a ' + sol(fee) + ' fee, even if you lose.' : 'Losing bids are refunded.';
  host.innerHTML =
    '<form id="bid" novalidate>' +
    (state.guided && !state.mine.length ? '<p class="bid-tip">50 simulated SOL wins a seat in this demo. No wallet needed.</p>' : '') +
    '<div class="bid-label"><label for="amount">' + (old ? 'New maximum bid' : 'Your maximum bid') + '</label>' +
    '<span>' + sol(wallet.free) + ' available</span></div>' +
    '<div class="field"><input id="amount" inputmode="decimal" autocomplete="off" required aria-describedby="bid-hint warning"><strong>SOL</strong></div>' +
    '<p id="bid-hint">' + (old ? 'Sealed at ' + sol(previous) + ' · ' : '') + 'Minimum ' + sol(min) + ' · 0.1 SOL steps</p>' +
    (presets.length ? '<div class="bid-presets" role="group" aria-label="Set maximum bid">' +
      presets.map(t => '<button type="button" data-ticks="' + t + '">' + (t/10) + ' SOL</button>').join('') + '</div>' : '') +
    '<div id="warning" role="alert"></div>' +
    '<div class="bid-total" aria-live="polite">Total due now<strong id="bid-total"></strong></div>' +
    '<p>' + feeNote + '</p>' +
    '<button class="submit" id="review-bid">Review ' + (old ? 'raise' : 'bid') + ' &nbsp;→</button>' +
    (old ? '<button type="button" class="bid-back" id="cancel-raise">Keep current bid</button>' : '') +
    '<details><summary>How much will I have to trade?</summary>' +
    '<p>If you win, the seat costs 0.1 SOL above the runner-up’s bid, or 0.1 SOL if you bid alone. The price is capped so you keep at least 1 SOL to trade, or your whole bid if it’s smaller.</p>' +
    '<p id="trade-min"></p></details></form>';
  if (old) $('cancel-raise').onclick = () => {
    bidDrafts.delete(id);
    panelRevision = undefined;
    syncBidPanel();
    focusStep($('raise-bid'));
  };
  const field = $('amount');
  field.value = bidDrafts.get(id) ?? formatAmount(state.guided && !state.mine.length && limit>=500 ? 500 : min);
  field.onfocus = () => field.select();
  const buttons = host.querySelectorAll('[data-ticks]');
  function validate() {
    const ticks = parseTicks(field.value, limit);
    const ok = ticks !== null && ticks >= min;
    $('review-bid').disabled = !ok;
    field.setAttribute('aria-invalid', String(!ok));
    for (const button of buttons) button.setAttribute('aria-pressed',String(ticks === Number(button.dataset.ticks)));
    $('warning').textContent = ok || !field.value ? '' : 'Use 0.1 SOL steps from ' + sol(min) + ' to ' + sol(limit) + '.';
    $('bid-total').textContent = ok ? sol(ticks - previous + fee) : '—';
    $('trade-min').textContent = ok ? 'With this bid, you keep at least ' + sol(Math.min(ticks,10)) + ' to trade if you win.' : '';
    return ok ? ticks : null;
  }
  field.oninput = () => {
    bidDrafts.set(id, field.value);
    validate();
  };
  for (const button of buttons) button.onclick = () => {
    field.value = formatAmount(Number(button.dataset.ticks));
    field.oninput();
  };
  $('bid').onsubmit = event => {
    event.preventDefault();
    const ticks = validate();
    if (ticks === null || busy) return;
    const due = ticks - previous + fee;
    const form = $('bid');
    form.hidden = true;
    const review = document.createElement('div');
    review.id = 'bid-review';
    review.innerHTML =
      '<h3 tabindex="-1">Review your ' + (old ? 'raise' : 'bid') + '</h3>' +
      row(old ? 'New maximum' : 'Maximum bid', sol(ticks)) +
      (old ? row('Additional escrow', sol(ticks - previous)) : '') +
      (fee ? row('Submission fee', sol(fee)) : '') +
      '<div class="bid-total">Total due now<strong>' + sol(due) + '</strong></div>' +
      (state.format ? row('Test balance used', due / 1000 + ' test SOL') : '') +
      row('Remaining balance', sol(wallet.free - due)) +
      '<p>Your bid stays locked until settlement. You can raise it' + (fee ? ' for another ' + sol(fee) : '') + ', but you can’t lower or withdraw it.</p>' +
      '<p>If you lose, your bid is returned' + (fee ? ' and the fee is kept' : '') + '.</p>' +
      (state.format ? '<p>Fewer than three winning wallets cancels the auction and refunds all bids and fees.</p>' : '') +
      '<p>' + (state.identity ? 'Wallet ' + short(state.identity.address) : 'Practice wallet') +
      ' · Winning addresses and starting balances are public.</p>' +
      '<button type="button" class="submit" id="seal">' +
      (state.signed ? 'Continue to wallet' : 'Seal ' + sol(ticks) + ' bid') + '</button>' +
      '<button type="button" class="bid-back" id="edit-bid">Edit amount</button>';
    host.append(review);
    focusStep(review.querySelector('h3'));
    const edit = $('edit-bid'), button = $('seal');
    edit.onclick = () => {
      review.remove();
      form.hidden = false;
      focusStep(field);
    };
    button.onclick = () => run(async () => {
      const original = button.textContent;
      const view = state;
      button.disabled = edit.disabled = true;
      button.textContent = 'Sealing…';
      try {
        const proof = await seal(view, id, ticks, read);
        if (!button.isConnected) return;
        remember(proof.record);
        accept(await ownerRequest('bid',proof.request,sol(ticks)));
        bidDrafts.delete(id);
        lastSeal = proof.record.digest;
      } finally {
        button.disabled = edit.disabled = false;
        button.textContent = original;
      }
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
      (state?.format ? '<p><strong>Test balance.</strong> Your 4.5 simulated SOL represents 0.045 test SOL. If fewer than three distinct wallets win, everyone gets a full refund including fees.</p>' : '') +
      '<p><strong>Prize pool.</strong> ' +
      (state?.format === 'sprint' ? 'Every five minutes' : state?.format === 'beta' ? 'Every six hours' : 'Once a day') +
      ', see what the top three would share if bidding closed then. The total includes half of seat fees and losing boosts across all eggs. With few bids, changes may give clues about other bids.</p>' +
      '<p><strong>Settlement.</strong> Bids open automatically after closing. The earliest bid to reach its final boosted amount wins ties. Losing bidders recover their own maximum. Everyone sees bidder counts, winning wallets and starting balances for each egg. Winners see the runner-up bid. Connecting X is optional and displays your handle only on eggs you win.</p>' +
      '<p><strong>Local test.</strong> The operator controls the decryption key and could read bids early. Keep browser storage to make further bids.</p>' +
      '<p><strong>Win a seat.</strong> Pay the next highest bid plus 0.1 SOL, or 0.1 SOL if alone. We cap the fee so you keep at least 1 SOL to trade, or your entire bid if smaller.</p>' +
      (state?.splitHostFee
        ? '<p>The host and prize pool split the seat fee equally. A lower runner-up bid leaves you more to trade.</p>'
        : '') +
      row('Winning bid', state?.format ? '3.5 SOL' : '10 SOL') +
      row('Runner-up', state?.format ? '1 SOL' : '6 SOL') +
      row('Seat fee', state?.format ? '1.1 SOL' : '6.1 SOL') +
      (state?.splitHostFee ? row('Host and prize pool', state?.format ? '0.55 SOL each' : '3.05 SOL each') : '') +
      row('Trading balance', state?.format ? '2.4 SOL' : '3.9 SOL') +
      '<p><strong>Choose your coins.</strong> Save a portfolio per egg within ' +
      (state.format === 'sprint' ? 'five minutes' : state.format === 'beta' ? 'six hours' : 'three simulated days') +
      ' after bidding closes. Select up to 30 coins per egg, including SOL and USDC. At hatch, each list locks for the full 720 trading hours.</p>' +
      '<p><strong>Vote on leverage.</strong> Each winning egg can vote for spot only or a whole-number limit from 1× to 100× during the first two thirds of selection. The lower median sets the cap. No votes means 10×. Votes can change until the reveal. This cap applies to simulated perpetuals. Automated rules use spot trades.</p>' +
      '<p>To try a shared auction on this Mac, open this page’s full URL in another browser profile. Shared auctions follow the timer.</p>',
  );
$('reveal').onclick = () => {
  display('Reveal the leverage cap?', '<p>End voting for all eggs in this solo rehearsal. Uncast votes count as abstentions. You can still edit your portfolio until hatching.</p>' +
    '<button id="confirm-reveal" class="submit">Close voting and reveal</button>');
  $('confirm-reveal').onclick = () => run(async () => {
    $('confirm-reveal').disabled = true;
    accept(await request('reveal'));
    modal.close();
    (state.guided ? $('guide-next') : $('vote-result')).scrollIntoView({ block: 'center' });
    if (state.guided) $('guide-next').focus({preventScroll:true});
  });
};
$('hatch').onclick = () => {
  const owned = seats();
  const seat = singleReview(state) && owned[0];
  let plan, ballot;
  if (seat) {
    plan = portfolioIntent(seat);
    if (!plan || $('builder')?.dataset.valid !== 'true') {
      $('open-allocation')?.click();
      $('plan-status')?.scrollIntoView({block:'center'});
      return;
    }
    display('Hatch ' + state.eggs[seat.id].name + '?',
      '<p id="hatch-balance"></p><div id="hatch-mix"></div><div id="hatch-vote"></div>' +
      '<p>Hatching saves this mix and locks the coin list for 30 trading days. You can trade within it.</p>' +
      '<button id="confirm-hatch" class="submit">Lock mix & hatch</button>');
    $('hatch-balance').textContent = $('budget').textContent + ' · ' + plan.allocations.length + ' coins';
    if (plan.allocations.length > 9) $('hatch-balance').append(' · Scroll for all weights');
    for (const [symbol, weight] of plan.allocations) {
      const cell = document.createElement('span');
      const value = document.createElement('strong');
      value.textContent = weight / 100 + '%';
      cell.append(symbol, value);
      $('hatch-mix').append(cell);
    }
    ballot = reviewVote($('hatch-vote'), state, seat);
  } else {
    const pending = owned.find(hasEdits);
    if (pending) {
      navigate(pending.id);
      $('plan-status').textContent='Save or reset changes for this egg before hatching.';
      $('plan-status').scrollIntoView({block:'center'});
      return;
    }
    display('Hatch all eggs?', '<p>Skip the remaining preparation time for this solo rehearsal. Only saved allocations will be used. Coin selection cannot change once trading begins.</p>' +
      '<button id="confirm-hatch" class="submit">Lock portfolios and hatch</button>');
  }
  $('confirm-hatch').onclick = () => run(async () => {
    enableSound();
    $('confirm-hatch').disabled = true;
    $('confirm-hatch').textContent = 'Hatching…';
    try {
      if (seat) {
        const vote = await ballot?.();
        if (hasEdits(seat)) accept(await ownerRequest('portfolio', plan));
        if (vote) accept(await request('vote', vote));
        if (state.league.vote?.key) accept(await request('reveal'));
      }
      accept(await request('hatch'));
    } catch (error) {
      // A save may have succeeded before a later step failed. Resume from its receipt.
      render();
      throw error;
    }
    if (state.guided && seats().length) {
      requestAnimationFrame(() => $('league-title').focus({preventScroll:true}));
      history.replaceState(null,'','#habitat-'+(seats().find(s => location.hash === '#vault-' + s.id) ?? seats()[0]).id);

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
      button.textContent = state.format ? 'Next snapshot' : 'Next day';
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
const launch = $('launch');
// If a request stalls, expose the normal clearing controls and recovery UI.
const launchTimeout = setTimeout(finishLaunch, 12000);
function finishLaunch() {
  if (!launch || launch.classList.contains('leaving')) return;
  clearTimeout(launchTimeout);
  launch.classList.add('leaving');
  setTimeout(() => launch.remove(), 350);
}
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
  $('nest-recovery').hidden=$('nest-hint').hidden=true;
  $('nest-mode').textContent='';
  $('nest-clock').textContent=$('timer').textContent;
  $('nest-status').textContent='Preparing the clearing…';
  function failed(reason) {
    if(version!==loadVersion)return;
    finishLaunch();
    $('nest-message').hidden=$('nest-recovery').hidden=false;
    $('nest-cpu').hidden=cpu;
    $('nest-status').textContent=reason;
    $('nest-mode').textContent='3D unavailable';
    $('catalogue').classList.add('nest-unavailable');
  }
  try {
    const {mount}=await import('./build/clearing.mjs');
    if(version!==loadVersion)return;
    const view=await mount({eggs:state.eggs,seed:state.room,choose:selectEgg,failed,cpu,
      ready:()=>{ if(version===loadVersion) finishLaunch(); }});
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
  $('egg-query').value = '';
  searchEggs();
  placeAuctionActions();
  $('grid').hidden=enabled;
  $('auction-hero').hidden=enabled||!!state.results;
  $('change-view').textContent=enabled?'Catalogue':'3D clearing ↗';
  $('new').href=(enabled?'/clearing':'/')+(state.format?'?format='+state.format:'')+(state.signed?'&wallet=sign':'');
  $('empty').href=(enabled?'/clearing':'/')+'?players=only'+(state.format?'&format='+state.format:'')+(state.signed?'&wallet=sign':'');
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
    $('title').textContent=filter?'Eggs you bid on':enabled?'The first clutch':'All eggs';
    placeBidPanel();
    syncClearing();
  }
}
function syncClearing(reset=false) {
  if(!clearing||!state||state.results)return;
  const ids=state.eggs.filter(egg=>!filter||state.mine.some(b=>b.id===egg.id)).map(e=>e.id);
  placeAuctionActions();
  $('nest-prev').disabled=$('nest-next').disabled=ids.length < 2;
  for (const [button,step] of [['nest-prev',-1],['nest-next',1]]) {
    $(button).onclick=()=>{
      const i=selectedEgg===undefined?(step>0?-1:0):ids.indexOf(selectedEgg);
      const other=ids[(i+step+ids.length)%ids.length];
      if(other!==selectedEgg)selectEgg(other);
    };
  }
  nest?.update(selectedEgg,ids,reset);
}
$('browse-catalogue').onclick = () => openCatalogue(false);
$('browse-bids').onclick = () => openCatalogue(true);
function openCatalogue(mine) {
  closeBidPanel();
  setClearing(false);
  showMine(mine);
  if (window.matchMedia('(pointer:fine)').matches) $('egg-query').focus({preventScroll:true});
}
$('nest-retry').onclick=()=>openScene();
$('nest-cpu').onclick=()=>openScene(true);
$('change-view').onclick=$('nest-flat').onclick=()=>{
  if(!state||state.results)return;
  if (clearing) return openCatalogue(false);
  if (filter) showMine(false);
  setClearing(true);
  window.scrollTo(0, 0);
  $('nest-canvas').focus({preventScroll:true});
};

// A fresh page gives each auction its own URL and leaves the previous room
// in browser history. Background refreshes cannot swallow the navigation.
start(params.get('season') ?? params.get('room'), params.get('players') !== 'only', params.get('x'), params.get('ref'))
  .finally(() => {
    if ($('clearing').hidden || !$('error').hidden) finishLaunch();
  });
