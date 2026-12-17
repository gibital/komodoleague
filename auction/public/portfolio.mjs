import { singleReview } from './referendum.mjs';
import { basisPoints, marketOrder, preset, seatLimit, limits, opening, rebalance, distribute, unit } from './weights.mjs';
import { dataCredit, item, markets, isStable } from './markets.mjs';

const $ = id => document.getElementById(id);
const cash = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const required = ['SOL','USDC'];
const drafts = new Map();
const percent = n => (n / 100).toFixed(2);
export function clearDrafts() { drafts.clear(); }

export function portfolioIntent(seat) {
  const draft = drafts.get(seat.vault);
  if (!draft || draft.revision !== seat.revision) return;
  return { id: seat.id, revision: seat.revision, allocations: [...draft.inputs], perpMarkets: [...draft.perpMarkets] };
}

export function hasEdits(seat) {
  const intent = portfolioIntent(seat);
  return !!intent && (JSON.stringify(intent.allocations) !== JSON.stringify(seat.allocations) ||
    intent.perpMarkets.join() !== (seat.perpMarkets ?? ['SOL']).join());
}

const palette = {
  SOL: '#b69cff', USDC: '#83cbff', SKR: '#b4f593', JUP: '#78e9ce',
  BONK: '#ffb873', PYTH: '#f7aee8', RAY: '#96aefc', JITOSOL: '#f8d678',
  RENDER: '#fa988b', ORCA: '#93e7ec', PENGU: '#ffdcc0', USDT: '#97e8be',
};

export const coinColor = (symbol,i) => Object.hasOwn(palette, symbol) ? palette[symbol] : 'hsl(' + (i * 137 % 360) + ',76%,76%)';

function lockIcon(locked) {
  return `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0${locked ? 'v3' : ''}M12 14v3"/>
  </svg>`;
}

// Positions belong to the local editor. Only coin weights go to the vault.
function createHalo(draft, capacity, colors, choose) {
  const board = $('halo-board');
  const buttons = draft.slots.map((_, i) => {
    const inner = i < 12;
    const angle = 2 * Math.PI * (inner ? i / 12 : (i - 12) / 18) - Math.PI / 2;
    const radius = inner ? 30.35 : 42.85;
    const button = item('button', '+', 'halo-slot');
    button.style.left = (50 + radius * Math.cos(angle)) + '%';
    button.style.top = (50 + radius * Math.sin(angle)) + '%';
    button.onclick = () => {
      draft.active = i;
      choose(draft.slots[i]);
    };
    board.append(button);
    return button;
  });
  board.setAttribute('aria-description', 'Use arrow keys to move clockwise or counterclockwise, then Enter to edit a slot.');
  const focusSlot = button => {
    for (const slot of buttons) slot.tabIndex = slot === button ? 0 : -1;
  };
  board.onfocusin = event => {
    if (buttons.includes(event.target)) focusSlot(event.target);
  };
  board.onkeydown = event => {
    const enabled = buttons.filter(b => !b.disabled);
    const i = enabled.indexOf(event.target);
    if (i < 0) return;
    const index = { ArrowRight:i+1, ArrowDown:i+1, ArrowLeft:i-1, ArrowUp:i-1, Home:0, End:enabled.length-1 }[event.key];
    if (index === undefined) return;
    event.preventDefault();
    enabled[(index + enabled.length) % enabled.length].focus();
  };
  focusSlot(buttons[0]);
  return () => {
    const slots = draft.slots;
    for (const [i, s] of slots.entries()) {
      if (s && !draft.inputs.has(s)) slots[i] = null;
    }
    for (const s of draft.inputs.keys()) {
      if (slots.includes(s)) continue;
      const i = draft.active >= 0 && !slots[draft.active] ? draft.active : slots.indexOf(null);
      if (i >= 0) slots[i] = s;
    }
    const next = draft.active >= 0 && !slots[draft.active] ? draft.active : slots.indexOf(null);
    buttons.forEach((button, i) => {
      const s = slots[i];
      const locked = draft.locks.has(s);
      button.disabled = !s && draft.inputs.size >= capacity;
      button.classList.toggle('selected', i === draft.active);
      button.classList.toggle('next', !button.disabled && !s && i === next);
      if (button.dataset.symbol !== (s || '') || button.classList.contains('locked') !== locked) {
        button.dataset.symbol = s || '';
        button.classList.toggle('filled', !!s);
        button.classList.toggle('locked', locked);
        button.textContent = s ? '' : '+';
        if (s) {
          button.style.setProperty('--c', colors.get(s));
          button.style.setProperty('--fs', Math.min(2.25, 13.5 / s.length) + 'cqw');
          button.append(item('b', s), item('small', ''));
          if (locked) button.insertAdjacentHTML('beforeend', lockIcon(true));
        }
      }
      const amount = s && draft.inputs.get(s) / 100 + '%';
      if (s) button.querySelector('small').textContent = amount;
      button.title = s ? s + ' · ' + amount + (locked ? ' · Locked' : ' · Edit allocation') :
        button.disabled ? 'Coin limit reached' : 'Choose a coin for slot ' + (i + 1);
      button.setAttribute('aria-label', button.title);
    });
    if (!buttons.some(b => !b.disabled && b.tabIndex === 0)) focusSlot(buttons.find(b => !b.disabled));
    const list = $('selected-coins');
    const signature = JSON.stringify(buttons.map(b => b.title));
    if (list.dataset.signature !== signature) {
      list.dataset.signature = signature;
      list.replaceChildren(...buttons.filter(b => b.dataset.symbol).map(b => {
        const chip = item('button', b.dataset.symbol + ' ' + b.querySelector('small').textContent);
        chip.setAttribute('aria-label', b.title);
        chip.onclick = () => b.click();
        return chip;
      }));
    }
    let end = 0;
    const segments = [...draft.inputs].map(([s, weight]) => {
      const start = end;
      end += weight / 100;
      return colors.get(s) + ' ' + start + '% ' + (end - .18) + '%, #0b1812 ' + (end - .18) + '% ' + end + '%';
    });
    $('halo-pie').style.background = 'conic-gradient(' + segments.join(',') + ')';
  };
}

