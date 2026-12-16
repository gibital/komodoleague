// Unsigned Jupiter Perps previews. Never forward a player's address or retain
// a returned transaction. A confirmed quote affects only the local rehearsal.
const { generateKeyPairSync } = require('node:crypto');
const { getAddressDecoder } = require('@solana/kit');
const { check, Invalid } = require('./identity.cjs');
const { mark } = require('./prices.cjs');
const markets = Object.freeze({
  SOL: 'So11111111111111111111111111111111111111112',
  BTC: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh',
  ETH: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
});
const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const base = 'https://perps-api.jup.ag/v1/';
const allowed = (bid) => bid.perpMarkets ?? ['SOL'];
function validateMarkets(list) {
  check(
    Array.isArray(list) &&
      list.length <= 3 &&
      new Set(list).size === list.length &&
      list.every((m) => typeof m === 'string' && Object.hasOwn(markets, m)),
    'Select valid perpetual markets.',
  );
  return Object.keys(markets).filter((m) => list.includes(m));
}
// Jupiter returns decimal USD strings and raw integer size. Never accept
// the older integer-USD schema as decimal dollars. Fail on schema drift.
function decimal(value, digits = 6) {
  if (typeof value !== 'string' || !/^\d{1,12}(\.\d{1,18})?$/.test(value)) throw Error('Invalid decimal');
  const [whole, frac = ''] = value.split('.');
  return BigInt(whole + frac.padEnd(digits, '0').slice(0, digits));
}
async function preview({ market, side, collateral, leverage }, transport = fetch) {
  check(
    typeof market === 'string' && Object.hasOwn(markets, market) && ['long', 'short'].includes(side),
    'Invalid perpetual market.',
  );
  const marketMint = markets[market];
  const walletAddress = getAddressDecoder().decode(
    generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(-32),
  );
  const request = {
    walletAddress,
    side,
    marketMint,
    inputMint: usdc,
    collateralMint: side === 'long' ? marketMint : usdc,
    collateralTokenDelta: collateral,
    leverage: String(leverage),
    maxSlippageBps: '100',
  };
  const signal = AbortSignal.timeout(8500);
  async function read(path, body) {
    const response = await transport(base + path, {
      signal,
      redirect: 'error',
      ...(body
        ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
        : {}),
    });
    if (!response.ok) throw Error('Jupiter unavailable');
    return response.json();
  }
  try {
    const [{ quote: q }, pool] = await Promise.all([
      read('positions/increase', request),
      read('pool-info?mint=' + marketMint),
    ]);
    if (
      !q ||
      q.side !== side ||
      q.collateralLessThanFees !== false ||
      typeof q.sizeUsdDeltaRaw !== 'string' ||
      !/^[1-9]\d{0,18}$/.test(q.sizeUsdDeltaRaw)
    )
      throw Error('Invalid position');
    const entry = decimal(q.entryPriceUsd),
      liquidation = decimal(q.liquidationPriceUsd);
    const size = BigInt(q.sizeUsdDeltaRaw),
      max = BigInt(collateral) * BigInt(leverage);
    const openFee = decimal(q.openFeeUsd),
      impact = decimal(q.priceImpactFeeUsd);
    // Percent with 6 fractional digits, i.e. one part in 100,000,000.
    const hourly = decimal(pool[side + 'BorrowRatePercent']),
      closeRate = decimal(pool.openFeePercent);
    const margin = BigInt(collateral),
      quoted = decimal(q.positionCollateralSizeUsd);
    if (
      !entry ||
      !liquidation ||
      (side === 'long' ? liquidation >= entry : liquidation <= entry) ||
      !size ||
      size > max ||
      size * 100n < max * 95n ||
      quoted > margin ||
      quoted * 100n < margin * 95n ||
      openFee + impact > margin / 5n ||
      hourly > 1000000n ||
      closeRate > 1000000n ||
      size > decimal(pool[side + 'AvailableLiquidity'])
    )
      throw Error('Invalid quote');
    // Jupiter can include conversion costs in the collateral delta. Count
    // only the excess over the explicitly quoted fees, never charge them twice.
    const conversion = margin - quoted - openFee - impact;
    return {
      market,
      conversion: String(conversion > 0n ? conversion : 0n),
      entry: String(entry),
      liquidation: String(liquidation),
      size: String(size),
      openFee: String(openFee),
      impact: String(impact),
      hourly: String(hourly),
      closeRate: String(closeRate),
    };
  } catch {
    throw new Invalid('No usable Jupiter quote. Check the margin and leverage, then retry.');
  }
}
// Freeze the quote, then follow the tournament's deterministic hourly return
// path. The demo can advance 720 hours in one click without future prices.
function price(position, hour, replay) {
  if (!position.jupiter) return mark(hour, 'SOL', replay);
  const market = position.jupiter.market;
  return (position.entry * mark(hour, market)) / mark(position.hour, market);
}
function fees(p, hour) {
  if (!p.jupiter) return (p.size * BigInt(12 + hour - p.hour) + 9999n) / 10000n;
  const q = p.jupiter;
  return (
    BigInt(q.openFee) +
    BigInt(q.impact) +
    BigInt(q.conversion ?? 0) +
    (p.size * (BigInt(q.closeRate) + BigInt(hour - p.hour) * BigInt(q.hourly)) + 99999999n) / 100000000n
  );
}
function liquidated(p, hour) {
  const current = price(p, hour),
    limit = BigInt(p.jupiter.liquidation);
  return p.side === 'long' ? current <= limit : current >= limit;
}
module.exports = { allowed, validateMarkets, preview, price, fees, liquidated };
