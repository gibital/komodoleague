import { bounds, accepts, isStable } from './market-filter.mjs';
export { isStable };
export const compact = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1,
});
const price = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD', maximumSignificantDigits: 5});
const quantity = new Intl.NumberFormat('en-US', {notation:'compact', maximumFractionDigits: 2});
const $ = id => document.getElementById(id);
export function item(tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}

const columns = {
  name: 'Coin', price: 'Price', day: '24h', week: '7d', cap: 'Market cap',
  reserve: 'Reserves', volume: '24h vol.', risk: 'Volatility',
};
function format(key, value) {
  if (!Number.isFinite(value)) return '—';
  if (key === 'price') return price.format(value);
  if (['day','week','month','athChange','risk'].includes(key))
    return (key !== 'risk' && value > 0 ? '+' : '') + value.toFixed(2) + '%';
  if (['circulating','supply'].includes(key)) return quantity.format(value);
  return compact.format(value);
}
function chart(series, large = false) {
  if (!series?.length || !series.every(Number.isFinite)) return item('span', '—');
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path = document.createElementNS(svg.namespaceURI, 'polyline');
  const low = Math.min(...series), high = Math.max(...series);
  const width = large ? 600 : 82, height = large ? 108 : 32;
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Price range ' + price.format(low) + ' to ' + price.format(high));
  svg.setAttribute('class', series.at(-1) >= series[0] ? 'positive' : 'negative');
  const points = series.map((n,i) => {
    const x = i * width / Math.max(1, series.length - 1);
    const y = high === low ? height / 2 : 3 + (high - n) / (high - low) * (height - 6);
    return x.toFixed(1) + ',' + y.toFixed(1);
  });
  path.setAttribute('points', points.join(' '));
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke','currentColor');
  path.setAttribute('stroke-width',large ? '2.5' : '1.6');
  const area = document.createElementNS(svg.namespaceURI, 'polygon');
  area.setAttribute('points', '0,' + height + ' ' + points.join(' ') + ' ' + width + ',' + height);
  area.setAttribute('fill','currentColor');
  area.setAttribute('opacity','0.09');
  path.setAttribute('stroke-linejoin','round');
  svg.append(area, path);
  return svg;
}
export function dataCredit() {
  const link = item('a', 'Powered by CoinGecko API', 'data-credit');
  link.href = 'https://www.coingecko.com/en/api/';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}
function research(c, asOf, historical) {
  const panel = $('research');
  const head = item('div', '', 'flex');
  const close = item('button','Close ×','inline');
  close.onclick = () => panel.close();
  head.append(item('h3', c.name + ' · ' + c.symbol), close);
  panel.replaceChildren(head);
  if (asOf) panel.append(dataCredit(), ' · ' + new Date(asOf).toLocaleDateString());
  if (c.groups?.length) panel.append(item('p', c.groups.join(' · ')));
  if (c.trend?.length) {
    const line = item('div', '', 'price-line');
    const periods = item('div', '', 'market-tabs');
    const output = item('output', '');
    function plot(days) {
      const points = days === 1 ? c.trend.slice(-9) : c.trend;
      line.replaceChildren(chart(points, true));
      const show = i => {
        const hours = Math.round((points.length - 1 - i) * days * 24 / Math.max(1, points.length - 1));
        output.textContent = price.format(points[i]) + ' · ' + (hours ? 'about ' + hours + 'h before snapshot' : 'last sample');
      };
      const slider = item('input','');
      slider.type = 'range';
      slider.min = '0';
      slider.max = slider.value = String(points.length - 1);
      slider.setAttribute('aria-label','Historical price sample');
      slider.oninput = () => show(Number(slider.value));
      line.append(slider);
      show(points.length - 1);
      for (const button of periods.children) button.setAttribute('aria-pressed', String(button.dataset.days === String(days)));
    }
    for (const days of [1,7]) {
      const b = item('button', days === 1 ? '24h' : '7 days');
      b.dataset.days = days;
      b.onclick = () => plot(days);
      periods.append(b);
    }
    plot(7);
    panel.append(periods,line,output);
  }
  const dl = item('dl','');
  for (const [key,title] of Object.entries({...columns, month:'30d', fdv:'Fully diluted', circulating:'Circulating',
    supply:'Total supply', athChange:'From all-time high'})) {
    if (key === 'name' || !Number.isFinite(c[key])) continue;
    dl.append(item('dt',title),item('dd',format(key,c[key])));
  }
  panel.append(dl);
  if (c.mint) panel.append(item('small','Solana mint'),item('code',c.mint));
  if (c.id) {
    const link = item('a','Project on CoinGecko ↗','inline');
    link.href = 'https://www.coingecko.com/en/coins/' + encodeURIComponent(c.id);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    panel.append(link);
  }
  panel.append(item('p', c.equity ?
    'xStock · Historical simulation only. Each unit tracks the CoinGecko token price. No separate dividend credit, live custody or share ownership.' : c.route ?
    'Jupiter · Buy and sell builds against ' + c.route.base + ' passed the vault decoder on ' +
      new Date(c.route.checkedAt).toLocaleString() + '. Live execution is unverified.' :
    'Discovery data only. Trading uses simulated prices. No live route has been verified.'));
  if (historical) panel.append(item('p','Historical USD prices and global volume at the start of this replay. Swaps use the hourly USDC exchange rate.'));
  panel.showModal();
}

