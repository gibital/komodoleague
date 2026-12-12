import { preciseEvolutionMetrics } from './metrics.mjs';
import { deriveMorphProfile } from './morph.ts';
import { deriveShapeStudy } from './shapes.ts';

// A separate experimental recipe. Raw metrics remain exact strings; only the
// bounded input to the current shape functions is clipped, and that is reported.
export function derivePreciseGrowth({ samples, startMs, endMs, atMs, relativePercentileBps, tokenSignature, ecosystem, networkPulse }) {
 const metrics = preciseEvolutionMetrics(samples);
 if (samples.at(-1).time !== atMs) throw new Error('Growth sample time mismatch');
 const limit = 10000000n, returnValue = BigInt(metrics.returnBps), volatilityValue = metrics.volatilityBps === null ? 0n : BigInt(metrics.volatilityBps);
 const clipped = { returnBps: returnValue > limit, volatilityBps: volatilityValue > limit };
 const signals = { startMs, endMs, atMs, portfolio: { observedAtMs: atMs, returnBps: Number(returnValue > limit ? limit : returnValue), volatilityBps: Number(volatilityValue > limit ? limit : volatilityValue), maxDrawdownBps: metrics.maxDrawdownBps, relativePercentileBps, tokenSignature }, ecosystem, networkPulse };
 // Validate all contextual inputs even when an undefined volatility prevents
 // us from producing a shape. The zero here is never returned as a signal.
 if (metrics.volatilityBps === null) { deriveMorphProfile(signals); return { version: 1, status: 'unavailable', reason: metrics.volatilityUnavailableReason, metrics, signals: null, profile: null, studyShapes: null, clipped: null }; }
 return { version: 1, status: 'available', reason: null, metrics, signals, profile: deriveMorphProfile(signals), studyShapes: deriveShapeStudy(signals), clipped };
}
