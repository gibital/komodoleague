import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { rankPortfolios } from './leaderboard.mjs';
const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const entry = (id, owner, balance) => ({ id, owner, portfolio: { selectedMints: [mint], balances: { [mint]: balance } } });
const snapshot = { source: 'coingecko-solana-paper-v2', fetchedAtMs: 2000000, prices: [{ mint, priceUsdE18: '1000000000000000000', lastTradeAtMs: 1999000 }] };
test('ranks exact final value and uses wallet order to break ties', () => {
 const result = rankPortfolios(50, [entry('x', 'B', '60000000'), entry('y', 'A', '60000000'), entry('z', 'C', '40000000')], snapshot, 2000000);
 assert.deepEqual(result.map(x => x.owner), ['A', 'B', 'C']);
 assert.deepEqual(result.map(x => x.returnBps), ['2000', '2000', '-2000']);
 assert.deepEqual(result.map(x => x.rank), [1, 2, 3]);
});
test('rejects missing, stale, late, or inactive inputs', () => {
 assert.throws(() => rankPortfolios(50, [entry('x', 'A', '1')], { ...snapshot, prices: [] }, 2000000), /price/);
 assert.throws(() => rankPortfolios(50, [{ id: 'x', owner: 'A', portfolio: null }], snapshot, 2000000), /inactive/);
 assert.throws(() => rankPortfolios(50, [entry('x', 'A', '1')], { ...snapshot, fetchedAtMs: 2030000 }, 2000000), /input/);
 assert.throws(() => rankPortfolios(50, [entry('x', 'A', '1')], { ...snapshot, prices: [{ ...snapshot.prices[0], lastTradeAtMs: 0 }] }, 2000000), /stale/);
});