export function markets(catalog, draft, toggle, blocked, colors) {
  const { coins, asOf, screening } = catalog;
  const watchKey = 'komodo:watchlist';
  const watch = new Set();
  try {
    const prior = JSON.parse(localStorage.getItem(watchKey));
    if (Array.isArray(prior)) for (const mint of prior) watch.add(mint);
  } catch { /* A blocked browser store still permits a session watchlist. */ }
  const key = c => c.mint || c.symbol;
  const filters = {
    All: () => true, '★ Watchlist': c => watch.has(key(c)), Selected: c => draft.inputs.has(c.symbol),
  };
  const equities = coins.filter(c=>c.equity).length;
  if (equities) filters.Equities = c => c.equity;
  if (asOf) {
    filters.Gainers = c => c.day > 0;
    filters.Losers = c => c.day < 0;
    filters['High volatility'] = c => c.risk != null && c.risk >= threshold;
  }
  const risks = coins.map(c => c.risk).filter(Number.isFinite).sort((a,b) => a-b);
  const threshold = risks[Math.floor(risks.length * .75)];
  const type = $('stable-filter');
  for (const mode of ['Any','Non-stable','Stablecoins']) {
    const b = item('button',mode);
    b.onclick = () => { draft.stable = mode; browse(true); };
    type.append(b);
  }
  $('show-filters').onclick = () => {
    const panel = $('market-filters');
    panel.hidden = !panel.hidden;
    draft.openFilters = !panel.hidden;
    $('show-filters').setAttribute('aria-expanded',String(draft.openFilters));
  };
  if (draft.openFilters) $('show-filters').click();
  $('vol-filter').hidden = !risks.length;
  $('vol-min').value = draft.low;
  $('vol-max').value = draft.high;
  $('vol-min').oninput = $('vol-max').oninput = () => {
    draft.low = $('vol-min').value;
    draft.high = $('vol-max').value;
    browse(true);
  };
  $('clear-filters').onclick = () => {
    draft.low = draft.high = draft.search = '';
    draft.filter = 'All';
    draft.stable = 'Any';
    $('vol-min').value = $('vol-max').value = $('coin-search').value = '';
    browse(true);
  };
  $('coin-search').value = draft.search;
  $('coin-search').oninput = e => { draft.search = e.target.value; browse(true); };
  const info = $('source');
  if (asOf) {
    const credit = item('span','');
    info.append(credit);
    credit.append(dataCredit(), catalog.historical ? ' · Replay from ' + asOf.slice(0,10) + ' UTC' :
      ' · ' + new Date(asOf).toLocaleDateString('en-GB', {day:'numeric', month:'short', year:'numeric'}));
    const more = item('details','');
    more.append(item('summary','Market criteria'));
    more.append(item('p',catalog.historical ? '30-day replay from ' + asOf.slice(0,10) + ' UTC · Global volume · Eligibility screened ' + catalog.screenedAt.slice(0,10) : 'Snapshot ' + new Date(asOf).toLocaleString() + ' · Trading prices are simulated.'));
    more.append(item('p',screening ?
      'From ' + catalog.scanned + ' Solana mints, we require at least ' + compact.format(screening.reserve) +
      ' in token-side reserves across Solana pools, ' + compact.format(screening.volume) +
      ' in 24h Solana volume and a 30-day comparison price. Reserves do not guarantee execution. Category coverage is partial.' :
      'This older season uses global volume and has no Solana liquidity screen.'));
    more.append(item('p','Volatility is the standard deviation of hourly log returns over seven days. High volatility is the top quarter of this list. Select a coin name for more data.'));
    if (catalog.routes) more.append(item('p', catalog.liquid + ' passed the liquidity and history checks. ' +
      (coins.length - equities) + ' also passed the vault’s token and two-way Jupiter route checks through SOL or USDC at about $1,000. ' +
      'We require at most 1% impact each way and at most 2% round-trip loss. Saved portfolios are tested in a local vault. Live execution is unverified.'));
    if (equities) more.append(item('p',equities + ' xStocks are separate replay markets. We match Solana mints to issuer records and use complete hourly token prices. The vault route and liquidity screen applies to crypto only.'));
    $('market-filters').append(more);
  } else info.textContent = 'Offline practice list · Simulated trading prices.';
  $('watchlist').onclick = () => {
    draft.filter = draft.filter === '★ Watchlist' ? 'All' : '★ Watchlist';
    if (draft.filter !== 'All' && !$('candidates').classList.contains('expanded')) $('more-columns').click();
    browse(true);
  };
  for (const name of Object.keys(filters)) {
    if (name === '★ Watchlist') continue;
    const button = item('button', name);
    button.onclick = () => {
      draft.filter = name;
      if (name === 'Losers' || name === 'Gainers') { draft.sort = 'day'; draft.direction = name === 'Losers' ? 1 : -1; }
      if (name === 'High volatility') { draft.sort = 'risk'; draft.direction = -1; }
      browse(true);
    };
    $('market-tabs').append(button);
  }
  const header = $('headings');
  const fields = Object.keys(columns).filter(k => k === 'name' || coins.some(c => Number.isFinite(c[k])));
  const matchesLabel = item('span', '');
  matchesLabel.id = 'matches';
  matchesLabel.setAttribute('aria-live', 'polite');
  header.append(item('th','★'));
  for (const field of fields) {
    const th = item('th','');
    th.dataset.field = field;
    const b = item('button','');
    b.onclick = () => {
      draft.direction = draft.sort === field ? -draft.direction : field === 'name' ? 1 : -1;
      draft.sort = field;
      browse(true);
    };
    if (field === 'name') th.append(matchesLabel);
    th.append(b);
    header.append(th);
  }
  const trend = coins.some(c=>c.trend?.length);
  $('more-columns').hidden = !trend && fields.every(f => ['name', 'day'].includes(f));
  if (trend) header.append(item('th','7d trend'));
  header.append(item('th','Pick'));
  function browse(reset = false) {
    $('watchlist').setAttribute('aria-pressed', String(draft.filter === '★ Watchlist'));
    for (const b of $('market-tabs').children) b.setAttribute('aria-pressed',String(b.textContent === draft.filter));
    for (const th of header.querySelectorAll('[data-field]')) {
      const field = th.dataset.field;
      const active = draft.sort === field;
      th.firstChild.textContent = (field === 'volume' && catalog.historical ? 'Global vol. 24h' : columns[field]) + (active ? (draft.direction > 0 ? ' ↑' : ' ↓') : '');
      th.setAttribute('aria-sort', !active ? 'none' : draft.direction > 0 ? 'ascending' : 'descending');
    }
    const range = bounds(draft.low,draft.high);
    const valid = range && !$('vol-min').validity.badInput && !$('vol-max').validity.badInput;
    for (const b of type.children) b.setAttribute('aria-pressed', String(b.textContent === draft.stable));
    const count = Number(draft.filter !== 'All') + Number(draft.stable !== 'Any') + Number(draft.low !== '' || draft.high !== '');
    $('filter-count').textContent = count ? String(count) : '';
    $('filter-help').textContent = !valid ? 'Use positive values or zero. The maximum must be at least the minimum.' :
      (risks.length ? 'Hourly volatility over seven days, in percent. Leave either end blank for no limit. ' : '') +
      'Stablecoin labels follow the season snapshot. Filtering never removes a pick.';
    $('filter-help').classList.toggle('negative', !valid);
    const query = draft.search.toLowerCase().trim();
    const matches = coins.filter(c => valid && filters[draft.filter](c) && accepts(c,draft.stable,range)
      && [c.name,c.symbol,c.mint].some(v=>v?.toLowerCase().includes(query))).sort((a,b) => {
        const field = draft.sort;
        if (field === 'featured') return 0;
        if (field === 'name') return draft.direction * a.symbol.localeCompare(b.symbol);
        if (a[field] == null || b[field] == null) return Number(a[field] == null) - Number(b[field] == null);
        return draft.direction * (a[field] - b[field]);
      });
    matchesLabel.textContent = matches.length + (matches.length === 1 ? ' market' : ' markets');
    const table = $('candidates');
    const scroll = reset ? 0 : table.scrollTop;
    const rows = document.createDocumentFragment();
    for (const c of matches) {
      const tr = item('tr','');
      const cell = (child, field) => {
        const td = item('td','');
        if (field) td.dataset.field = field;
        td.append(child);
        tr.append(td);
      };
      const selected = draft.inputs.has(c.symbol);
      tr.classList.toggle('picked',selected);
      const star = item('button',watch.has(key(c)) ? '★' : '☆','star');
      star.setAttribute('aria-label','Watch ' + c.symbol);
      star.setAttribute('aria-pressed',String(watch.has(key(c))));
      star.onclick = () => {
        if (watch.has(key(c))) watch.delete(key(c)); else watch.add(key(c));
        try { localStorage.setItem(watchKey,JSON.stringify([...watch])); } catch { /* session only */ }
        browse();
      };
      cell(star);
      const name = item('button',c.symbol,'market-name');
      name.style.setProperty('--c', colors.get(c.symbol));
      name.dataset.badge = c.symbol.slice(0, 2);
      name.append(item('small',c.name));
      name.title = 'Inspect ' + c.name;
      if (c.token2022) name.insertBefore(item('span','Token-2022','stable-tag'),name.firstElementChild);
      if (isStable(c)) name.insertBefore(item('span','Stable','stable-tag'),name.firstElementChild);
      name.onclick = () => research(c, asOf, catalog.historical);
      cell(name);
      for (const f of fields.slice(1)) {
        const value = c[f];
        cell(item('span', format(f,value), ['day','week'].includes(f) && value ? (value > 0 ? 'positive' : 'negative') : ''), f);
      }
      if (trend) cell(chart(c.trend));
      const add = item('button', '', 'candidate');
      // Use a square drawing area independent of the typeface and line height.
      add.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
        (selected ? 'M4 10.5 8 14.5 16 5.5' : 'M4 10H16 M10 4V16') + '"/></svg>';
      const reason = blocked(c.symbol);
      if (selected && reason) {
        add.querySelector('path').setAttribute('d', 'M5 9h10v8H5z M7 9V6a3 3 0 0 1 6 0v3 M10 12v2');
      }
      add.disabled = Boolean(reason);
      add.title = reason || (selected ? 'Remove ' : 'Add ') + c.symbol;
      add.setAttribute('aria-label',reason ? c.symbol + ' · ' + reason : add.title);
      add.setAttribute('aria-pressed',String(selected));
      add.onclick = () => toggle(c.symbol);
      cell(add);
      rows.append(tr);
    }
    $('market-body').replaceChildren(rows);
    $('empty-markets').hidden = !!matches.length;
    $('empty-markets').textContent = draft.filter === '★ Watchlist' && !watch.size
      ? 'Your watchlist is empty. Turn off Watchlist and star coins in the detailed table.'
      : 'No matches. Adjust your filters or search.';
    table.scrollTop = scroll;
  }
  browse();
  return browse;
}
