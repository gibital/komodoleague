import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { minimumAllocationCents, parsePercentage, validatePortfolio } from './portfolio.ts';

test('parses percentage inputs exactly to basis points', () => {
  assert.equal(parsePercentage('33.33'), 3333);
  assert.equal(parsePercentage('1.2'), 120);
  assert.equal(parsePercentage('100'), 10000);
  for (const input of ['', '-1', '1.234', '100.01', 'NaN']) assert.equal(parsePercentage(input), null);
});

test('minimum is the greater of one dollar and one percent', () => {
  assert.equal(minimumAllocationCents(5000), 100);
  assert.equal(minimumAllocationCents(25000), 250);
  assert.equal(minimumAllocationCents(1000000), 10000);
});

test('accepts a complete valid portfolio', () => {
  assert.deepEqual(validatePortfolio(5000, [{ id: 'USDC', basisPoints: 5000 }, { id: 'SOL', basisPoints: 3000 }, { id: 'SKR', basisPoints: 2000 }]), []);
});

test('rejects duplicates, under-minimum allocations and totals other than 100%', () => {
  const errors = validatePortfolio(5000, [{ id: 'SOL', basisPoints: 100 }, { id: 'SOL', basisPoints: 9700 }]);
  assert.ok(errors.some(error => error.includes('unique')));
  assert.ok(errors.some(error => error.includes('minimum')));
  assert.ok(errors.some(error => error.includes('total')));
});

test('rejects oversized and fractional allocations', () => {
  assert.ok(validatePortfolio(1000000, Array.from({ length: 101 }, (_, index) => ({ id: String(index), basisPoints: 100 }))).length);
  assert.ok(validatePortfolio(5000, [{ id: 'SOL', basisPoints: 9999.5 }]).length);
});
