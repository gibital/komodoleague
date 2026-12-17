import { bindPair, pairButtons, units } from './trade-pair.mjs';

const $ = (id) => document.getElementById(id);
const money = (raw) =>
  (Number(raw) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) +
  ' USDC';
const field = (label, id, min, max, value, step = 1) =>
  `<label>${label}<input type="number" id="${id}" required min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
const triggers = {
  schedule: 'On schedule',
  rise: 'Price rises',
  fall: 'Price falls',
  above: 'Above moving average',
  below: 'Below moving average',
};
const triggerIcons = {
  schedule:'M12 7v5l4 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  rise:'M3 17l6-6 4 4 8-9m-6 0h6v6',
  fall:'M3 7l6 6 4-4 8 9m-6 0h6v-6',
  above:'M3 18h18M4 13l5-5 4 3 7-7',
  below:'M3 6h18M4 11l5 5 4-3 7 7',
};
const triggerOptions = Object.entries(triggers).map(([id, label]) => `
  <label class="trigger-choice">
    <input type="radio" name="trigger" value="${id}" ${id === 'schedule' ? 'checked' : ''}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="${triggerIcons[id]}"/></svg>
    ${label}
  </label>`).join('');
let seatKey,
  active = 'spot',
  current, currentSeat;
export function desk(seat, league, send, getQuote, guided = false) {
  const root = $('desk');
  root.hidden = !seat?.desk;
  if (root.hidden) {
    root.replaceChildren();
    seatKey = current = currentSeat = undefined;
    return;
  }
  const d = seat.desk,
    cap = league.vote?.cap;
  const contracts = (seat.perpMarkets ?? ['SOL']).filter(s=>!guided||s==='SOL');
  current = d;
  currentSeat = seat;
  const key = JSON.stringify([
    seat.vault,
    contracts,
    d.position?.jupiter?.market,
    seat.canTrade,
    d.position?.hour,
    d.position?.side,
    d.position?.margin,
    d.position?.leverage,
    cap,
  ]);
  if (key !== seatKey) {
    if (!seatKey) active = 'spot';
    seatKey = key;
    const p = d.position;
    root.innerHTML = `
      <nav class="desk-tabs" aria-label="Trading tools">
        <button data-tab="spot">Spot</button><button data-tab="rules">Strategies</button>
        <button data-tab="perps">Perpetuals</button><button data-tab="log">Activity</button>
      </nav>
      <div class="desk-panel" data-pane="rules">
        <div class="rule-heading"><h3>Strategies</h3><span id="rule-count"></span></div>
        <div id="rules-list"></div>
        <form id="rule-form" ${!seat.canTrade ? 'hidden' : ''}>
          <span class="ticket-caption">Quick start</span>
          <div class="recipes"><button type="button" data-recipe="schedule">Build SOL daily</button>
            <button type="button" data-recipe="fall">Buy a dip</button><button type="button" data-recipe="rise">Trim a rally</button></div>
          ${pairButtons('rule-side','rule-to')}
          <fieldset id="trigger"><legend>Trigger</legend><div>${triggerOptions}</div></fieldset>
          <div class="desk-grid rule-terms">
            ${field('Change (%)', 'threshold', 0.01, 100, 2, 0.01)}
            ${field('Lookback (hours)', 'lookback', 1, 168, 24)}
            ${field('Balance (%)', 'fraction', 1, 100, 10)}
            ${field('Check every (h)', 'interval', 1, 719, 6)}
            ${field('Maximum fills', 'runs', 1, 120, 4)}
          </div>
          <p id="rule-preview" role="status"></p>
          <button class="submit">Activate rule</button>
          <details class="trade-help"><summary>How rules execute</summary><small>Up to six rules run in creation order, each using the remaining spendable balance. Checks stop before hour 720. Failed swaps are skipped.</small></details>
        </form>
      </div>
      <div class="desk-panel" data-pane="perps">
        <span class="label">${cap === 0 ? 'League vote' : 'Isolated margin · Simulation'}</span>
        <h3>${cap === 0 ? 'Spot only' : p ? (p.jupiter?.market ?? 'SOL') + ' perpetual' : guided ? 'SOL practice' : 'Jupiter Perps'}</h3>
        <div class="desk-summary" ${cap === 0 ? 'hidden' : ''}><span ${!p ? 'hidden' : ''}>Simulation mark <strong id="perp-price"></strong></span><span>Free margin <strong id="perp-free"></strong></span></div>
        <p id="realized" ${cap === 0 ? 'hidden' : ''}></p>
        ${
          p
            ? `<div class="position">
          <strong>${p.side.toUpperCase()} · ${p.leverage}×</strong>
          <p>Entry ${money(p.entry)} · Hour ${p.hour}<br>Margin ${money(p.margin)} · Size ${money(p.size)}</p>
          <p>Stop ${p.stop ? '-' + p.stop + '%' : 'off'} · Target ${p.take ? '+' + p.take + '%' : 'off'}</p>
          ${p.jupiter ? `<p>Jupiter entry quote · Liquidation reference ${money(p.jupiter.liquidation)}<br>Estimated fees <span id="perp-fees"></span></p>` : ''}
          <span>Net P&amp;L</span><strong id="unrealized"></strong>
          <button class="submit" id="exit-perp">Close simulated position</button></div>`
            : seat.canTrade && cap && contracts.length
              ? `<form id="perp-form">
          <div id="contract" role="group" aria-label="Market and price source"></div>
          <div class="directions"><button type="button" data-side="long" aria-pressed="true">↗ Long</button><button type="button" data-side="short" aria-pressed="false">↘ Short</button></div>
          <div class="desk-grid">
            ${field('Margin (USDC)', 'margin', 1, 999999999, Math.max(1, Math.floor(Number(d.free) / 5000000)), 0.000001)}
            <label>Leverage <output id="multiplier"></output><input id="leverage" type="range" min="1" max="${cap}" value="${Math.min(3, cap)}"></label>
            ${field('Stop loss (%)', 'stop', 0, 89, 25)}
            ${field('Take profit (%)', 'take', 0, 1000, 50)}
          </div>
          <p id="perp-preview"></p>
          <div id="perp-offer" role="status" hidden></div>
          <button class="submit" id="open-perp">Preview Jupiter quote</button>
          <button type="button" class="inline" id="requote" hidden>Refresh quote</button>
        </form>`
              : cap === 0 ? '<p>Perpetuals are off this season. Use Spot or Strategies to trade your coins.</p>'
              : contracts.length
                ? '<p>Trading is closed.</p>'
                : '<p>No perpetual markets were selected before hatch.</p>'
        }
        <small ${cap === 0 ? 'hidden' : ''}>One position per seat. The vote caps leverage at ${cap || '—'}×. Exits use net return on margin at each hourly mark. Zero disables a stop or target. A gap can cost the full margin. The season closes remaining positions.</small>
        <small id="perp-method"></small>
      </div>
      <div class="desk-panel" data-pane="log"><h3>Recent trades</h3><ol id="fills-log"></ol><h3>Strategy &amp; perpetual events</h3><ol id="trade-log"></ol></div>
      <p id="desk-status" role="status"></p>`;
    const submit = (body) => send({ id: seat.id, revision: current.revision, ...body });
    const value = (id) => $(id).valueAsNumber;
    const interval = $('interval');
    interval.value = Math.max(1, Math.min(719 - league.hour, interval.valueAsNumber));
    const triggerGroup = $('rule-form').elements.namedItem('trigger');
    function rulePreview() {
      const trigger = triggerGroup.value;
      const schedule = trigger === 'schedule';
      $('threshold').parentElement.hidden = $('lookback').parentElement.hidden = schedule;
      $('threshold').disabled = $('lookback').disabled = schedule;
      const side = $('rule-side').value, to = $('rule-to').value;
      const symbol = side === 'USDC' ? to : side;
      const interval = value('interval'), lookback = value('lookback');
      if ([...$('rule-form').querySelectorAll('input[type=number]:enabled')].some(input => !input.validity.valid)) {
        $('rule-preview').textContent = 'Complete the highlighted fields to preview your rule.';
        return;
      }
      const comparison = ['above', 'below'].includes(trigger) ? 'its ' + lookback + 'h moving average' : 'its price ' + lookback + 'h ago';
      const direction = ['rise', 'above'].includes(trigger) ? 'above' : 'below';
      const condition = schedule ? '' : ' if ' + symbol + ' is at least ' + value('threshold') + '% ' + direction + ' ' + comparison;
      $('rule-preview').textContent = `Every ${interval}h, swap ${value('fraction')}% of available ${side} for ${to}${condition}. Stop after ${value('runs')} fill${value('runs') === 1 ? '' : 's'}.`;
    }
    const setPair = bindPair('rule-side','rule-to', () => currentSeat, 'USDC', rulePreview);
    for(const option of root.querySelectorAll('[data-recipe]'))option.onclick=()=>{
      const trigger=option.dataset.recipe;
      if (trigger === 'rise') setPair('SOL','USDC');
      else setPair('USDC','SOL');
      triggerGroup.value = trigger;
      $('fraction').value=10;
      $('threshold').value=2;
      $('interval').value=Math.min(trigger==='schedule'?24:6,Number($('interval').max));
      $('runs').value=7;
      $('lookback').value=24;
      rulePreview();
    };
    $('rule-form').oninput = event => { if (!event.target.closest('.token-sheet')) rulePreview(); };
    $('rule-form').onsubmit = (e) => {
      e.preventDefault();
      const trigger = triggerGroup.value;
      submit({
        command: 'add',
        side: $('rule-side').value,
        to: $('rule-to').value,
        trigger,
        threshold: trigger === 'schedule' ? 0 : Math.round(value('threshold') * 100),
        lookback: trigger === 'schedule' ? 1 : value('lookback'),
        percent: value('fraction'),
        interval: value('interval'),
        runs: value('runs'),
      });
    };
    $('rules-list').onclick = (e) => {
      if (e.target.dataset.remove) submit({ command: 'remove', rule: Number(e.target.dataset.remove) });
    };
    if ($('exit-perp')) $('exit-perp').onclick = () => submit({ command: 'close' });
    const method = (offline) => {
      $('perp-method').textContent = offline
        ? (league.historyStart ? 'Historical SOL replay' : 'Offline simulation') + ' · 0.06% per side plus 0.01% of size hourly. Liquidation at a 90% loss.'
        : 'Jupiter supplies the opening quote, liquidation reference and borrowing rate. After entry, simulated hourly returns move the price. The closing fee is estimated at the opening rate. No transaction is signed.';
    };
    if (p) method(!p.jupiter);
    if ($('perp-form')) {
      let side = 'long',
        offer,
        sequence = 0;
      const form = $('perp-form'),
        contract = $('contract'),
        open = $('open-perp'),
        detail = $('perp-offer'),
        refresh = $('requote');
      const markets = guided ? [] : contracts.map(m => [m, m + ' / USDC · Jupiter']);
      if (contracts.includes('SOL')) markets.push(['offline', league.historyStart ? 'SOL / USDC · Historical replay' : 'SOL / USDC · Offline practice']);
      let market = markets[0][0];
      if (markets.length === 1) contract.textContent = markets[0][1];
      else for (const [id, label] of markets) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.setAttribute('aria-pressed', String(id === market));
        button.onclick = () => {
          market = id;
          for (const b of contract.children) b.setAttribute('aria-pressed', String(b === button));
          preview();
        };
        contract.append(button);
      }
      const local = () => market === 'offline';
      const preview = () => {
        const size = value('margin') * value('leverage');
        $('multiplier').textContent = value('leverage') + '×';
        sequence++;
        offer = undefined;
        detail.hidden = refresh.hidden = true;
        method(local());
        $('perp-price').parentElement.hidden = !local();
        $('perp-preview').textContent = Number.isFinite(size)
          ? local()
            ? `Exposure ${size.toFixed(2)} USDC · ${cap}× cap. Estimated fees ${(size*.0012).toFixed(4)} USDC round trip + ${(size*.0001).toFixed(4)} USDC per hour. Liquidation at 90% margin loss.`
            : `Target size ${size.toFixed(2)} USDC. Preview sends these order terms to Jupiter with a disposable public address.`
          : 'Enter your margin.';
        open.textContent = local() ? 'Open simulated ' + side : 'Preview Jupiter ' + side;
        open.disabled = BigInt(current.free) < 1000000n;
      };
      for (const button of root.querySelectorAll('[data-side]'))
        button.onclick = () => {
          side = button.dataset.side;
          for (const b of root.querySelectorAll('[data-side]'))
            b.setAttribute('aria-pressed', String(b === button));
          preview();
        };
      form.oninput = preview;
      refresh.onclick = () => {
        preview();
        form.requestSubmit();
      };
      form.onsubmit = async (e) => {
        e.preventDefault();
        const order = {
          command: 'open',
          side,
          market: local() ? 'SOL' : market,
          leverage: value('leverage'),
          collateral: String(Math.round(value('margin') * 1e6)),
          stop: value('stop'),
          take: value('take'),
        };
        if (local()) return submit(order);
        if (offer && offer.revision === current.revision && offer.until > Date.now()) {
          const quoteKey = offer.quoteKey;
          preview();
          return submit({ ...order, quoteKey });
        }
        preview();
        const version = sequence,
          revision = current.revision;
        open.disabled = true;
        open.textContent = 'Getting quote…';
        const started = Date.now();
        try {
          const result = await getQuote({ ...order, id: seat.id, revision });
          if (!form.isConnected || sequence !== version) return;
          if (current.revision !== revision) throw Error('Seat changed. Request a fresh quote.');
          const q = result.quote;
          offer = { ...result, revision, until: started + result.validSeconds * 1000 };
          detail.hidden = refresh.hidden = false;
          detail.textContent = `${q.market} · ${side} · Entry ${money(q.entry)} · Size ${money(q.size)} · Liquidation ${money(q.liquidation)} · Open fee ${money(q.openFee)} · Price impact ${money(q.impact)} · Conversion ${money(q.conversion)} · Borrow ${Number(q.hourly) / 1e6}% hourly`;
          open.textContent = 'Confirm simulated ' + side;
          setTimeout(
            () => {
              if (form.isConnected && version === sequence && offer) {
                preview();
                detail.hidden = false;
                detail.textContent = 'Quote expired. Preview again to continue.';
              }
            },
            Math.max(0, offer.until - Date.now()),
          );
        } catch (error) {
          if (!form.isConnected || version !== sequence) return;
          preview();
          detail.hidden = false;
          detail.textContent = error.message;
        } finally {
          if (form.isConnected && version === sequence) open.disabled = BigInt(current.free) < 1000000n;
        }
      };
      preview();
    }
    for (const button of root.querySelectorAll('[data-tab]'))
      button.onclick = () => {
        active = button.dataset.tab;
        $('desk-status').textContent = '';
        tabs();
      };
  }
  function tabs() {
    for (const button of root.querySelectorAll('[data-tab]'))
      button.setAttribute('aria-pressed', String(active === button.dataset.tab));
    for (const panel of root.querySelectorAll('[data-pane]')) panel.hidden = active !== panel.dataset.pane;
    if ($('spot-ticket')) $('spot-ticket').hidden = active !== 'spot';
  }
  tabs();
  $('rule-form').hidden = !seat.canTrade || league.hour >= 719;
  $('interval').max = String(Math.max(1, 719 - league.hour));
  $('interval').dispatchEvent(new Event('input', {bubbles:true}));
  $('rule-form').querySelector('.submit').disabled = d.rules.length >= 6;
  if ($('margin')) {
    $('margin').max = String(Number(d.free) / 1e6);
    const low = BigInt(d.free) < 1000000n;
    if (low || $('open-perp').dataset.low === 'true') $('open-perp').disabled = low;
    $('open-perp').dataset.low = String(low);
    if (low) $('perp-preview').textContent = 'At least 1 USDC of free margin is required.';
  }
  $('perp-price').textContent = money(d.position?.mark ?? league.rate);
  if ($('perp-fees')) $('perp-fees').textContent = money(d.position.fees);
  $('perp-free').textContent = money(d.free);
  $('realized').textContent = 'Realized P&L · ' + money(d.realized);
  if (d.position) $('unrealized').textContent = money(d.position.net);
  $('rules-list').replaceChildren(
    ...d.rules.map((r) => {
      const row = document.createElement('div');
      row.className = 'rule-line';
      const label = document.createElement('span');
      label.textContent = `${r.percent}% ${r.side} → ${r.to} · ${triggers[r.trigger]}${r.threshold ? ' ' + r.threshold / 100 + '% over ' + r.lookback + 'h' : ''} · every ${r.interval}h · next H${r.next} · ${r.runs} fills left`;
      const button = document.createElement('button');
      button.textContent = 'Remove';
      button.dataset.remove = r.id;
      button.disabled = !seat.canTrade;
      row.append(label, button);
      return row;
    }),
  );
  $('rule-count').textContent = d.rules.length + ' / 6 active';
  const when = hour => 'Day ' + Math.min(30, 1 + Math.floor(hour / 24)) + ' · H' + hour;
  const format = value => value.toLocaleString('en-US', { maximumSignificantDigits: 7 });
  const fills = league.vaults[seat.id].trades;
  $('fills-log').replaceChildren(...fills.map(t => {
    const li = document.createElement('li');
    const stamp = t.opening ? 'Hatch' : when(t.hour);
    if (t.from) {
      const spent = units(t.amount, t.from), received = units(t.received, t.to);
      li.textContent = stamp + ' · ' + format(spent) + ' ' + t.from + ' → ' + format(received) + ' ' + t.to +
        ' · ' + format(received / spent) + ' ' + t.to + ' per ' + t.from;
    } else {
      li.textContent = stamp + ' · ' + t.action + ' ' + t.market + ' ' + t.side + ' · ' +
        (t.action === 'Opened' ? t.leverage + '×' : money(t.net));
    }
    return li;
  }));
  if (!fills.length) $('fills-log').textContent = 'No trades yet.';
  $('trade-log').replaceChildren(
    ...d.history.map(({ hour, text }) => {
      const li = document.createElement('li');
      li.textContent = when(hour) + ' · ' + text;
      return li;
    }),
  );
  if (!d.history.length) $('trade-log').textContent = 'No activity yet.';
}
