import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { TournamentStore } from './tournaments.mjs';
import { SnapshotStore } from './snapshots.mjs';
import { PaperSchedules, createScheduleWorker } from './schedules.mjs';
const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', sol = 'So11111111111111111111111111111111111111112', owner = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
async function setup() {
 const snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots), schedules = new PaperSchedules(tournaments, snapshots);
 let now = 1000000;
 const market = { prices: async mints => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: now, prices: mints.map(mint => ({ mint, priceUsdE18: mint === usd ? '1000000000000000000' : '200000000000000000000', lastTradeAtMs: now - 1000 })) }) };
 tournaments.createTournament({ id: 'paper-50', bracketUsdc: 50, startsAtMs: now, endsAtMs: now + 100000 });
 const entryId = tournaments.createEntry({ tournamentId: 'paper-50', owner, nowMs: now - 1, allocations: [{ mint: usd, basisPoints: 8000 }, { mint: sol, basisPoints: 2000 }] });
 const initial = await snapshots.capture(market, [usd, sol]);
 tournaments.activateEntry({ entryId, owner, snapshotId: initial.id, nowMs: now });
 return { snapshots, tournaments, schedules, market, entryId, get now() { return now; }, set now(value) { now = value; }, close() { tournaments.close(); snapshots.close(); } };
}
function order(s) { return { entryId: s.entryId, owner, inputMint: usd, outputMint: sol, inputUnits: '10000000', minOutputUnits: '49000', dueAtMs: s.now + 1000, expiresAtMs: s.now + 90000, nowMs: s.now }; }
test('scheduled trade executes once with an atomic ledger update', async () => {
 const s = await setup();
 try {
  const job = s.schedules.create(order(s));
  s.now += 1000;
  const worker = createScheduleWorker({ schedules: s.schedules, snapshots: s.snapshots, market: s.market, clock: () => s.now });
  await worker.tick(); await worker.tick();
  assert.equal(s.schedules.get(job.id, owner).status, 'executed');
  assert.equal(s.tournaments.getEntry(s.entryId, owner).portfolio.balances[usd], '30000000');
  assert.equal(s.tournaments.getEntry(s.entryId, owner).portfolio.trades.length, 1);
  assert.throws(() => s.schedules.cancel(job.id, owner));
 } finally { s.close(); }
});
test('scheduled trade refuses a snapshot from a different price policy', async () => {
 const s = await setup();
 try {
  const job = s.schedules.create(order(s)); s.now += 1000;
  const wrong = await s.snapshots.capture({ prices: async mints => ({ ...(await s.market.prices(mints)), source: 'coingecko-onchain-solana-mainnet' }) }, [usd, sol]);
  assert.throws(() => s.schedules.execute(job.id, wrong.id, s.now), /policy mismatch/);
  assert.equal(s.schedules.get(job.id, owner).status, 'pending');
  assert.equal(s.tournaments.getEntry(s.entryId, owner).portfolio.trades.length, 0);
 } finally { s.close(); }
});
test('owner can cancel; unavailable prices retry and eventually expire', async () => {
 const s = await setup();
 try {
  const cancelled = s.schedules.create(order(s));
  assert.throws(() => s.schedules.cancel(cancelled.id, sol));
  assert.equal(s.schedules.cancel(cancelled.id, owner).status, 'cancelled');
  const retry = s.schedules.create(order(s));
  s.now += 1000;
  const worker = createScheduleWorker({ schedules: s.schedules, snapshots: s.snapshots, market: { prices: async () => { throw new Error('offline'); } }, clock: () => s.now });
  await worker.tick();
  assert.equal(s.schedules.get(retry.id, owner).status, 'pending');
  assert.equal(s.schedules.due(s.now).length, 0);
  s.now += 89000; await worker.tick();
  assert.equal(s.schedules.get(retry.id, owner).status, 'expired');
  assert.equal(s.tournaments.getEntry(s.entryId, owner).portfolio.trades.length, 0);
 } finally { s.close(); }
});
test('rejects unselected pairs and schedules past tournament close', async () => {
 const s = await setup();
 try {
  assert.throws(() => s.schedules.create({ ...order(s), outputMint: owner }));
  assert.throws(() => s.schedules.create({ ...order(s), expiresAtMs: s.now + 100001 }));
 } finally { s.close(); }
});
test('cancellation while a price request is in flight prevents execution', async () => {
 const s = await setup();
 try {
  const job = s.schedules.create(order(s));
  s.now += 1000;
  let resolvePrices;
  const market = { prices: () => new Promise(resolve => { resolvePrices = resolve; }) };
  const worker = createScheduleWorker({ schedules: s.schedules, snapshots: s.snapshots, market, clock: () => s.now });
  const pending = worker.tick();
  s.schedules.cancel(job.id, owner);
  resolvePrices(await s.market.prices([usd, sol]));
  await pending;
  assert.equal(s.schedules.get(job.id, owner).status, 'cancelled');
  assert.equal(s.tournaments.getEntry(s.entryId, owner).portfolio.trades.length, 0);
 } finally { s.close(); }
});
