import type { MorphSignals } from './creatureMorph.ts';
import type { RecordedGrowth, RecordedGrowthSample } from './recordedGrowth.ts';
import type { PaperImageCheckpoint } from './parsePaperImage.ts';

// Match exact timestamps only; a nearby observation may represent a different
// portfolio. A settled image can only use the explicitly settled observation.
export function growthForImageCheckpoint(record: RecordedGrowth | null, checkpoint: PaperImageCheckpoint): RecordedGrowthSample | null {
 if (!record) return null;
 if (checkpoint.checkpoint === 'settled' && checkpoint.sampledAtMs === null) return record.final;
 if (checkpoint.sampledAtMs === null || checkpoint.checkpoint !== `sample-${checkpoint.sampledAtMs}`) return null;
 return record.samples.find(sample => sample.sampledAtMs === checkpoint.sampledAtMs) ?? null;
}

// These are the last recorded observations, not the provisional shape
// projection and not an independently verified view of the Solana market.
export function growthContextLabels(signals: MorphSignals): { bracket: string; market: string } {
 const rank=signals.portfolio.relativePercentileBps;
 const bracket=rank===null ? 'Bracket position was unavailable for this observation.' : `At this observation, your portfolio value was higher than approximately ${(rank/100).toFixed(2)}% of other entries in the bracket. Equal portfolio values count as ties.`;
 const ecosystem=signals.ecosystem;
 const market=ecosystem===null ? 'Selected-token market context was unavailable for this observation.' : `${(ecosystem.breadthBps/100).toFixed(1)}% of the bracket’s selected non-USDC tokens rose since the round began. Their returns differed from the average by ${(ecosystem.dispersionBps/100).toFixed(2)} percentage points on average; extreme returns are capped for this calculation. This is not the whole Solana market.`;
 return { bracket, market };
}

// Compare recorded observations only. These values describe the growth
// engine's inputs and targets, not dimensions measured in an image.
export function growthObservationChange(previous: RecordedGrowthSample, latest: RecordedGrowthSample): string {
 const percent=(n:number)=>`${(n/100).toFixed(2)}%`;
 const pair=(a:number,b:number)=>`${percent(a)} → ${percent(b)}`;
 const before=previous.signals.portfolio,after=latest.signals.portfolio;
 const position=before.relativePercentileBps===null||after.relativePercentileBps===null
  ? 'Bracket position unavailable for one or both observations.'
  : `Relative bracket percentile ${pair(before.relativePercentileBps,after.relativePercentileBps)}.`;
 return `Maturity ${pair(previous.profile.weights.maturity,latest.profile.weights.maturity)}. Portfolio return ${pair(before.returnBps,after.returnBps)}. ${position} Body-shape target ${pair(previous.profile.weights.bodyDepth,latest.profile.weights.bodyDepth)}.`;
}
