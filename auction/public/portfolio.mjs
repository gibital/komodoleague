import { basisPoints, limits, opening, rebalance, distribute, unit } from './weights.mjs';
import { dataCredit, item, markets, isStable } from './markets.mjs';

const $ = id => document.getElementById(id);
const cash = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const required = ['SOL','USDC'];
const drafts = new Map();
const percent = n => (n / 100).toFixed(2);
export function clearDrafts() { drafts.clear(); }

export function showPortfolio(state, seat, save) {
  const host = $('trade-body');
  if (!state.catalog) {
    host.replaceChildren(item('p', 'Selection unavailable. The rehearsal market is missing. Your seat stays in SOL.'));
    return;
  }
  const { coins, asOf } = state.catalog;
  const bySymbol = new Map(coins.map(c => [c.symbol,c]));
  const { minimum, maximum } = limits(seat.initial, state.catalog.limit);
  const budget = Number(BigInt(seat.initial) * opening / unit) / 1e6;
  const saved = seat.allocations;
  const savedMarkets = seat.perpMarkets ?? ['SOL'];
  const prior = drafts.get(seat.vault);
  const draft = prior?.revision === seat.revision ? prior : {
    revision: seat.revision, perpMarkets: savedMarkets, inputs: new Map(saved), locks: new Set(), undo: [], redo: [],
    dollars: false, stable: 'Any', low: '', high: '', filter: 'All', search: '', sort: asOf ? 'cap' : 'name', direction: asOf ? -1 : 1,
  };
  drafts.set(seat.vault, draft);
  host.innerHTML = `
    <section id="market-browser">
      <div class="flex plan-header"><h3>Explore markets</h3><small id="matches" aria-live="polite"></small></div>
      ${state.guided ? '<button class="inline" id="starter-mix">Save starter mix · 50% SOL / 30% USDC / 20% SKR</button>' : ''}
      <div class="picker-tools">
        <label class="market-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>
          </svg>
          <input type="search" id="coin-search" aria-label="Search coins" placeholder="Name, ticker or mint">
        </label>
        <button id="show-filters" aria-expanded="false" aria-controls="market-filters">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="M2 7h4m5 0h11M2 17h11m5 0h4"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>
          </svg>Filters<span id="filter-count"></span>
        </button>
      </div>
      <div id="market-filters" hidden>
        <div><span class="label">Coin type</span><div id="stable-filter" class="market-tabs" role="group" aria-label="Coin type"></div></div>
        <div id="vol-filter">
          <span class="label">Volatility · 7 days</span>
          <div class="risk-range">
            <label><input id="vol-min" type="number" inputmode="decimal" min="0" step="any" aria-label="Minimum hourly volatility in percent" placeholder="Min">%</label>
            <span>to</span>
            <label><input id="vol-max" type="number" inputmode="decimal" min="0" step="any" aria-label="Maximum hourly volatility in percent" placeholder="Max">%</label>
          </div>
        </div>
        <button id="clear-filters" class="inline">Reset</button>
        <small id="filter-help"></small>
      </div>
      <div id="market-tabs" class="market-tabs"></div>
      <div id="source"></div>
      <div id="candidates" tabindex="0" aria-label="Market data. Scroll horizontally for more columns">
        <table aria-label="Eligible coins"><thead><tr id="headings"></tr></thead><tbody id="market-body"></tbody></table>
        <p id="empty-markets" hidden>No matches. Adjust your filters or search.</p>
      </div>
      <dialog id="research" aria-label="Coin details"></dialog>
    </section>
    <section id="builder">
      <button id="drawer" aria-controls="editor" aria-expanded="false"></button>
      <div id="editor">
        <div class="flex plan-header"><span class="label" id="portfolio-title"></span><strong id="budget"></strong></div>
        <div class="flex plan-header"><strong id="allocated"></strong><small id="selection-count"></small></div>
        <div class="mix" aria-hidden="true"></div>
        <div id="actions">
          <button id="equal">Equal</button><button id="cap-weight">By market cap</button>
          <button id="currency" aria-label="Change input units"></button>
          <button id="undo" aria-label="Undo">↶</button><button id="redo" aria-label="Redo">↷</button>
        </div>
        <div id="weights"></div>
        <p id="summary"></p>
        <div class="perp-picks">
          <strong>${state.guided ? "Simulated perpetual" : "Jupiter Perps"}</strong>
          <div class="market-tabs" role="group" aria-label="Perpetual markets" id="perp-markets"></div>
          <small>Choose markets for this seat before hatch. No opening allocation. Positions use free USDC.</small>
        </div>
        <details id="profile"><summary class="profile"></summary><p id="profile-note"></p></details>
        <div class="flex plan-header"><select id="copy-seat" aria-label="Copy saved portfolio"><option value="">Copy saved portfolio…</option></select>
          <button id="revert" class="inline" hidden>Reset</button></div>
        <p id="plan-status" role="status"></p>
        <button id="save-plan" class="submit">Save portfolio</button>
        <p id="plan-rules"></p>
      </div>
    </section>`;
  $('budget').textContent = cash.format(budget);
  $('portfolio-title').textContent = state.eggs[seat.id].name + ' · Portfolio';
  $('plan-rules').textContent = 'Minimum ' + percent(minimum) + '% per coin ($1 or 1%, whichever is greater). SOL and USDC stay selected. Pin a weight to keep it fixed.';
  $('drawer').onclick = () => {
    const open = $('builder').classList.toggle('expanded');
    $('drawer').setAttribute('aria-expanded', String(open));
    update();
  };
  const entries = () => [...draft.inputs];
  const snapshot = () => ({ perpMarkets: draft.perpMarkets, inputs: new Map(draft.inputs), locks: new Set(draft.locks) });
  function checkpoint() {
    draft.undo.push(snapshot());
    if (draft.undo.length > 60) draft.undo.shift();
    draft.redo.length = 0;
  }
  function restore(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    Object.assign(draft,from.pop());
    rows();
    browse();
  }
  $('undo').onclick = () => restore(draft.undo,draft.redo);
  $('redo').onclick = () => restore(draft.redo,draft.undo);
  $('currency').onclick = () => { draft.dollars = !draft.dollars; rows(); };
  const marketsAvailable = state.guided ? ['SOL'] : ['SOL','BTC','ETH'];
  for (const symbol of marketsAvailable) {
    const button=item('button',symbol);
    button.onclick=()=>{
      checkpoint();
      draft.perpMarkets=marketsAvailable.filter(m=>m===symbol?!draft.perpMarkets.includes(m):draft.perpMarkets.includes(m));
      update();
    };
    $('perp-markets').append(button);
  }
  function apply(next, reset = false, contracts) {
    if (!next) {
      $('plan-status').textContent = 'Unpin a weight to make room for this change.';
      return;
    }
    checkpoint();
    draft.inputs = new Map(next);
    if(contracts) draft.perpMarkets=contracts;
    if (reset) draft.locks.clear();
    rows();
    browse();
  }
  if ($('starter-mix')) $('starter-mix').onclick = () => {
    apply([['SOL',5000],['USDC',3000],['SKR',2000]],true);
    if (!$('save-plan').disabled) $('save-plan').click();
  };
  $('revert').onclick = () => apply(saved,true,savedMarkets);
  $('equal').onclick = () => apply(distribute(entries().map(([s,w]) => [s,draft.locks.has(s) ? w : 1]),minimum,draft.locks));
  $('cap-weight').onclick = () => apply(distribute(entries().map(([s,w]) =>
    [s,draft.locks.has(s) ? w : bySymbol.get(s).cap]),minimum,draft.locks));
  for (const other of state.mine.filter(b => b.vault && b.id !== seat.id)) {
    $('copy-seat').add(new Option(state.eggs[other.id].name, String(other.id)));
  }
  $('copy-seat').hidden = $('copy-seat').options.length <= 1;
  $('copy-seat').onchange = e => {
    if (!e.target.value) return;
    const other = state.mine.find(b => b.id === Number(e.target.value));
    e.target.value = '';
    if (other.allocations.length > maximum) {
      $('plan-status').textContent = 'That list exceeds this seat’s coin limit.';
      return;
    }
    apply(distribute(other.allocations, minimum),true,other.perpMarkets ?? ['SOL']);
  };
  const fields = new Map();
  const inputValue = w => draft.dollars ? (budget * w / 10000).toFixed(2) : percent(w);
  function update() {
    const targets = entries();
    const total = targets.reduce((n,[,w]) => n + w,0);
    for (const button of $('perp-markets').children)button.setAttribute('aria-pressed',String(draft.perpMarkets.includes(button.textContent)));
    const dirty = JSON.stringify(targets) !== JSON.stringify(saved) || draft.perpMarkets.join()!==savedMarkets.join();
    const invalid = targets.some(([,w]) => !Number.isInteger(w) || w < minimum);
    const mix = host.querySelector('.mix');
    mix.replaceChildren();
    let largest = 0, stable = 0;
    for (const [symbol,w] of targets) {
      const { amount, input, slider } = fields.get(symbol);
      input.value = inputValue(w);
      slider.value = String(w);
      slider.setAttribute('aria-valuetext',percent(w) + '%');
      amount.textContent = draft.dollars ? percent(w) + '%' : cash.format(budget * w / 10000);
      largest = Math.max(largest,w);
      if (isStable(bySymbol.get(symbol))) stable += w;
      const part = item('i', '');
      part.style.width = w / 100 + '%';
      part.title = symbol + ' · ' + percent(w) + '%';
      mix.append(part);
    }
    $('summary').textContent = 'Largest position ' + percent(largest) + '%' +
      (state.catalog.screening ? ' · Stablecoins ' + percent(stable) + '%' : '');
    const series = targets.map(([s,w]) => [bySymbol.get(s).trend,w/10000]);
    // Replay a buy-and-hold basket from the first sampled price. This is
    // historical discovery data only, independent of the simulation.
    const length = series[0]?.[0]?.length;
    let swing;
    if (length > 1 && series.every(([p]) => p?.length === length && p.every(n => n > 0))) {
      const history = Array.from({length}, (_,i) =>
        series.reduce((sum,[p,w]) => sum + w * p[i] / p[0],0));
      swing = (Math.max(...history) - Math.min(...history)) * 100;
    }
    const trait = stable >= 5000 ? ['Shelled', '#90c8f1'] :
      largest >= 6000 ? ['Powerful', '#ff9957'] :
      swing >= 12 ? ['Spined', '#f87a50'] :
      targets.length >= 8 ? ['Patterned', '#b7a3ff'] : ['Balanced', '#bdef87'];
    $('seat-card').style.setProperty('--aura',trait[1]);
    $('profile').querySelector('summary').textContent = 'Egg preview · ' + trait[0];
    $('profile-note').textContent = (swing == null ? '' : '7-day price range ' + swing.toFixed(1) +
      '% of the initial basket value, sampled every three hours. ') +
      'The egg glow reflects your allocation and historical price swings. This preview does not unlock a mutation.';
    if (asOf && swing != null) $('profile-note').append(' ', dataCredit());
    $('allocated').textContent = percent(total) + '% allocated';
    $('selection-count').textContent = targets.length + ' / ' + Math.min(maximum,coins.length) + ' coins';
    $('drawer').textContent = 'Portfolio · ' + $('selection-count').textContent +
      (dirty ? ' · Unsaved' : '') + ($('builder').classList.contains('expanded') ? '  ↓' : '  ↑');
    $('plan-status').textContent = invalid || total !== 10000 ? 'Check allocations.' :
      dirty ? 'Unsaved changes. Save before hatching.' :
      seat.revision ? 'Saved. You can edit until hatching.' : 'Default split. Edit to customize this egg.';
    $('builder').dataset.dirty=String(dirty);
    $('save-plan').disabled = !dirty || invalid || total !== 10000;
    $('revert').hidden = !dirty && !draft.locks.size;
    $('undo').disabled = !draft.undo.length;
    $('redo').disabled = !draft.redo.length;
    $('currency').textContent = draft.dollars ? 'Use %' : 'Use $';
    $('cap-weight').disabled = targets.some(([s])=>!(bySymbol.get(s).cap > 0));
  }
  $('save-plan').onclick = () => save({ id: seat.id, revision: seat.revision, allocations: entries(), perpMarkets:draft.perpMarkets });
  function blocked(s) {
    if (required.includes(s)) return s + ' is required';
    if (draft.locks.has(s)) return 'Unpin ' + s + ' first';
    if (!draft.inputs.has(s) && draft.inputs.size >= maximum) return 'Coin limit reached';
    const free = entries().filter(([name])=>!draft.locks.has(name));
    if (draft.inputs.has(s) && free.length === 1) return 'Unpin another coin first';
    if (!draft.inputs.has(s) && free.reduce((n,[,w])=>n+w,0) < minimum * (free.length+1)) return 'Unpin a weight first';
    return '';
  }
  function toggle(s) {
    if (blocked(s)) return;
    const removing = draft.inputs.has(s);
    apply(rebalance(entries().filter(([symbol])=>symbol !== s),minimum,removing ? undefined : s,draft.locks));
    if (!removing) $('weights').scrollTop = $('weights').scrollHeight;
  }
  function rows() {
    const list = $('weights');
    const scroll = list.scrollTop;
    list.replaceChildren();
    fields.clear();
    for (const [s,w] of draft.inputs) {
      const row = item('div','','coin-weight');
      const amount = item('small','');
      const input = item('input','');
      input.inputMode = 'decimal';
      input.autocomplete = 'off';
      input.setAttribute('aria-label',s + (draft.dollars ? ' dollar allocation' : ' allocation percentage'));
      const pinned = draft.locks.has(s);
      const pin = item('button',pinned ? 'Pinned' : 'Pin','pin');
      pin.setAttribute('aria-pressed',String(pinned));
      pin.setAttribute('aria-label',(pinned ? 'Unpin ' : 'Pin ') + s);
      pin.onclick = () => {
        checkpoint();
        if (pinned) draft.locks.delete(s); else draft.locks.add(s);
        rows();
        browse();
      };
      const slider = item('input','');
      slider.type = 'range';
      slider.min = String(minimum);
      slider.max = String(10000 - entries().reduce((n,[t,v])=>n+(s === t ? 0 : draft.locks.has(t) ? v : minimum),0));
      slider.setAttribute('aria-label',s + ' weight in basis points');
      input.disabled = slider.disabled = pinned || draft.inputs.size - draft.locks.size < 2;
      const adjust = (value, remember) => {
        const next = distribute(entries(),minimum,draft.locks,[s,value]);
        if (!next) {
          input.value = inputValue(draft.inputs.get(s));
          $('plan-status').textContent = s + ' must be between ' + inputValue(minimum) + ' and ' + inputValue(Number(slider.max)) + (draft.dollars ? ' USD.' : '%.');
          return;
        }
        if (remember) checkpoint();
        draft.inputs = new Map(next);
        update();
      };
      let dragging = false;
      slider.oninput = () => { adjust(Number(slider.value),!dragging); dragging = true; };
      slider.onchange = () => { dragging = false; };
      input.onchange = () => {
        const text = input.value.trim().replace(',','.');
        const value = draft.dollars && /^\d+(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 10000 / budget) :
          draft.dollars ? null : basisPoints(text);
        adjust(value,true);
      };
      input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
      fields.set(s,{ amount, input, slider });
      const remove = item('button','×','remove');
      remove.setAttribute('aria-label','Remove ' + s);
      remove.onclick = () => toggle(s);
      remove.disabled = Boolean(blocked(s));
      if (required.includes(s)) remove.textContent = '';
      row.append(item('strong',s),amount,input,item('span',draft.dollars ? '$' : '%'),pin,remove,slider);
      list.append(row);
    }
    list.scrollTop = scroll;
    update();
  }
  const browse = markets(state.catalog,draft,toggle,blocked);
  if (state.catalog.routes) {
    const oldest = Math.min(...coins.map(c => Date.parse(c.route.checkedAt)));
    const detail = item('small', 'Jupiter · Two-way routes checked ' +
      new Date(oldest).toLocaleDateString() + '. Practice fills only.', 'route-note');
    $('portfolio-title').parentNode.after(detail);
  }
  rows();
}
