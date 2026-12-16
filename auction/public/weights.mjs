// Each entry is a whole number of basis points. Only saved integers reach the vault.
export const opening = 150000000n;
export const unit = 1000000000n;
export const seatLimit = 30;
const preferred = ['SOL','USDC','SKR','JUP','BONK','PYTH','RAY','JITOSOL','RENDER','ORCA','PENGU','USDT'];
const mixes = {
  3: [50,30,20],
  9: [27,18,13,11,9,8,6,5,3],
};

export function marketOrder(eligible) {
  const available = new Set(eligible);
  return [...new Set([...preferred, ...eligible])].filter(s => available.has(s));
}

// Use the season's eligible markets, independent of search, filters and sort.
// A locked holding takes priority over the last optional picks in a mix.
export function preset(count, eligible, { minimum, maximum }, inputs, locks) {
  if (![3, 9, seatLimit].includes(count) || count > maximum) return null;
  const order = marketOrder(eligible);
  const keep = new Set(['SOL', 'USDC', ...locks]);
  if (keep.size > count || [...keep].some(s => !order.includes(s))) return null;
  if (order.length < count) return null;
  for (const s of order) {
    if (keep.size === count) break;
    keep.add(s);
  }
  const chosen = order.filter(s => keep.has(s));
  const weights = chosen.map((s, i) => [s, locks.has(s) ? inputs.get(s) : mixes[count]?.[i] ?? 1]);
  return distribute(weights, minimum, locks);
}
export function limits(initial, limit = seatLimit, rate = opening) {
  const nominal = BigInt(initial) * BigInt(rate);
  const minimum = Math.max(100, Number((10000n * unit * 1000000n + nominal - 1n) / nominal));
  return { minimum, maximum: Math.min(limit, Math.floor(10000 / minimum)) };
}
export function split(symbols) {
  const weight = Math.floor(10000 / symbols.length);
  return symbols.map((symbol, i) => [symbol, weight + Number(i < 10000 % symbols.length)]);
}
export function basisPoints(value) {
  const m = /^(\d{1,3})(?:[.,](\d{0,2}))?$/.exec(value.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : null;
}

// Preserve locked positions. Reserve the floor for small positions before
// distributing leftover basis points by largest remainder. Never round past 100%.
export function distribute(entries, minimum, locks = new Set(), fixed = null) {
  if (fixed && locks.has(fixed[0])) return null;
  const result = new Map();
  let budget = 10000;
  let rest = [];
  for (const [symbol, value] of entries) {
    if (locks.has(symbol) || fixed?.[0] === symbol) {
      const amount = fixed?.[0] === symbol ? fixed[1] : value;
      if (!Number.isInteger(amount) || amount < minimum) return null;
      budget -= amount;
      result.set(symbol, amount);
    } else rest.push([symbol, value]);
  }
  if (budget < minimum * rest.length || (!rest.length && budget)) return null;
  if (rest.some(([,w]) => !Number.isFinite(w) || w <= 0)) rest = rest.map(([s]) => [s, 1]);
  while (rest.length) {
    const total = rest.reduce((sum, [,w]) => sum + w, 0);
    const small = rest.filter(([,w]) => w * budget < minimum * total);
    if (small.length) {
      for (const [s] of small) result.set(s, minimum);
      budget -= small.length * minimum;
      rest = rest.filter(([s]) => !result.has(s));
      continue;
    }
    let dust = budget;
    for (const [s,w] of rest) {
      result.set(s, Math.floor(w * budget / total));
      dust -= result.get(s);
    }
    const ranked = rest.map(([s,w]) => [s, w / total * budget - result.get(s)]);
    ranked.sort((a,b) => b[1] - a[1]);
    for (const [s] of ranked.slice(0, dust)) result.set(s, result.get(s) + 1);
    break;
  }
  return entries.map(([s]) => [s, result.get(s)]);
}

export function rebalance(entries, minimum, added, locks = new Set()) {
  if (!added) return distribute(entries, minimum, locks);
  const free = entries.filter(([s]) => !locks.has(s));
  const available = 10000 - entries.reduce((n,[s,w]) => n + (locks.has(s) ? w : 0), 0);
  const amount = Math.floor(available / (free.length + 1));
  const next = [...entries, [added, amount]];
  if (free.every(([,w]) => Math.abs(w - free[0][1]) <= 1))
    return distribute(next.map(([s,w]) => [s, locks.has(s) ? w : 1]), minimum, locks);
  return distribute(next, minimum, locks, [added, amount]);
}
