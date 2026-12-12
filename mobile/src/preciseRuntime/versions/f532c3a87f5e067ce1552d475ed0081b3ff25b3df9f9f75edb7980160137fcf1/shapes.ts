import { deriveMorphProfile, type MorphSignals } from './morph.ts';

// Artist-tool experiment, not a recorded growth engine or player control.
// Preserve the v1 profile and use separate weights for the two study shapes.
export function deriveShapeStudy(input: MorphSignals): { tailLength: number | null; limbMass: number | null } {
 const profile = deriveMorphProfile(input); // Validate the complete input.
 const clamp = (n: number) => Math.max(0, Math.min(10000, Math.trunc(n)));
 const multiply = (a: number, b: number) => Math.trunc(a * b / 10000);
 const maturity = profile.weights.maturity;
 const signature = input.portfolio.tokenSignature;
 const volatility = clamp(input.portfolio.volatilityBps * 2);
 const growth = clamp((input.portfolio.returnBps + 10000) / 2);
 const tailLength = signature ? multiply(maturity, clamp(2000 + multiply(volatility, 4000) + multiply(signature.bodyBps, 4000))) : null;
 const limbMass = input.ecosystem ? multiply(maturity, clamp(2000 + multiply(growth, 4000) + multiply(input.ecosystem.breadthBps, 4000))) : null;
 return { tailLength, limbMass };
}
