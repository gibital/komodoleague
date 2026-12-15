const MAX_U64 = (1n << 64n) - 1n;
function validateDecimals(decimals: number) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) throw new Error('Unsupported token precision');
}
// Decimal strings only: never pass token quantities through floating point.
export function parseTokenAmount(value: string, decimals: number): bigint {
  validateDecimals(decimals);
  if (typeof value !== 'string' || value.length > 40 || !/^\d+(?:\.\d+)?$/.test(value)) throw new Error('Invalid token amount');
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > decimals) throw new Error('Too many decimal places');
  const units = BigInt(whole) * 10n ** BigInt(decimals) + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
  if (units < 1n || units > MAX_U64) throw new Error('Token amount out of range');
  return units;
}
export function formatTokenAmount(units: bigint, decimals: number): string {
  validateDecimals(decimals);
  if (typeof units !== 'bigint' || units < 0n || units > MAX_U64) throw new Error('Token amount out of range');
  if (!decimals) return units.toString();
  const raw = units.toString().padStart(decimals + 1, '0');
  const whole = raw.slice(0, -decimals), fraction = raw.slice(-decimals).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}
