// Experimental future-engine input: USD values use the same E24 units as the
// paper ledger. This does not replace the hash-pinned historical trait engine.
const VALUE = /^(0|[1-9]\d{0,60})$/;
export function preciseEvolutionMetrics(samples) {
 if (!Array.isArray(samples) || samples.length < 1 || samples.length > 1000) throw new Error('Invalid precise evolution history');
 let lastTime = -1;
 const values = samples.map(sample => {
  if (!Number.isSafeInteger(sample?.time) || sample.time < 0 || sample.time <= lastTime || typeof sample.valueUsdE24 !== 'string' || !VALUE.test(sample.valueUsdE24)) throw new Error('Invalid precise evolution sample');
  lastTime = sample.time;
  return BigInt(sample.valueUsdE24);
 });
 const first = values[0];
 if (first === 0n) throw new Error('Starting value must be positive');
 let peak = first, drawdown = 0n, absoluteReturns = 0n, undefinedReturn = false;
 for (let i = 1; i < values.length; i++) {
  const current = values[i], previous = values[i - 1];
  if (current > peak) peak = current;
  const currentDrawdown = (peak - current) * 10000n / peak;
  if (currentDrawdown > drawdown) drawdown = currentDrawdown;
  if (previous === 0n) {
   // A move from zero to a positive value has no finite percentage return.
   if (current > 0n) undefinedReturn = true;
  } else {
   const delta = current - previous;
   absoluteReturns += (delta < 0n ? -delta : delta) * 10000n / previous;
  }
 }
 return {
  version: 1,
  returnBps: ((values.at(-1) - first) * 10000n / first).toString(),
  volatilityBps: undefinedReturn ? null : (values.length > 1 ? absoluteReturns / BigInt(values.length - 1) : 0n).toString(),
  maxDrawdownBps: Number(drawdown),
  volatilityUnavailableReason: undefinedReturn ? 'zero-to-positive' : null,
 };
}
