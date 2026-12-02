// A coin-price update is not a trade timestamp. Only the two explicit, canonical
// mappings below may use CoinGecko's aggregate coin feed in paper simulations.
export const AGGREGATE_COINS = Object.freeze({
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'usd-coin',
  So11111111111111111111111111111111111111112: 'solana',
});
// These identifiers are immutable descriptions of a paper valuation policy.
// Future policy changes must use a new identifier and retain old implementations.
export const CURRENT_PRICE_POLICY = 'coingecko-solana-paper-v2';
export function marketSourceAllowed(source) {
  return source === 'coingecko-onchain-solana-mainnet' || source === 'coingecko-solana-paper-v2';
}
export function priceObservation(price) {
  if (price?.priceSource === 'coingecko-aggregate') {
    if (!Object.hasOwn(AGGREGATE_COINS, price.mint) || price.coinId !== AGGREGATE_COINS[price.mint]) return { time: null, kind: 'invalid' };
    return { time: price.lastUpdatedAtMs, kind: 'aggregate-update' };
  }
  if (price && (price.priceSource === undefined || price.priceSource === 'coingecko-onchain')) return { time: price.lastTradeAtMs, kind: 'onchain-trade' };
  return { time: null, kind: 'invalid' };
}
