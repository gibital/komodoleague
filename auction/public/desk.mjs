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
let seatKey,
  active = 'spot',
  current;
export function desk(seat, league, send, getQuote, guided = false) {
  const root = $('desk');
  root.hidden = !seat?.desk;
  if (root.hidden) {
    root.replaceChildren();
    seatKey = current = undefined;
    return;
  }
  const d = seat.desk,
    cap = league.vote?.cap;
  const contracts = (seat.perpMarkets ?? ['SOL']).filter(s=>!guided||s==='SOL');
  current = d;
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
        <span class="label">Automated spot swaps</span>
        <h3>Trading rules</h3>
        <div id="rules-list"></div>
        <form id="rule-form" ${!seat.canTrade ? 'hidden' : ''}>
          <div class="recipes"><button type="button" data-recipe="schedule">Build SOL daily</button>
            <button type="button" data-recipe="fall">Buy a dip</button><button type="button" data-recipe="rise">Trim a rally</button></div>
          <div class="desk-grid">
            <label>Spend<select id="rule-side"></select></label>
            <label>Receive<select id="rule-to"></select></label>
            <label class="wide">Trigger<select id="trigger"></select></label>
            ${field('Change (%)', 'threshold', 0.01, 100, 2, 0.01)}
            ${field('Lookback (hours)', 'lookback', 1, 168, 24)}
            ${field('Spendable balance (%)', 'fraction', 1, 100, 10)}
            ${field('Check every (hours)', 'interval', 1, 719, 6)}
            ${field('Maximum fills', 'runs', 1, 120, 4)}
          </div>
          <p id="rule-preview"></p>
          <button class="submit">Activate rule</button>
          <small>Up to six rules per vault. Each checks in creation order and uses the remaining spendable balance. Rules stop before hour 720. Failed swaps are skipped.</small>
        </form>
      </div>
      <div class="desk-panel" data-pane="perps">
        <span class="label">Isolated margin · Simulation</span>
        <h3>${p ? (p.jupiter?.market ?? 'SOL') + ' perpetual' : guided ? 'SOL practice' : 'Jupiter Perps'}</h3>
        <div class="desk-summary"><span ${!p ? 'hidden' : ''}>Simulation mark <strong id="perp-price"></strong></span><span>Free margin <strong id="perp-free"></strong></span></div>
        <p id="realized"></p>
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
          <label for="contract">Market and price source</label>
          <select id="contract"></select>
          <div class="directions"><button type="button" data-side="long" aria-pressed="true">↗ Long</button><button type="button" data-side="short" aria-pressed="false">↘ Short</button></div>
          <div class="desk-grid">
            ${field('Margin (USDC)', 'margin', 1, 999999999, Math.max(1, Math.floor(Number(d.free) / 5000000)), 0.000001)}
            <label>Leverage <output id="multiplier"></output><input id="leverage" type="range" min="2" max="${cap}" value="${Math.min(3, cap)}"></label>
            ${field('Stop loss (%)', 'stop', 0, 89, 25)}
            ${field('Take profit (%)', 'take', 0, 1000, 50)}
          </div>
          <p id="perp-preview"></p>
          <div id="perp-offer" role="status" hidden></div>
          <button class="submit" id="open-perp">Preview Jupiter quote</button>
          <button type="button" class="inline" id="requote" hidden>Refresh quote</button>
        </form>`
              : contracts.length
                ? '<p>Trading is closed.</p>'
                : '<p>No perpetual markets were selected before hatch.</p>'
        }
        <small>One position per seat. The vote caps leverage at ${cap || '—'}×. Exits use net return on margin at each hourly mark. Zero disables a stop or target. A gap can cost the full margin. The season closes remaining positions.</small>
        <small id="perp-method"></small>
      </div>
      <div class="desk-panel" data-pane="log"><span class="label">Latest 20 events</span><h3>Strategy &amp; perpetual activity</h3><ol id="trade-log"></ol></div>
      <p id="desk-status" role="status"></p>`;
    const submit = (body) => send({ id: seat.id, revision: current.revision, ...body });
    const value = (id) => $(id).valueAsNumber;
    const sources = Object.keys(seat.holdings);
    function change() {
      const side = $('rule-side').value;
      $('rule-to').replaceChildren(
        ...(seat.pairs?.[side] ?? sources.filter((s) => s !== side)).map((s) => new Option(s, s)),
      );
      rulePreview();
    }
    function rulePreview() {
      const schedule = $('trigger').value === 'schedule';
      $('threshold').parentElement.hidden = $('lookback').parentElement.hidden = schedule;
      $('threshold').disabled = $('lookback').disabled = schedule;
      const symbol = $('rule-side').value === 'USDC' ? $('rule-to').value : $('rule-side').value;
      const text = schedule
        ? ''
        : ` Watch ${symbol} for a deviation of at least ${value('threshold')}% from ${['above', 'below'].includes($('trigger').value) ? 'its average over the prior ' + value('lookback') + ' hours' : 'its mark ' + value('lookback') + ' hours ago'}.`;
      $('rule-preview').textContent =
        `Swap ${value('fraction')}% of free ${$('rule-side').value} for ${$('rule-to').value} every ${value('interval')}h${schedule ? '' : ' if triggered'}.${text}`;
    }
    for (const [id, label] of Object.entries(triggers)) $('trigger').add(new Option(label, id));
    for (const symbol of sources) $('rule-side').add(new Option(symbol, symbol));
    $('rule-side').value = 'USDC';
    change();
    for(const option of root.querySelectorAll('[data-recipe]'))option.onclick=()=>{
      const trigger=option.dataset.recipe;
      $('rule-side').value=trigger==='rise'?'SOL':'USDC';
      change();
      $('rule-to').value=trigger==='rise'?'USDC':'SOL';
      $('trigger').value=trigger;
      $('fraction').value=10;
      $('threshold').value=2;
      $('interval').value=Math.min(trigger==='schedule'?24:6,Number($('interval').max));
      $('runs').value=7;
      $('lookback').value=24;
      rulePreview();
    };
    $('rule-side').onchange = change;
    $('rule-form').oninput = rulePreview;
    $('rule-form').onsubmit = (e) => {
      e.preventDefault();
      const trigger = $('trigger').value;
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
      if (!guided) for (const market of contracts) contract.add(new Option(market + ' / USDC · Jupiter', market));
      if (contracts.includes('SOL')) contract.add(new Option(league.historyStart ? 'SOL / USDC · Historical replay' : 'SOL / USDC · Offline practice', 'offline'));
      const local = () => contract.value === 'offline';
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
            ? `Exposure ${size.toFixed(2)} USDC.`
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
          market: local() ? 'SOL' : contract.value,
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
  if (!d.rules.length) $('rules-list').textContent = 'No active rules.';
  $('trade-log').replaceChildren(
    ...d.history.map(({ hour, text }) => {
      const li = document.createElement('li');
      li.textContent = 'H' + hour + ' · ' + text;
      return li;
    }),
  );
  if (!d.history.length) $('trade-log').textContent = 'No activity yet.';
}
