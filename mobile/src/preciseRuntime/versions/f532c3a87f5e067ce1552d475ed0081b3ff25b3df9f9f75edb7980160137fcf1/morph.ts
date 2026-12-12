// Experimental continuous shape language for a future authored GLB. All
// weights are integer basis points so recorded inputs reproduce the same pose.
// This does not alter the archived v2–v5 trait engine or winner renders.
export type MorphSignals = {
 startMs: number; endMs: number; atMs: number;
 portfolio: { observedAtMs: number; returnBps: number; volatilityBps: number; maxDrawdownBps: number; relativePercentileBps: number | null; tokenSignature?: { version: 1; bodyBps: number; hideBps: number } };
 ecosystem: { observedAtMs: number; breadthBps: number; dispersionBps: number } | null;
 networkPulse?: { observedAtMs: number; buyShareBps: number } | null;
};
export type MorphProfile = { version: 1; evaluatedAtMs: number; portfolioObservedAtMs: number; ecosystemObservedAtMs: number | null; networkPulseObservedAtMs: number | null; weights: { maturity: number; bodyDepth: number; headShape: number | null; hideRugosity: number; dorsalGrowth: number | null; throatGrowth: number | null } };
const clamp = (value: number) => Math.max(0, Math.min(10000, Math.trunc(value)));
const mul = (a: number, b: number) => Math.trunc(a * b / 10000);
const integer = (value: number, min: number, max: number) => Number.isSafeInteger(value) && value >= min && value <= max;

export function deriveMorphProfile(input: MorphSignals): MorphProfile {
 const { startMs, endMs, atMs, portfolio, ecosystem, networkPulse } = input || {};
 // Settlement observes the market in the 30 seconds after the boundary. Keep
 // that real timestamp while maturity itself remains clamped to the end.
 const latestObservationMs = Math.min(atMs, endMs + 29999);
 if (!integer(startMs, 0, Number.MAX_SAFE_INTEGER) || !integer(endMs, 0, Number.MAX_SAFE_INTEGER) || endMs <= startMs || endMs - startMs > 93 * 86400000 || !integer(atMs, startMs, Number.MAX_SAFE_INTEGER) || !portfolio || !integer(portfolio.observedAtMs, startMs, latestObservationMs) || !integer(portfolio.returnBps, -10000, 10000000) || !integer(portfolio.volatilityBps, 0, 10000000) || !integer(portfolio.maxDrawdownBps, 0, 10000) || (portfolio.relativePercentileBps !== null && !integer(portfolio.relativePercentileBps, 0, 10000))) throw new Error('Invalid morph signals');
 if (ecosystem && (!integer(ecosystem.observedAtMs, startMs, latestObservationMs) || !integer(ecosystem.breadthBps, 0, 10000) || !integer(ecosystem.dispersionBps, 0, 10000000))) throw new Error('Invalid ecosystem signals');
 if (networkPulse && (!integer(networkPulse.observedAtMs, startMs, latestObservationMs) || !integer(networkPulse.buyShareBps, 0, 10000))) throw new Error('Invalid network pulse');
 const signature = portfolio.tokenSignature;
 if (signature && (signature.version !== 1 || !integer(signature.bodyBps, 0, 10000) || !integer(signature.hideBps, 0, 10000))) throw new Error('Invalid token signature');
 const evaluatedAtMs = Math.min(atMs, endMs);
 const maturity = clamp((evaluatedAtMs - startMs) * 10000 / (endMs - startMs));
 const growth = clamp((portfolio.returnBps + 10000) / 2);
 const volatility = clamp(portfolio.volatilityBps * 2);
 // This is a visual fingerprint, not a claim about token fundamentals.
 // Maturity gates it so every entrant starts with the same silhouette.
 const bodyBias = signature ? Math.trunc((signature.bodyBps - 5000) * 1500 / 5000) : 0;
 const hideBias = signature ? Math.trunc((signature.hideBps - 5000) * 1500 / 5000) : 0;
 const networkBias = networkPulse ? Math.trunc((networkPulse.buyShareBps - 5000) * 1000 / 5000) : 0;
 const bodyDepth = mul(maturity, clamp(2500 + mul(growth, 7500) + bodyBias + networkBias));
 const headShape = portfolio.relativePercentileBps === null ? null : mul(maturity, 4000 + mul(portfolio.relativePercentileBps, 6000));
 const hideRugosity = mul(maturity, clamp((portfolio.maxDrawdownBps + volatility) / 2 + hideBias));
 const dorsalGrowth = ecosystem ? mul(maturity, clamp((volatility + clamp(ecosystem.dispersionBps * 2)) / 2)) : null;
 const throatGrowth = ecosystem ? mul(maturity, ecosystem.breadthBps) : null;
 return { version: 1, evaluatedAtMs, portfolioObservedAtMs: portfolio.observedAtMs, ecosystemObservedAtMs: ecosystem?.observedAtMs ?? null, networkPulseObservedAtMs: networkPulse?.observedAtMs ?? null, weights: { maturity, bodyDepth, headShape, hideRugosity, dorsalGrowth, throatGrowth } };
}

// Presentation only: ease between two recorded targets without changing the
// canonical profile used for a saved sample or winner render.
export function interpolateMorphProfile(from: MorphProfile, to: MorphProfile, progressBps: number): MorphProfile {
 if (from?.version !== 1 || to?.version !== 1 || !integer(progressBps, 0, 10000)) throw new Error('Invalid morph transition');
 const t = progressBps / 10000, eased = t * t * (3 - 2 * t);
 const mix = (key: keyof MorphProfile['weights']): number | null => {
  const a = from.weights[key], b = to.weights[key];
  if ((a !== null && !integer(a, 0, 10000)) || (b !== null && !integer(b, 0, 10000))) throw new Error('Invalid morph weight');
  if (b === null) return null;
  return Math.round((a ?? 0) + (b - (a ?? 0)) * eased);
 };
 return { ...to, weights: { maturity: mix('maturity')!, bodyDepth: mix('bodyDepth')!, headShape: mix('headShape'), hideRugosity: mix('hideRugosity')!, dorsalGrowth: mix('dorsalGrowth'), throatGrowth: mix('throatGrowth') } };
}
