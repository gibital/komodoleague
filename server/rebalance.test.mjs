import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { SnapshotStore } from './snapshots.mjs';
import { createPaperPortfolio } from './paper-trading.mjs';
import { planRebalance } from './rebalance.mjs';
const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', sol = 'So11111111111111111111111111111111111111112', extra = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const requestId = '00000000-0000-4000-8000-000000000001';
async function fixture() {
 const snapshots = new SnapshotStore(':memory:'), now = 1000000;
 const market = { prices: async mints => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: now, prices: mints.map(mint => ({ mint, priceUsdE18: mint === usd ? '1000000000000000000' : '200000000000000000000', lastTradeAtMs: now - 1000 })) }) };
 const snapshot = await snapshots.capture(market, [usd, sol]);
 const portfolio = createPaperPortfolio({ selectedMints: [usd, sol], balances: { [usd]: '40000000', [sol]: '50000' } });
 return { snapshots, snapshot, now, portfolio };
}
test('plans fee-bearing trades deterministically without changing the portfolio', async () => {
 const f = await fixture();
 try {
  const args = { portfolio: f.portfolio, targets: [{ mint: usd, basisPoints: 5000 }, { mint: sol, basisPoints: 5000 }], snapshotId: f.snapshot.id, snapshots: f.snapshots, requestId, nowMs: f.now };
  const result = planRebalance(args), replay = planRebalance(args);
  assert.equal(result.plannedTrades.length, 1);
  assert.equal(result.projectedBalances[usd], '25000000');
  assert.equal(result.projectedBalances[sol], '124775');
  assert.equal(f.portfolio.balances[usd], '40000000');
  assert.equal(result.digest, replay.digest);
  assert.notEqual(result.digest, planRebalance({ ...args, portfolio: { ...f.portfolio, balances: { ...f.portfolio.balances, [usd]: '39000000' } } }).digest);
 } finally { f.snapshots.close(); }
});
test('rejects foreign or duplicate targets, bad totals, and stale snapshots', async () => {
 const f = await fixture();
 try {
  const args = { portfolio: f.portfolio, targets: [{ mint: usd, basisPoints: 5000 }, { mint: sol, basisPoints: 5000 }], snapshotId: f.snapshot.id, snapshots: f.snapshots, requestId, nowMs: f.now };
  assert.throws(() => planRebalance({ ...args, targets: [{ mint: usd, basisPoints: 5000 }, { mint: extra, basisPoints: 5000 }] }));
  assert.throws(() => planRebalance({ ...args, targets: [{ mint: usd, basisPoints: 5000 }, { mint: usd, basisPoints: 5000 }] }));
  assert.throws(() => planRebalance({ ...args, targets: [{ mint: usd, basisPoints: 4000 }, { mint: sol, basisPoints: 5000 }] }));
  assert.throws(() => planRebalance({ ...args, nowMs: f.now + 30000 }), /stale/);
 } finally { f.snapshots.close(); }
});
