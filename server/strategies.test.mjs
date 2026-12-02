import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { TournamentStore } from './tournaments.mjs';
import { SnapshotStore } from './snapshots.mjs';
import { PaperStrategies, createStrategyWorker, validateRule } from './strategies.mjs';
const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', sol = 'So11111111111111111111111111111111111111112', owner = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
async function setup() {
 const snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots), strategies = new PaperStrategies(tournaments, snapshots);
 let now = 1000000, solPrice = '200000000000000000000';
 const market = { prices: async mints => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: now, prices: mints.map(mint => ({ mint, priceUsdE18: mint === usd ? '1000000000000000000' : solPrice, lastTradeAtMs: now - 1000 })) }) };
 tournaments.createTournament({ id: 'p50', bracketUsdc: 50, startsAtMs: now, endsAtMs: now + 1000000 });
 const entryId = tournaments.createEntry({ tournamentId: 'p50', owner, nowMs: now - 1, allocations: [{ mint: usd, basisPoints: 8000 }, { mint: sol, basisPoints: 2000 }] });
 const first = await snapshots.capture(market, [usd, sol]); tournaments.activateEntry({ entryId, owner, snapshotId: first.id, nowMs: now });
 return { tournaments, snapshots, strategies, market, entryId, get now() { return now; }, set now(v) { now = v; }, set solPrice(v) { solPrice = v; }, close() { tournaments.close(); snapshots.close(); } };
}
function spec(s) { return { entryId: s.entryId, owner, inputMint: usd, outputMint: sol, inputUnits: '10000000', minOutputUnits: '0', maxInputUnits: '20000000', maxTrades: 2, intervalMs: 60000, expiresAtMs: s.now + 900000, rule: { op: 'price', mint: sol, comparator: 'lte', priceUsdE18: '150000000000000000000' }, nowMs: s.now }; }
test('nested rules are bounded and only reference the authorized pair', () => {
 const leaf = { op: 'price', mint: sol, comparator: 'gte', priceUsdE18: '1' };
 assert.equal(validateRule({ op: 'all', children: [leaf, { op: 'any', children: [leaf] }] }, [usd, sol]), true);
 assert.equal(validateRule({ ...leaf, mint: owner }, [usd, sol]), false);
 assert.equal(validateRule({ ...leaf, extra: true }, [usd, sol]), false);
 assert.equal(validateRule({ op: 'all', children: Array(33).fill(leaf) }, [usd, sol]), false);
});
test('strategy triggers only after threshold and stops at its spend cap', async () => {
 const s = await setup();
 try {
  const job = s.strategies.create(spec(s));
  const worker = createStrategyWorker({ strategies: s.strategies, snapshots: s.snapshots, market: s.market, clock: () => s.now });
  s.now += 60000; await worker.tick();
  assert.equal(s.strategies.get(job.id, owner).tradeCount, 0);
  s.solPrice = '150000000000000000000'; s.now += 60000; await worker.tick();
  assert.equal(s.strategies.get(job.id, owner).tradeCount, 1);
  s.now += 60000; await worker.tick();
  assert.equal(s.strategies.get(job.id, owner).status, 'completed');
  assert.equal(s.tournaments.getEntry(s.entryId, owner).portfolio.balances[usd], '20000000');
  assert.equal(s.tournaments.getEntry(s.entryId, owner).portfolio.trades.length, 2);
 } finally { s.close(); }
});
test('strategy refuses a snapshot from a different price policy', async () => {
 const s = await setup();
 try {
  const job = s.strategies.create(spec(s)); s.now += 60000;
  const wrong = await s.snapshots.capture({ prices: async mints => ({ ...(await s.market.prices(mints)), source: 'coingecko-onchain-solana-mainnet' }) }, [usd, sol]);
  assert.throws(() => s.strategies.evaluate(job.id, wrong.id, s.now), /policy mismatch/);
  assert.equal(s.strategies.get(job.id, owner).tradeCount, 0);
 } finally { s.close(); }
});
test('cancel during a price request prevents a trade', async () => {
 const s = await setup();
 try {
  const job = s.strategies.create(spec(s)); s.now += 60000;
  let finish;
  const worker = createStrategyWorker({ strategies: s.strategies, snapshots: s.snapshots, market: { prices: () => new Promise(resolve => { finish = resolve; }) }, clock: () => s.now });
  const pending = worker.tick();
  assert.throws(() => s.strategies.cancel(job.id, sol));
  s.strategies.cancel(job.id, owner);
  finish(await s.market.prices([usd, sol])); await pending;
  assert.equal(s.strategies.get(job.id, owner).status, 'cancelled');
  assert.equal(s.tournaments.getEntry(s.entryId, owner).portfolio.trades.length, 0);
 } finally { s.close(); }
});
test('expired strategies and insufficient remaining budgets cannot execute', async () => {
 const s = await setup();
 try {
  assert.throws(() => s.strategies.create({ ...spec(s), maxInputUnits: '1' }));
  assert.throws(() => s.strategies.create({ ...spec(s), expiresAtMs: s.now + 60000 }));
  const job = s.strategies.create({ ...spec(s), expiresAtMs: s.now + 120000 });
  s.now += 120000;
  const worker = createStrategyWorker({ strategies: s.strategies, snapshots: s.snapshots, market: s.market, clock: () => s.now });
  await worker.tick();
  assert.equal(s.strategies.get(job.id, owner).status, 'expired');
  assert.equal(s.tournaments.getEntry(s.entryId, owner).portfolio.trades.length, 0);
 } finally { s.close(); }
});
