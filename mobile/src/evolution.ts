/** Version 2 uses integer USD cents, historical percentiles, and persistent unlocks. */
export type Snapshot = { time: number; valueCents: number; percentileBps?: number };
export type EvolutionInput = { snapshots: Snapshot[]; tokenMints: string[]; bracketPercentileBps: number };
export type EvolutionResult = { version: 2; returnBps: number; volatilityBps: number; maxDrawdownBps: number; traits: string[] };

const palettes = ['moss', 'copper', 'indigo', 'ivory', 'saffron', 'teal', 'crimson', 'slate'];
const patterns = ['marbled', 'speckled', 'banded', 'mosaic', 'rippled', 'flecked', 'saddle', 'veined'];
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function ratioBps(numerator: number, denominator: number): number {
  return Math.trunc(numerator * 10000 / denominator);
}

export function evolve(input: EvolutionInput): EvolutionResult {
  const { snapshots, tokenMints, bracketPercentileBps } = input;
  if (snapshots.length < 1 || snapshots.length > 1000 || tokenMints.length < 1 || tokenMints.length > 100 || new Set(tokenMints).size !== tokenMints.length || tokenMints.some(mint => !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) || !Number.isSafeInteger(bracketPercentileBps) || bracketPercentileBps < 0 || bracketPercentileBps > 10000) throw new Error('Invalid evolution input');
  let previousTime = -1;
  for (const snapshot of snapshots) {
    // The cap and 1,000-snapshot limit keep all products and accumulated returns exact.
    if (!Number.isSafeInteger(snapshot.time) || snapshot.time <= previousTime || !Number.isSafeInteger(snapshot.valueCents) || snapshot.valueCents < 1 || snapshot.valueCents > 100_000_000 || (snapshot.percentileBps !== undefined && (!Number.isSafeInteger(snapshot.percentileBps) || snapshot.percentileBps < 0 || snapshot.percentileBps > 10000))) throw new Error('Invalid snapshot');
    previousTime = snapshot.time;
  }
  const first = snapshots[0].valueCents;
  const last = snapshots[snapshots.length - 1].valueCents;
  let peak = first, maxDrawdownBps = 0, totalAbsoluteReturnBps = 0;
  let everGrowth = false, everLoss = false, everVolatile = false, everTopRank = false;
  for (let i = 1; i < snapshots.length; i++) {
    const current = snapshots[i].valueCents;
    peak = Math.max(peak, current);
    maxDrawdownBps = Math.max(maxDrawdownBps, ratioBps(peak - current, peak));
    totalAbsoluteReturnBps += Math.abs(ratioBps(current - snapshots[i - 1].valueCents, snapshots[i - 1].valueCents));
    const periodReturn = ratioBps(current - first, first);
    everGrowth ||= periodReturn >= 1000;
    everLoss ||= periodReturn <= -1000;
    everVolatile ||= Math.trunc(totalAbsoluteReturnBps / i) >= 500;
    everTopRank ||= (snapshots[i].percentileBps ?? (i === snapshots.length - 1 ? bracketPercentileBps : 0)) >= 9000;
  }
  const returnBps = ratioBps(last - first, first);
  const volatilityBps = snapshots.length > 1 ? Math.trunc(totalAbsoluteReturnBps / (snapshots.length - 1)) : 0;
  const traits: string[] = [];
  // All entrants start identical; token-specific features first unlock after a second snapshot.
  if (snapshots.length > 1) {
    const identity = [...tokenMints].sort().join('|');
    traits.push(`palette:${palettes[hash(`palette:${identity}`) % palettes.length]}`);
    traits.push(`pattern:${patterns[hash(`pattern:${identity}`) % patterns.length]}`);
    if (everGrowth) traits.push('armor:jade');
    if (everLoss) traits.push('skin:obsidian-fissures');
    if (everVolatile) traits.push('spines:lightning');
    if (maxDrawdownBps >= 2000) traits.push('mark:scar');
    if (everTopRank) traits.push('crest:crown');
    if (tokenMints.length >= 10) traits.push('tail:fan');
  }
  return { version: 2, returnBps, volatilityBps, maxDrawdownBps, traits };
}
