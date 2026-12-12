import { archivedGrowth } from './archivedGrowth.ts';
import type { MorphProfile, MorphSignals } from './creatureMorph.ts';

export type RecordedGrowthSample = { sampledAtMs: number; profile: MorphProfile; signals: MorphSignals; studyShapes?: {tailLength:number|null;limbMass:number|null}; observedTokenSignature?:{version:1;bodyBps:number;hideBps:number}; state?: 'settled' };
export type RecordedGrowth = { samples: RecordedGrowthSample[]; final: RecordedGrowthSample | null; morphEngineSha256: string | null };

// A final calculation can be unavailable even though settlement has happened.
// Call only after validating the selected growth response.
export function growthSettlementKnown(record: RecordedGrowth, preciseUnavailable: boolean, legacyReason: unknown): boolean {
 return !!record.final || preciseUnavailable || legacyReason === 'history-outside-range' || legacyReason === 'final-outside-range';
}
export function growthCoverage(value: unknown, record: RecordedGrowth): 'caught-up' | 'behind' | 'unknown' | 'invalid' {
 const data = value as any;
 if (!data || (!Object.hasOwn(data, 'caughtUp') && !Object.hasOwn(data, 'latestSampledAtMs'))) return 'unknown';
 const latest = data.latestSampledAtMs, last = record.samples.at(-1)?.sampledAtMs ?? null;
 if (typeof data.caughtUp !== 'boolean' || (latest !== null && (!Number.isSafeInteger(latest) || latest < 0)) || (last !== null && (latest === null || last > latest)) || (data.caughtUp && (last === null || last !== latest))) return 'invalid';
 return data.caughtUp ? 'caught-up' : 'behind';
}
const canonical = (value: unknown) => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);

// Replays only engines bundled in the app. This checks calculation consistency,
// not the authenticity of the server, market inputs, winner, or asset.
export function recordedGrowth(value: unknown, entryId: string): RecordedGrowth | null {
 try {
  const data = value as any;
  if (!data || data.mode !== 'paper' || data.status !== 'experimental' || data.entryId !== entryId || !/^[A-Za-z0-9_-]{1,80}$/.test(entryId) || !Array.isArray(data.samples) || data.samples.length > 1000 || (data.final !== null && (typeof data.final !== 'object' || data.final?.state !== 'settled'))) return null;
  let previous = -1, hash: string | null = null, start: number | null = null, end: number | null = null;
  function parse(item: any, final: boolean): RecordedGrowthSample {
   if (!item || item.version !== 1 || item.status !== 'experimental' || (!final && item.state !== undefined) || !Number.isSafeInteger(item.sampledAtMs) || item.sampledAtMs <= previous || item.signals?.atMs !== item.sampledAtMs || typeof item.morphEngineSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.morphEngineSha256)) throw new Error('Invalid growth sample');
   if (hash !== null && hash !== item.morphEngineSha256) throw new Error('Growth engine changed');
   const engine = archivedGrowth(item.morphEngineSha256);
   if (!engine) throw new Error('Growth engine unavailable');
   const signals = item.signals as MorphSignals, profile = engine(signals);
   if ((start !== null && (signals.startMs !== start || signals.endMs !== end)) || canonical(profile) !== canonical(item.profile)) throw new Error('Growth profile mismatch');
   if (!final && item.sampledAtMs >= signals.endMs) throw new Error('Sample is outside the round');
   if (final && (profile.evaluatedAtMs !== signals.endMs || item.sampledAtMs < signals.endMs || item.sampledAtMs >= signals.endMs + 30000)) throw new Error('Invalid final growth');
   start = signals.startMs; end = signals.endMs; previous = item.sampledAtMs; hash = item.morphEngineSha256;
   return { sampledAtMs: item.sampledAtMs, profile, signals: JSON.parse(JSON.stringify(signals)) as MorphSignals, ...(final ? { state: 'settled' as const } : {}) };
  }
  const samples = data.samples.map((item: unknown) => parse(item, false));
  const final = data.final === null ? null : parse(data.final, true);
  return { samples, final, morphEngineSha256: hash };
 } catch { return null; }
}

// A temporary display target only: inputs stay at the last recorded values,
// and no projected result may be used as a settled or winner record.
export function projectRecordedGrowth(record: RecordedGrowth, nowMs: number, maturityOnly = false, settledUnavailable = false): { profile: MorphProfile; projected: boolean; maturityOnly?: boolean } | null {
 const last = record.final ?? record.samples.at(-1);
 if (!last) return null;
 if (record.final || settledUnavailable || !Number.isSafeInteger(nowMs)) return { profile: last.profile, projected: false };
 // Hold the last pre-end projection while settlement is pending. It remains
 // explicitly provisional and never becomes a winner or settlement record.
 const displayAt = Math.min(nowMs, last.signals.endMs - 1);
 if (displayAt <= last.sampledAtMs) return { profile: last.profile, projected: false };
 const engine = record.morphEngineSha256 && archivedGrowth(record.morphEngineSha256);
 if (!engine) return { profile: last.profile, projected: false };
 try {
  const projected = engine({ ...last.signals, atMs: displayAt });
  if (maturityOnly) return { profile: { ...last.profile, evaluatedAtMs: projected.evaluatedAtMs, weights: { ...last.profile.weights, maturity: projected.weights.maturity } }, projected: true, maturityOnly: true };
  return { profile: projected, projected: true };
 }
 catch { return { profile: last.profile, projected: false }; }
}