export function showPortfolio(state, seat, save, refreshGuide) {
  const host = $('trade-body');
  if (!state.catalog) {
    host.replaceChildren(item('p', 'Selection unavailable. The rehearsal market is missing. Your seat stays in SOL.'));
    return;
  }
  const { coins, asOf } = state.catalog;
  const bySymbol = new Map(coins.map(c => [c.symbol,c]));
  const { minimum, maximum } = limits(seat.initial, state.catalog.limit, state.catalog.openingRate);
  const capacity = Math.min(maximum, coins.length);
  const symbols = [...bySymbol.keys()];
  const colors = new Map(coins.map(({symbol}, i) =>
    [symbol, coinColor(symbol,i)]));
  const budget = Number(BigInt(seat.initial) * BigInt(state.catalog.openingRate ?? opening) / unit) / 1e6;
  const combined = singleReview(state);
  const saved = seat.allocations;
  const savedMarkets = seat.perpMarkets ?? ['SOL'];
  const initial = combined && !seat.revision
    ? preset(3, symbols, { minimum, maximum }, new Map(), new Set()) ?? saved : saved;
  const prior = drafts.get(seat.vault);
  const draft = prior?.revision === seat.revision ? prior : {
    revision: seat.revision, perpMarkets: savedMarkets, inputs: new Map(initial),
    // Keep local locks through a save, but never carry a stale lock onto a changed weight.
    locks: new Set(saved.filter(([s, w]) => prior?.locks.has(s) && prior.inputs.get(s) === w).map(([s]) => s)),
    slots: prior?.slots ?? Array(seatLimit).fill(null), active: -1, allocating: prior?.allocating ?? false,
    undo: [], redo: [],
    dollars: false, stable: 'Any', low: '', high: '', filter: 'All', search: '', sort: 'featured', direction: 1,
  };
  drafts.set(seat.vault, draft);
  host.innerHTML = `
    <section id="halo-scene" aria-label="Egg inventory">
      <div class="halo-caption"><span class="label" id="portfolio-title" tabindex="-1"></span><h2>Choose your <em>coins</em></h2></div>
      <div id="halo-board" role="group" aria-label="Coin slots">
        <svg id="halo-engraving" viewBox="0 0 600 600" aria-hidden="true">
          <circle cx="300" cy="300" r="140"/><circle cx="300" cy="300" r="182"/>
          <circle cx="300" cy="300" r="222" stroke-dasharray="1 5"/>
          <circle cx="300" cy="300" r="257"/><circle cx="300" cy="300" r="296" stroke-dasharray="1 9"/>
        </svg>
        <div class="halo-core"><div id="halo-pie"></div><img class="halo-egg" alt=""></div>
      </div>
      <div class="halo-stats">
        <span id="selection-count" aria-live="polite"></span>
        <div id="mixes" role="group" aria-label="Portfolio presets">
          <button data-size="3">Starter</button>
          <button data-size="9">9 coins</button>
          <button data-size="30">Full set</button>
        </div>
      </div>
      <div id="selected-coins" role="group" aria-label="Edit selected coins"></div>
      <small id="mix-note" role="status"></small>
      <details id="profile"><summary class="profile"></summary><p id="profile-note"></p></details>
    </section>
    <section id="builder">
      <div class="halo-balance"><span>Opening balance</span><strong id="budget"></strong></div>
      <div class="halo-tabs" role="group" aria-label="Portfolio tools">
        <button id="open-markets" aria-controls="market-browser">Markets</button>
        <button id="open-allocation" aria-controls="editor">Allocation</button>
      </div>
      <div id="market-browser">
        <div class="picker-tools">
          <label class="market-search">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>
            </svg>
            <input type="search" id="coin-search" aria-label="Search coins" placeholder="Search by coin, ticker or mint">
          </label>
          <button id="show-filters" title="Filter markets" aria-label="Filter markets" aria-expanded="false" aria-controls="market-filters">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
              <path d="M2 7h4m5 0h11M2 17h11m5 0h4"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>
            </svg><span id="filter-count"></span>
          </button>
        </div>
        <div class="market-views">
          <button id="watchlist" aria-pressed="false" aria-controls="candidates">★ Watchlist</button>
          <button id="more-columns" aria-pressed="false" aria-controls="candidates">Detailed market table</button>
        </div>
        <div id="market-filters" hidden>
          <div id="market-tabs" class="market-tabs"></div>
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

        <div id="candidates" tabindex="0" aria-label="Markets">
          <table aria-label="Eligible coins"><thead><tr id="headings"></tr></thead><tbody id="market-body"></tbody></table>
          <p id="empty-markets" hidden>No matches. Adjust your filters or search.</p>
        </div>
        <div id="source"></div>
        <dialog id="research" aria-label="Coin details"></dialog>
      </div>
      <div id="editor" hidden>
        <div class="flex plan-header"><strong id="allocated"></strong><span id="lock-summary"></span></div>
        <p id="lock-help"></p>
        <div id="actions">
          <button id="equal">Equal</button><button id="cap-weight">By market cap</button>
          <button id="currency" aria-label="Change input units"></button>
          <button id="undo" aria-label="Undo">↶</button><button id="redo" aria-label="Redo">↷</button>
        </div>
        <div id="weights"></div>
        <p id="summary"></p>
        <details class="perp-picks">
          <summary id="perp-summary"></summary>
          <div class="market-tabs" role="group" aria-label="Perpetual markets" id="perp-markets"></div>
          <small>Choose markets for this seat before hatch. No opening allocation. Positions use free USDC.</small>
        </details>
        <div class="flex plan-header"><select id="copy-seat" aria-label="Copy saved portfolio"><option value="">Copy saved portfolio…</option></select>
          <button id="revert" class="inline" hidden>Reset</button></div>
        <p id="plan-rules"></p>
      </div>
      <div class="plan-footer">
        <p id="plan-status" role="status"></p>
        <button id="save-plan" class="submit" hidden>Save portfolio</button>
      </div>
    </section>`;
  $('save-plan').hidden = combined;
  host.querySelector('.perp-picks').hidden = state.league.vote?.cap === 0;
  $('budget').textContent = cash.format(budget);
  $('portfolio-title').textContent = 'Egg ' + String(seat.id + 1).padStart(2, '0') + '   /   ' + state.eggs[seat.id].name;
  host.querySelector('.halo-egg').src = state.eggs[seat.id].image;
  $('plan-rules').textContent = 'Minimum ' + percent(minimum) + '% per coin ($1 or 1%, whichever is greater). SOL and USDC stay selected.';
  function showTab(allocating) {
    draft.allocating = allocating;
    $('open-markets').setAttribute('aria-pressed', String(!allocating));
    $('open-allocation').setAttribute('aria-pressed', String(allocating));
    $('market-browser').hidden = allocating;
    $('editor').hidden = !allocating;
  }
  $('open-markets').onclick = () => showTab(false);
  $('open-allocation').onclick = () => showTab(true);
  $('more-columns').onclick = e => {
    const expanded = $('candidates').classList.toggle('expanded');
    e.currentTarget.setAttribute('aria-pressed', String(expanded));
    e.currentTarget.textContent = expanded ? 'Compact market list' : 'Detailed market table';
    $('candidates').scrollLeft = 0;
  };
  showTab(draft.allocating);
  const renderHalo = createHalo(draft, capacity, colors, symbol => {
    showTab(!!symbol);
    renderHalo();
    if (symbol) {
      const { slider, lock } = fields.get(symbol);
      const target = slider.disabled ? lock : slider;
      target.focus({preventScroll:true});
      target.closest('.coin-weight').scrollIntoView({block:'nearest'});
    } else {
      $('coin-search').value = draft.search = '';
      browse(true);
      $('coin-search').focus({preventScroll:true});
    }
    if (matchMedia('(max-width: 760px)').matches) $('builder').scrollIntoView({block:'start'});
  });
  const entries = () => [...draft.inputs];
  const snapshot = () => ({ perpMarkets: draft.perpMarkets, inputs: new Map(draft.inputs), locks: new Set(draft.locks), slots: [...draft.slots], active: draft.active });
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
  const marketsAvailable = state.guided || state.catalog.historical ? ['SOL'] : ['SOL','BTC','ETH'];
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
      $('plan-status').textContent = 'Unlock a weight to make room for this change.';
      return;
    }
    checkpoint();
    draft.inputs = new Map(next);
    if(contracts) draft.perpMarkets=contracts;
    if (reset) draft.locks.clear();
    rows();
    browse();
  }
  const mixes = [...$('mixes').children];
  const makeMix = count => preset(count, symbols, { minimum, maximum }, draft.inputs, draft.locks);
  for (const button of mixes) {
    const count = Number(button.dataset.size);
    button.onclick = () => {
      const next = makeMix(count);
      if (!next) {
        $('mix-note').textContent = button.title;
        return;
      }
      if (button.getAttribute('aria-pressed') === 'true') return;
      checkpoint();
      draft.active = -1;
      draft.slots.fill(null);
      draft.inputs = new Map(next);
      rows();
      browse(true);
      $('weights').scrollTop = 0;
    };
  }
  $('revert').onclick = () => apply(initial,true,savedMarkets);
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
    $('perp-summary').textContent = (state.guided || state.catalog.historical ? 'Simulated perpetual' : 'Jupiter Perps') + ' · ' + (draft.perpMarkets.join(', ') || 'Off');
    for (const button of $('perp-markets').children)button.setAttribute('aria-pressed',String(draft.perpMarkets.includes(button.textContent)));
    const dirty = hasEdits(seat);
    const invalid = targets.some(([,w]) => !Number.isInteger(w) || w < minimum);
    renderHalo();
    $('mix-note').textContent = '';
    for (const button of mixes) {
      const count = Number(button.dataset.size);
      const mix = makeMix(count);
      button.setAttribute('aria-disabled', String(!mix));
      button.setAttribute('aria-pressed', String(!!mix && mix.length === targets.length &&
        mix.every(([s, w]) => draft.inputs.get(s) === w)));
      button.title = mix ? mix.map(([s]) => s).join(', ') :
        count > capacity ? 'This seat supports up to ' + capacity + ' coins.' : 'Unlock a coin to make room for this mix.';
    }
    $('lock-summary').textContent = draft.locks.size + ' locked';
    $('lock-help').textContent = targets.length - draft.locks.size < 2 ?
      'Unlock at least two coins to adjust allocations.' : 'Lock a coin to keep its share fixed. Sliders rebalance the other unlocked coins.';
    let largest = 0, stable = 0;
    for (const [symbol,w] of targets) {
      const { amount, input, slider } = fields.get(symbol);
      input.value = inputValue(w);
      slider.value = String(w);
      slider.setAttribute('aria-valuetext',percent(w) + '%');
      amount.textContent = draft.dollars ? percent(w) + '%' : cash.format(budget * w / 10000);
      largest = Math.max(largest,w);
      if (isStable(bySymbol.get(symbol))) stable += w;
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
    $('halo-board').style.setProperty('--aura',trait[1]);
    $('profile').querySelector('summary').textContent = 'Egg preview · ' + trait[0];
    $('profile-note').textContent = (swing == null ? '' : '7-day price range ' + swing.toFixed(1) +
      '% of the initial basket value, sampled every three hours. ') +
      'The egg glow reflects your allocation and historical price swings. This preview does not unlock a mutation.';
    if (asOf && swing != null) $('profile-note').append(' ', dataCredit());
    $('allocated').textContent = percent(total) + '% allocated';
    $('selection-count').textContent = targets.length + ' / ' + capacity + ' coins';
    $('plan-status').textContent = invalid || total !== 10000 ? 'Check allocations.' :
      combined ? 'Review your mix and optional vote before hatching.' :
      dirty ? 'Unsaved changes. Save before hatching.' :
      seat.revision ? 'Saved. You can edit until hatching.' : 'Default split. Edit to customize this egg.';
    const builder = $('builder');
    const summary = targets.length <= 3 ? targets.map(([s,w]) => s + ' ' + w/100 + '%').join(' · ') : targets.length + ' coins';
    const changed = builder.dataset.dirty !== String(dirty) || builder.dataset.summary !== summary;
    builder.dataset.dirty = String(dirty);
    builder.dataset.summary = summary;
    builder.dataset.valid = String(!invalid && total === 10000);
    if (state.guided && changed) refreshGuide();
    $('save-plan').disabled = !dirty || invalid || total !== 10000;
    const atStart = initial === saved ? !dirty :
      JSON.stringify(targets) === JSON.stringify(initial) && draft.perpMarkets.join() === savedMarkets.join();
    $('revert').hidden = atStart && !draft.locks.size;
    $('undo').disabled = !draft.undo.length;
    $('redo').disabled = !draft.redo.length;
    $('currency').textContent = draft.dollars ? 'Use %' : 'Use $';
    $('cap-weight').disabled = targets.some(([s])=>!(bySymbol.get(s).cap > 0));
  }
  $('save-plan').onclick = () => save(portfolioIntent(seat));
  function blocked(s) {
    if (required.includes(s)) return s + ' is required';
    if (draft.locks.has(s)) return 'Unlock ' + s + ' first';
    if (!draft.inputs.has(s) && draft.inputs.size >= maximum) return 'Coin limit reached';
    const free = entries().filter(([name])=>!draft.locks.has(name));
    if (draft.inputs.has(s) && free.length === 1) return 'Unlock another coin first';
    if (!draft.inputs.has(s) && free.reduce((n,[,w])=>n+w,0) < minimum * (free.length+1)) return 'Unlock a weight first';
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
      row.style.setProperty('--c', colors.get(s));
      const locked = draft.locks.has(s);
      const lock = item('button', '', 'weight-lock');
      lock.innerHTML = lockIcon(locked);
      lock.append(locked ? 'Locked' : 'Lock');
      lock.setAttribute('aria-pressed', String(locked));
      lock.title = (locked ? 'Unlock ' : 'Lock ') + s + ' allocation';
      lock.setAttribute('aria-label', lock.title);
      lock.onclick = () => {
        checkpoint();
        if (locked) draft.locks.delete(s); else draft.locks.add(s);
        rows();
        browse();
        fields.get(s).lock.focus({preventScroll:true});
      };
      const slider = item('input','');
      slider.type = 'range';
      slider.min = String(minimum);
      slider.max = String(10000 - entries().reduce((n,[t,v])=>n+(s === t ? 0 : draft.locks.has(t) ? v : minimum),0));
      slider.setAttribute('aria-label',s + ' weight in basis points');
      input.disabled = slider.disabled = locked || draft.inputs.size - draft.locks.size < 2;
      const adjust = (value, remember) => {
        const next = distribute(entries(),minimum,draft.locks,[s,value]);
        if (!next) {
          input.value = inputValue(draft.inputs.get(s));
          $('plan-status').textContent = s + ' must be between ' + inputValue(minimum) + ' and ' + inputValue(Number(slider.max)) + (draft.dollars ? ' USD.' : '%.');
          return;
        }
        if (remember) checkpoint();
        draft.active = draft.slots.indexOf(s);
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
      fields.set(s,{ amount, input, slider, lock });
      const remove = item('button','×','remove');
      remove.setAttribute('aria-label','Remove ' + s);
      remove.onclick = () => toggle(s);
      remove.disabled = Boolean(blocked(s));
      if (required.includes(s)) remove.textContent = '';
      row.append(item('strong',s),amount,input,item('span',draft.dollars ? '$' : '%'),lock,remove,slider);
      list.append(row);
    }
    list.scrollTop = scroll;
    update();
  }
  const ordered = marketOrder(symbols).map(s => bySymbol.get(s));
  const browse = markets({...state.catalog, coins: ordered},draft,toggle,blocked,colors);
  if (state.catalog.routes) {
    const oldest = Math.min(...coins.map(c => Date.parse(c.route.checkedAt)));
    const detail = item('small', 'Jupiter · Two-way routes checked ' +
      new Date(oldest).toLocaleDateString() + '. Practice fills only.', 'route-note');
    ($('market-filters').querySelector('details') ?? $('source')).append(detail);
  }
  rows();
}
