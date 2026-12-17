// Build a private, server-only archive. A single range call per mint supplies
// the seven days of research before the season and all 720 trading hours.
const { readFileSync, writeFileSync, renameSync, mkdirSync } = require('node:fs');
const { join, dirname } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { catalog, core, volatility } = require('./coins.cjs');
const file = join(__dirname, '../artifacts/auction-history.json');
const HOUR = 3600000, DAYS = 89, WARMUP = 168, END = 720;

function hourly(points, start, length) {
  const values = Array(length).fill(null);
  for (const [at, price] of points) {
    const index = Math.round((at - start) / HOUR);
    if (index >= 0 && index < length && Math.abs(at - start - index * HOUR) <= 900000 &&
        Number.isFinite(price) && price > 0) values[index] = price;
  }
  return values;
}

async function download() {
  const key = process.env.COINGECKO_API_KEY;
  const tier = process.env.COINGECKO_API_TIER;
  if (!key || !['pro','demo'].includes(tier)) throw Error('Set COINGECKO_API_KEY and COINGECKO_API_TIER.');
  const origin = tier === 'pro' ? 'https://pro-api.coingecko.com' : 'https://api.coingecko.com';
  const recent = process.argv.includes('--extend') ? load() : null;
  if (process.argv.includes('--extend') && !recent) throw Error('Build the recent archive first.');
  const to = recent?.start ?? Math.floor(Date.now() / (24 * HOUR)) * 24 * HOUR;
  const start = to - DAYS * 24 * HOUR;
  const series = {};
  for (const { id, symbol } of catalog().coins) {
    if (!id) throw Error('Refresh the CoinGecko market list before fetching history.');
    const url = new URL('/api/v3/coins/' + encodeURIComponent(id) + '/market_chart/range', origin);
    url.search = new URLSearchParams({ vs_currency: 'usd', from: start / 1000, to: to / 1000 });
    const response = await fetch(url, { headers: { ['x-cg-' + tier + '-api-key']: key },
      signal: AbortSignal.timeout(25000), redirect:'error' });
    if (!response.ok) throw Error(symbol + ' history returned HTTP ' + response.status);
    const { prices, market_caps, total_volumes } = await response.json();
    const sample = data => hourly(data, start, DAYS * 24 + 1);
    series[id] = { prices: sample(prices), caps: sample(market_caps), volumes: sample(total_volumes) };
    console.log(symbol, series[id].prices.filter(Boolean).length, 'hourly marks');
    if (recent) {
      if (!recent.series[id]) throw Error('Refresh recent history after the coin list changes.');
      for (const field of ['prices','caps','volumes'])
        series[id][field] = series[id][field].slice(0, -1).concat(recent.series[id][field]);
    }
    await wait(tier === 'demo' ? 2300 : 310);
  }
  const archive = { start, series };
  mkdirSync(dirname(file), { recursive:true });
  writeFileSync(file + '.tmp', JSON.stringify(archive));
  renameSync(file + '.tmp',file);
}

const { randomInt } = require('node:crypto');
const { mark } = require('./prices.cjs');
let cached;
function load() {
  if (cached) return cached;
  try {
    cached = JSON.parse(readFileSync(file, 'utf8'));
    return cached;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

// Sample only complete, common UTC windows. Never fill gaps with future marks
// or mix synthetic and historical assets in the same competition.
function pickHistory(catalog, archive = load(), draw = randomInt) {
  if (!archive || !catalog.asOf) return null;
  const rows = catalog.coins.map(c => archive.series[c.id]);
  if (!core.every((symbol, i) => catalog.coins[i]?.symbol === symbol && rows[i])) return null;
  const starts = [];
  for (let i = WARMUP; i + END < rows[0].prices.length; i += 24) {
    const eligible = rows.map(row => row?.prices.length > i + END &&
      row.prices.slice(i - WARMUP, i + END + 1).every(p => Number.isFinite(p) && p > 0));
    if (eligible.slice(0, core.length).every(Boolean) &&
        eligible.filter(Boolean).length >= Math.min(catalog.limit, rows.length))
      starts.push({ index:i, eligible });
  }
  if (!starts.length) return null;
  const { index, eligible } = starts[draw(starts.length)];
  const start = archive.start + index * HOUR;
  const replay = { start, prices: {} };
  const usd = rows[core.indexOf('USDC')].prices;
  const coins = catalog.coins.filter((_, n) => eligible[n]).map(coin => {
    const { prices, caps, volumes } = archive.series[coin.id];
    const prior = prices.slice(index - WARMUP, index + 1);
    const change = hours => 100 * (prices[index] / prices[index - hours] - 1);
    // USDC is the accounting currency. Keep sub-micro prices (e.g. BONK).
    replay.prices[coin.symbol] = BigInt64Array.from(prices.slice(index, index + END + 1),
      (price, h) => BigInt(Math.round(price / usd[index + h] * 1e12)));
    const { symbol, id, name, mint, route, groups, token2022, extensions, equity } = coin;
    return { symbol, id, name, mint, route, groups, token2022, extensions, equity,
      cap: caps[index], volume: volumes[index], price: prices[index], day: change(24), week: change(168),
      risk: volatility(prior), trend: prior.filter((_, i) => i % 3 === 0) };
  });
  const openingRate = String(mark(0, 'SOL', replay));
  return { replay, catalog: { ...catalog, coins, openingRate, screenedAt:catalog.asOf,
    asOf:new Date(start).toISOString(), historical:true } };
}
function replaySeason(catalog) {
  const archive=load();
  const extended=require('./equities.cjs').extend(catalog,archive);
  return extended ? pickHistory(...extended) ?? pickHistory(catalog,archive) : pickHistory(catalog,archive);
}
module.exports = { pickHistory, hourly, replaySeason };
if (require.main === module) download().catch(error => { console.error(error.message); process.exitCode=1; });
