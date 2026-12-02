import { AGGREGATE_COINS } from './price-policy.mjs';
const tiers = {
  pro: { base: 'https://pro-api.coingecko.com/api/v3/', header: 'x-cg-pro-api-key' },
  demo: { base: 'https://api.coingecko.com/api/v3/', header: 'x-cg-demo-api-key' },
};

const mintPattern = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// Convert provider decimal strings without binary floating-point rounding.
export function decimalUsdToE18(value) {
  if (typeof value !== 'string' || value.length > 80) throw new Error('Invalid market price');
  const match = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,2}))?$/.exec(value);
  if (!match) throw new Error('Invalid market price');
  const fraction = match[2] || '';
  const exponent = Number(match[3] || 0);
  const shift = 18 + exponent - fraction.length;
  if (Math.abs(shift) > 80) throw new Error('Market price out of range');
  const digits = BigInt(match[1] + fraction);
  const scaled = shift >= 0 ? digits * 10n ** BigInt(shift) : digits / 10n ** BigInt(-shift);
  if (scaled <= 0n || scaled >= 10n ** 29n) throw new Error('Market price out of range');
  return scaled.toString();
}

export function createMarketClient({ apiKey, tier = 'pro', fetchImpl = fetch }) {
  const config = tiers[tier];
  if (!config || !apiKey) throw new Error('Set COINGECKO_API_KEY and a valid COINGECKO_API_TIER (pro or demo).');
  return {
    async prices(mints) {
      if (!Array.isArray(mints) || mints.length < 1 || mints.length > 100 || new Set(mints).size !== mints.length || mints.some(mint => typeof mint !== 'string' || !mintPattern.test(mint))) throw new RangeError('Provide 1–100 unique Solana mint addresses.');
      const onchainMints = mints.filter(mint => !Object.hasOwn(AGGREGATE_COINS, mint));
      const aggregateMints = mints.filter(mint => Object.hasOwn(AGGREGATE_COINS, mint));
      const headers = { [config.header]: apiKey, accept: 'application/json' };
      let attributes = {};
      if (onchainMints.length) {
      const url = new URL(`onchain/simple/networks/solana/token_price/${onchainMints.join(',')}`, config.base);
      // CoinGecko includes last_trade_timestamp when this option is enabled.
      // The quote layer still rejects stale or missing timestamps.
      url.searchParams.set('include_inactive_source', 'true');
      const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error(`Market provider returned HTTP ${response.status}.`);
      const body = await response.json();
      attributes = body?.data?.attributes;
      if (!attributes?.token_prices || typeof attributes.token_prices !== 'object') throw new Error('Invalid market response');
      }
      let aggregate = {};
      if (aggregateMints.length) {
        const url = new URL('simple/price', config.base);
        url.search = new URLSearchParams({ ids: aggregateMints.map(mint => AGGREGATE_COINS[mint]).join(','), vs_currencies: 'usd', include_last_updated_at: 'true' }).toString();
        const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error(`Market provider returned HTTP ${response.status}.`);
        aggregate = await response.json();
      }
      const fetchedAtMs = Date.now();
      const prices = mints.map(mint => {
        if (Object.hasOwn(AGGREGATE_COINS, mint)) {
          const coinId = AGGREGATE_COINS[mint], coin = aggregate?.[coinId];
          if (typeof coin?.usd !== 'number' || !Number.isFinite(coin.usd) || coin.usd <= 0 || !Number.isSafeInteger(coin.last_updated_at) || coin.last_updated_at <= 0 || !Number.isSafeInteger(coin.last_updated_at * 1000)) throw new Error(`Aggregate price unavailable for ${mint}`);
          const raw = String(coin.usd);
          return { mint, coinId, priceSource: 'coingecko-aggregate', rawUsd: raw, priceUsdE18: decimalUsdToE18(raw), lastUpdatedAtMs: coin.last_updated_at * 1000 };
        }
        const raw = attributes.token_prices[mint];
        if (typeof raw !== 'string') throw new Error(`Price unavailable for ${mint}`);
        const timestamp = attributes.last_trade_timestamp?.[mint];
        const parsed = typeof timestamp === 'string' && /^\d{1,12}$/.test(timestamp) ? Number(timestamp) * 1000 : null;
        const lastTradeAtMs = parsed !== null && Number.isSafeInteger(parsed) ? parsed : null;
        return { mint, priceSource: 'coingecko-onchain', rawUsd: raw, priceUsdE18: decimalUsdToE18(raw), lastTradeAtMs };
      });
      return { source: 'coingecko-solana-paper-v2', fetchedAtMs, prices };
    },
    async search(query) {
      const trimmed = query.trim();
      if (trimmed.length < 2 || trimmed.length > 80) throw new RangeError('Search must contain 2–80 characters.');
      const url = new URL('onchain/search/pools', config.base);
      url.search = new URLSearchParams({ query: trimmed, network: 'solana', include: 'base_token,quote_token' }).toString();
      const response = await fetchImpl(url, { headers: { [config.header]: apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error(`Market provider returned HTTP ${response.status}.`);
      const body = await response.json();
      const related = new Set();
      for (const pool of Array.isArray(body.data) ? body.data : []) {
        for (const side of ['base_token', 'quote_token']) {
          const id = pool?.relationships?.[side]?.data?.id;
          if (typeof id === 'string' && id.startsWith('solana_')) related.add(id);
        }
      }
      const seen = new Set();
      const tokens = [];
      for (const item of Array.isArray(body.included) ? body.included : []) {
        const a = item?.attributes;
        if (item?.type !== 'token' || !related.has(item.id) || !a || typeof a.address !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a.address) || seen.has(a.address)) continue;
        if (typeof a.name !== 'string' || typeof a.symbol !== 'string') continue;
        seen.add(a.address);
        tokens.push({ mint: a.address, name: a.name, symbol: a.symbol });
      }
      return { source: 'CoinGecko onchain pools (Solana mainnet market data)', fetchedAt: new Date().toISOString(), tokens };
    },
  };
}
