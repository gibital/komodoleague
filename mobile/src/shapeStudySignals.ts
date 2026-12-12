import type { MorphSignals } from './creatureMorph.ts';
import { growthContextLabels } from './growthContext.ts';

// Show the inputs to the bundled growth engine, not measurements of artwork.
// Precise records may have clipped extreme values before reaching this engine.
export function shapeStudySignals(signals:MorphSignals):string[] {
 const p=signals.portfolio, percent=(value:number)=>(value/100).toFixed(2)+'%';
 const context=growthContextLabels(signals);
 return [
  `Growth inputs: portfolio return ${percent(p.returnBps)} · average recorded movement ${percent(p.volatilityBps)} · maximum recorded drawdown ${percent(p.maxDrawdownBps)}. Extreme inputs may be capped.`,
  context.bracket,
  context.market,
 ];
}
