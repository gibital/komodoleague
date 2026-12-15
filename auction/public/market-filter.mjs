export function isStable(coin) {
  return coin.symbol === 'USDC' || !!coin.groups?.includes('Stablecoin');
}

export function bounds(low, high) {
  const min = low === '' ? 0 : Number(low);
  const max = high === '' ? Infinity : Number(high);
  if (!Number.isFinite(min) || (high !== '' && !Number.isFinite(max)) || min < 0 || max < min) return null;
  return { min, max, active: low !== '' || high !== '' };
}

export function accepts(coin, stable, range) {
  if (!range) return false;
  if (stable === 'Stablecoins' && !isStable(coin)) return false;
  if (stable === 'Non-stable' && isStable(coin)) return false;
  return !range.active || (Number.isFinite(coin.risk) && range.min <= coin.risk && coin.risk <= range.max);
}
