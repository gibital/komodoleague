import { createPaperPortfolio } from './paper-trading.mjs';
import { marketSourceAllowed, priceObservation } from './price-policy.mjs';
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const PRICE = /^[1-9][0-9]{0,28}$/;

export function validateAllocations(bracketUsdc, allocations) {
  if (!Number.isSafeInteger(bracketUsdc) || bracketUsdc < 50 || bracketUsdc > 10000 || !Array.isArray(allocations) || allocations.length < 1 || allocations.length > 100) throw new Error('Invalid allocation');
  const mints = new Set();
  let total = 0;
  for (const a of allocations) {
    if (!a || typeof a.mint !== 'string' || !MINT.test(a.mint) || mints.has(a.mint) || !Number.isSafeInteger(a.basisPoints) || a.basisPoints < 1 || a.basisPoints > 10000 || bracketUsdc * a.basisPoints < Math.max(100, bracketUsdc) * 100) throw new Error('Invalid or below-minimum allocation');
    mints.add(a.mint); total += a.basisPoints;
  }
  if (total !== 10000 || !mints.has(USDC)) throw new Error('Allocations must total 100% and include USDC');
}

// All entries in a bracket use one immutable start snapshot, fetched shortly after start.
export function initialPortfolio(bracketUsdc, allocations, snapshot, startsAtMs) {
  validateAllocations(bracketUsdc, allocations);
  if (!snapshot || !marketSourceAllowed(snapshot.source) || !Number.isSafeInteger(snapshot.fetchedAtMs) || snapshot.fetchedAtMs < startsAtMs || snapshot.fetchedAtMs >= startsAtMs + 30000 || !Array.isArray(snapshot.prices)) throw new Error('Invalid starting snapshot');
  let dustE24 = 0n;
  const balances = {};
  for (const a of allocations) {
    const matches = snapshot.prices.filter(p => p.mint === a.mint);
    const price = matches[0];
    const observedAt = priceObservation(price).time;
    if (matches.length !== 1 || !PRICE.test(price.priceUsdE18 || '') || !Number.isSafeInteger(observedAt) || observedAt > snapshot.fetchedAtMs || snapshot.fetchedAtMs - observedAt > 900000) throw new Error('Starting price missing or stale');
    const priceE18 = BigInt(price.priceUsdE18);
    const targetE24 = BigInt(bracketUsdc) * 10n ** 24n * BigInt(a.basisPoints) / 10000n;
    const units = targetE24 / priceE18;
    if (units === 0n) throw new Error('Starting allocation rounds to zero');
    balances[a.mint] = units.toString();
    dustE24 += targetE24 - units * priceE18;
  }
  const cashPrice = BigInt(snapshot.prices.find(p => p.mint === USDC).priceUsdE18);
  balances[USDC] = (BigInt(balances[USDC]) + dustE24 / cashPrice).toString();
  return { ...createPaperPortfolio({ selectedMints: allocations.map(a => a.mint), balances }), startSnapshotId: snapshot.id, initialAllocations: allocations.map(a => ({ ...a })) };
}
