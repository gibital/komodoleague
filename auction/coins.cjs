// CoinGecko discovery metadata is separate from the simulated market.
// Freeze one list per room so new listings never change an existing season.
const { readFileSync, writeFileSync, mkdirSync, renameSync } = require('node:fs');
const { join } = require('node:path');
const { metadataOnly } = require('./token-policy.cjs');
const { address } = require('@solana/kit');
const file = join(__dirname, '../artifacts/auction-coins.json');
const { seatLimit } = require('./public/weights.mjs');
const screening = { reserve: 100000, volume: 50000, history: 30 };
const core = ['SOL', 'USDC', 'SKR'];
const published = join(__dirname, '../artifacts/auction-markets.json');
function eligible(data, report) {
  if (!data.screening || !data.asOf || report.asOf !== data.asOf ||
      !core.every((symbol, i) => data.coins[i]?.symbol === symbol)) throw Error('Mismatched route snapshot');
  const coins = [];
  for (const c of data.coins) {
    const r = report.entries[c.mint];
    if (!r || r.reason || !['SOL','USDC'].includes(r.base) || r.base === c.symbol ||
        !r.buyPool || !r.sellPool || !r.buyVenue || !r.sellVenue ||
        !(Date.parse(r.checkedAt) >= Date.parse(data.asOf))) continue;
    if (c.token2022 && !r.token2022) continue;
    if (r.token2022) {
      const whirlpool = String(require('./seats.cjs').WHIRLPOOL);
      if (!metadataOnly(r.extensions) || core.includes(c.symbol) ||
          r.buyVenue !== whirlpool || r.sellVenue !== whirlpool) continue;
    }
    coins.push({...c, ...(r.token2022 ? {token2022:true, extensions:r.extensions} : {}), route: {base: r.base, checkedAt: r.checkedAt}});
  }
  if (!core.every((symbol, i) => coins[i]?.symbol === symbol))
    throw Error('Missing two-way route for a default asset. Keeping previous snapshot.');
  return {...data, liquid: data.coins.length, coins, routes: true, limit: seatLimit};
}
function publish(data, report) {
  const checked = eligible(data, report);
  writeFileSync(published + '.tmp', JSON.stringify(checked));
  renameSync(published + '.tmp', published);
  return checked.coins.length;
}
function catalog() {
  try {
    const data = JSON.parse(readFileSync(published, 'utf8'));
    if (!data.routes || !core.every((s,i) => data.coins[i]?.symbol === s) ||
        !data.coins.every(c => c.route?.base && c.route?.checkedAt && (!c.token2022 || metadataOnly(c.extensions)))) throw Error('Invalid season snapshot');
    return data;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    // A dated subset of previously checked pairs for offline rehearsals.
    return { asOf: null, routes: true, coins: require('./practice-coins.json'), limit: seatLimit };
  }
}
function volatility(series) {
  if (!Array.isArray(series) || series.length < 24 || !series.every(n => Number.isFinite(n) && n > 0)) return null;
  const returns = series.slice(1).map((n, i) => Math.log(n / series[i]));
  const mean = returns.reduce((a, b) => a + b) / returns.length;
  return Number((100 * Math.sqrt(returns.reduce((a, n) => a + (n-mean)**2, 0) / returns.length)).toFixed(3));
}
function assemble(list, markets) {
  const platform = new Map(list.map(c => [c.id, c.platforms?.solana]));
  const coins = new Map();
  const seen = new Set();
  const fixed = new Map([['solana', 'SOL'], ['usd-coin', 'USDC'], ['seeker', 'SKR']]);
  for (const row of markets) {
    const symbol = row.symbol.toUpperCase();
    const mint = symbol === 'SOL' ? 'So11111111111111111111111111111111111111112' : platform.get(row.id);
    if (!mint || seen.has(mint) || coins.has(symbol) || !/^[A-Z0-9]{1,12}$/.test(symbol) ||
        (core.includes(symbol) && fixed.get(row.id) !== symbol) || !(row.total_volume > 0)) continue;
    try { address(mint); } catch { continue; }
    const prices = row.sparkline_in_7d?.price ?? [];
    coins.set(symbol, {
      symbol, name: row.name.slice(0, 64), id: row.id, mint, cap: row.market_cap,
      price: row.current_price, day: row.price_change_percentage_24h_in_currency,
      week: row.price_change_percentage_7d_in_currency, month: row.price_change_percentage_30d_in_currency,
      circulating: row.circulating_supply, supply: row.total_supply, fdv: row.fully_diluted_valuation,
      athChange: row.ath_change_percentage, risk: volatility(prices),
      trend: prices.filter((_, i) => i % 3 === 0 || i === prices.length - 1),
    });
    seen.add(mint);
  }
  if (!core.every(s => coins.has(s))) throw Error('Missing default assets');
  return [...core.map(s => coins.get(s)), ...[...coins.values()].filter(c => !core.includes(c.symbol))];
}
function screen(candidates, tokens) {
  const byMint = new Map(tokens.map(t => [t.attributes.address, t.attributes]));
  const accepted = [];
  for (const c of candidates) {
    const data = byMint.get(c.mint);
    const reserve = Number(data?.total_reserve_in_usd);
    const volume = Number(data?.volume_usd?.h24);
    // A reported 30d return shows the coin has a comparison price.
    // It doesn't guarantee continuous history on this particular chain.
    if (![reserve, volume, c.month, c.price].every(Number.isFinite) || c.price <= 0 ||
        reserve < screening.reserve || volume < screening.volume) continue;
    accepted.push({ ...c, reserve, volume });
  }
  if (!core.every(s => accepted.some(c => c.symbol === s)))
    throw Error('Default coin failed screening. Keeping previous snapshot.');
  return accepted;
}
async function refresh() {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw Error('Set COINGECKO_API_KEY');
  const demo = process.env.COINGECKO_API_TIER === 'demo';
  async function get(path) {
    const res = await fetch('https://' + (demo ? 'api' : 'pro-api') + '.coingecko.com/api/v3/' + path,
      { headers: { [demo ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key']: key },
        redirect: 'error', signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw Error('CoinGecko HTTP ' + res.status);
    return res.json();
  }
  const list = await get('coins/list?include_platform=true');
  const markets = [];
  for (let page = 1; page <= 3; page++) {
    const batch = await get('coins/markets?vs_currency=usd&category=solana-ecosystem&per_page=250' +
      '&sparkline=true&price_change_percentage=24h,7d,30d&page=' + page);
    markets.push(...batch);
    if (batch.length < 250) break;
  }
  const candidates = assemble(list, markets);
  const tokens = [];
  const batchSize = demo ? 30 : 50;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const mints = candidates.slice(i, i + batchSize).map(c => c.mint);
    const data = await get('onchain/networks/solana/tokens/multi/' + mints.join(','));
    tokens.push(...data.data);
  }
  const coins = screen(candidates, tokens);
  const groups = {
    'stablecoins': 'Stablecoin', 'decentralized-finance-defi': 'DeFi', 'meme-token': 'Meme',
    'artificial-intelligence': 'AI', 'gaming': 'Gaming', 'real-world-assets-rwa': 'RWA',
    'liquid-staking-tokens': 'Liquid staking',
  };
  for (const c of coins) c.groups = [];
  for (const [id, label] of Object.entries(groups)) {
    const rows = await get('coins/markets?vs_currency=usd&per_page=250&category=' + id);
    const ids = new Set(rows.map(row => row.id));
    for (const c of coins) if (ids.has(c.id)) c.groups.push(label);
  }
  console.log('Screened', candidates.length, 'Solana mints from', markets.length, 'market records.');
  mkdirSync(join(__dirname, '../artifacts'), { recursive: true });
  writeFileSync(file + '.tmp', JSON.stringify({ asOf: new Date().toISOString(), screening, scanned: candidates.length, coins }));
  renameSync(file + '.tmp', file);
  console.log('CoinGecko ·', coins.length, 'Solana assets ready for Jupiter screening');
}
if (require.main === module) refresh().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { publish, eligible, catalog, assemble, screen, core, volatility };
