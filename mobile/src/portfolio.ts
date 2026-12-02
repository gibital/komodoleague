/** Portfolio allocations are expressed in basis points to avoid floating-point sums. */
export type Allocation = { id: string; basisPoints: number };
const MAX_CAPITAL_CENTS = 1_000_000;

/** Parse an exact percentage, permitting at most two decimal places. */
export function parsePercentage(value: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{0,2}))?$/.exec(value.trim());
  if (!match) return null;
  const result = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return result <= 10000 ? result : null;
}

export function minimumAllocationCents(capitalCents: number): number {
  if (!Number.isSafeInteger(capitalCents) || capitalCents <= 0 || capitalCents > MAX_CAPITAL_CENTS) {
    throw new Error('Capital must be a positive whole number of cents up to $10,000');
  }
  return Math.max(100, Math.ceil(capitalCents / 100));
}

export function validatePortfolio(capitalCents: number, allocations: Allocation[]): string[] {
  const errors: string[] = [];
  if (!Number.isSafeInteger(capitalCents) || capitalCents <= 0 || capitalCents > MAX_CAPITAL_CENTS) return ['Invalid starting capital.'];
  if (allocations.length === 0 || allocations.length > 100) errors.push('Select between 1 and 100 tokens.');
  const ids = new Set<string>();
  let total = 0;
  const minCents = minimumAllocationCents(capitalCents);
  for (const allocation of allocations) {
    if (!allocation.id.trim() || ids.has(allocation.id)) errors.push('Each token must have a unique identity.');
    ids.add(allocation.id);
    if (!Number.isSafeInteger(allocation.basisPoints) || allocation.basisPoints < 0 || allocation.basisPoints > 10000) {
      errors.push('Allocations must be whole basis points between 0% and 100%.');
      continue;
    }
    total += allocation.basisPoints;
    // Multiplication is exact for the supported brackets and basis point range.
    if (capitalCents * allocation.basisPoints < minCents * 10000) errors.push(`${allocation.id} is below the minimum allocation.`);
  }
  if (total !== 10000) errors.push('Allocations must total 100%.');
  return errors;
}
