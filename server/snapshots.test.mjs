import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { SnapshotStore } from './snapshots.mjs';
import { createPaperPortfolio, executePaperTrade } from './paper-trading.mjs';
const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const sol = 'So11111111111111111111111111111111111111112';
const snapshot = { source: 'coingecko-solana-paper-v2', fetchedAtMs: 1000000, prices: [{ mint: usd, priceUsdE18: '1000000000000000000', rawUsd: '1', lastTradeAtMs: 999000 }, { mint: sol, priceUsdE18: '200000000000000000000', rawUsd: '200', lastTradeAtMs: 999000 }] };
test('records a snapshot, creates a bounded quote and executes a paper swap', async () => {
 const store = new SnapshotStore(':memory:');
 try {
  const recorded = await store.capture({ prices: async () => snapshot }, [usd, sol]);
  assert.deepEqual(store.get(recorded.id), recorded);
  const quote = store.paperQuote(recorded.id, usd, sol, 1001000, 100);
  const account = createPaperPortfolio({ selectedMints: [usd, sol], balances: { [usd]: '100000000' } });
  const result = executePaperTrade(account, { id: 'one', inputMint: usd, outputMint: sol, inputUnits: '10000000', minOutputUnits: '49000' }, quote, 1001000);
  assert.equal(result.balances[sol], '49500');
  assert.equal(result.trades[0].snapshotId, recorded.id);
  assert.throws(() => store.paperQuote(recorded.id, usd, sol, 1030000), /stale/);
 } finally { store.close(); }
});
test('does not quote missing timestamps, future data or missing prices', async () => {
 const store = new SnapshotStore(':memory:');
 try {
  const recorded = await store.capture({ prices: async () => ({ ...snapshot, prices: [snapshot.prices[0], { ...snapshot.prices[1], lastTradeAtMs: null }] }) }, [usd, sol]);
  assert.throws(() => store.paperQuote(recorded.id, usd, sol, 1001000), /timestamp/);
  assert.throws(() => store.paperQuote('missing', usd, sol, 1001000), /Invalid/);
 } finally { store.close(); }
});
