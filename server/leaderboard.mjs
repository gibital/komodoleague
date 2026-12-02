import { marketSourceAllowed, priceObservation } from './price-policy.mjs';
// Paper-only settlement with a single, immutable end-of-tournament price snapshot.
const PRICE = /^[1-9][0-9]{0,28}$/;
const BALANCE = /^(0|[1-9][0-9]{0,29})$/;
export function rankPortfolios(bracketUsdc, entries, snapshot, endsAtMs) {
  if (!Number.isSafeInteger(bracketUsdc) || bracketUsdc <= 0 || !Array.isArray(entries) || !entries.length || !snapshot || !marketSourceAllowed(snapshot.source) || !Number.isSafeInteger(snapshot.fetchedAtMs) || snapshot.fetchedAtMs < endsAtMs || snapshot.fetchedAtMs >= endsAtMs + 30000 || !Array.isArray(snapshot.prices)) throw new Error('Invalid settlement input');
  const initial = BigInt(bracketUsdc) * 10n ** 24n;
  const rows = entries.map(entry => {
    if (!entry.portfolio || !entry.portfolio.selectedMints?.length) throw new Error('Tournament contains an inactive entry');
    let total = 0n;
    for (const mint of entry.portfolio.selectedMints) {
      const value = entry.portfolio.balances[mint];
      if (typeof value !== 'string' || !BALANCE.test(value)) throw new Error('Invalid portfolio balance');
      if (value === '0') continue;
      const matches = snapshot.prices.filter(p => p.mint === mint), price = matches[0];
      const observedAt = priceObservation(price).time;
      if (matches.length !== 1 || !PRICE.test(price.priceUsdE18 || '') || !Number.isSafeInteger(observedAt) || observedAt > snapshot.fetchedAtMs || snapshot.fetchedAtMs - observedAt > 900000) throw new Error('Settlement price missing or stale');
      total += BigInt(value) * BigInt(price.priceUsdE18);
    }
    return { entryId: entry.id, owner: entry.owner, valueUsdE24: total.toString(), returnBps: ((total - initial) * 10000n / initial).toString() };
  });
  rows.sort((a, b) => {
    const av = BigInt(a.valueUsdE24), bv = BigInt(b.valueUsdE24);
    if (av !== bv) return av > bv ? -1 : 1;
    return a.owner < b.owner ? -1 : a.owner > b.owner ? 1 : 0;
  });
  return rows.map((row, index) => ({ ...row, rank: index + 1 }));
}
