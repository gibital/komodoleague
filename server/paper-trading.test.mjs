import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createPaperPortfolio, executePaperTrade } from './paper-trading.mjs';
const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const sol = 'So11111111111111111111111111111111111111112';
const other = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const initial = () => createPaperPortfolio({ selectedMints: [usd, sol], balances: { [usd]: '100000000' } });
const order = { id: 'order-1', inputMint: usd, outputMint: sol, inputUnits: '10000000', minOutputUnits: '49000' };
const quote = { id: 'quote-1', inputMint: usd, outputMint: sol, inputPriceUsdE18: '1000000000000000000', outputPriceUsdE18: '200000000000000000000', feeBps: 100, observedAtMs: 1000, expiresAtMs: 2000 };
test('simulates a fee-bearing trade without mutating its input', () => {
  const before = initial();
  const after = executePaperTrade(before, order, quote, 1500);
  assert.equal(after.balances[usd], '90000000');
  assert.equal(after.balances[sol], '49500');
  assert.equal(before.balances[usd], '100000000');
  assert.equal(after.trades[0].quoteId, quote.id);
  assert.throws(() => executePaperTrade(after, order, quote, 1500), /duplicate/);
});
test('rejects unselected pairs, overdraw, stale quotes and slippage', () => {
  assert.throws(() => executePaperTrade(initial(), { ...order, outputMint: other }, { ...quote, outputMint: other }, 1500), /universe/);
  assert.throws(() => executePaperTrade(initial(), { ...order, inputUnits: '100000001' }, quote, 1500), /balance/);
  assert.throws(() => executePaperTrade(initial(), order, quote, 2000), /expired/);
  assert.throws(() => executePaperTrade(initial(), { ...order, minOutputUnits: '50000' }, quote, 1500), /minimum/);
});
test('rejects malformed balances, quotes and small outputs', () => {
  assert.throws(() => createPaperPortfolio({ selectedMints: [usd, usd], balances: {} }), /universe/);
  assert.throws(() => createPaperPortfolio({ selectedMints: [usd], balances: { [other]: '1' } }), /balances/);
  assert.throws(() => executePaperTrade(initial(), { ...order, inputUnits: '1' }, quote, 1500), /small/);
  assert.throws(() => executePaperTrade(initial(), order, { ...quote, feeBps: 10000 }, 1500), /fee/);
});
test('supports very small token prices and rounds output down', () => {
  const smallPrice = { ...quote, inputPriceUsdE18: '1000000000000000000', outputPriceUsdE18: '123456789' };
  const result = executePaperTrade(initial(), { ...order, inputUnits: '1', minOutputUnits: '1' }, smallPrice, 1500);
  assert.equal(result.trades[0].outputUnits, (9900n * 1000000000000000000n / (123456789n * 10000n)).toString());
});
