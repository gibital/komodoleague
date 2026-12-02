import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { SnapshotStore } from './snapshots.mjs';
import { TournamentStore } from './tournaments.mjs';
import { createStartCoordinator } from './coordinator.mjs';
const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const owners = ['So11111111111111111111111111111111111111112', 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'];
test('settlement persists immutable rankings and refuses early or duplicate finalization', async () => {
 const snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
 try {
  tournaments.createTournament({ id: 'paper-50', bracketUsdc: 50, startsAtMs: 1000000, endsAtMs: 2000000 });
  const ids = owners.map(owner => tournaments.createEntry({ tournamentId: 'paper-50', owner, allocations: [{ mint: usd, basisPoints: 10000 }], nowMs: 999999 }));
  let now = 1000000;
  const market = { prices: async mints => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: now, prices: mints.map(mint => ({ mint, priceUsdE18: '1000000000000000000', lastTradeAtMs: now - 1000 })) }) };
  const start = await snapshots.capture(market, [usd]);
  tournaments.bindStartSnapshot('paper-50', start.id, now);
  tournaments.activateEntry({ entryId: ids[0], owner: owners[0], snapshotId: start.id, nowMs: now });
  assert.throws(() => tournaments.settle({ tournamentId: 'paper-50', snapshotId: start.id, nowMs: now }), /finished/);
  now = 2000000;
  const finish = await snapshots.capture(market, [usd]);
  assert.throws(() => tournaments.settle({ tournamentId: 'paper-50', snapshotId: finish.id, nowMs: now }), /inactive/);
  assert.equal(tournaments.getLeaderboard('paper-50'), null);
  // Resume the prior activation before the end to emulate a recovered worker.
  tournaments.activateEntry({ entryId: ids[1], owner: owners[1], snapshotId: start.id, nowMs: 1999999 });
  const result = tournaments.settle({ tournamentId: 'paper-50', snapshotId: finish.id, nowMs: now });
  assert.deepEqual(result.standings.map(row => row.owner), [...owners].sort());
  assert.equal(tournaments.getLeaderboard('paper-50').standings.length, 2);
  assert.deepEqual(tournaments.listLeaderboards().tournaments.map(item => item.id), ['paper-50']);
  assert.throws(() => tournaments.settle({ tournamentId: 'paper-50', snapshotId: finish.id, nowMs: now }), /already settled/);
 } finally { tournaments.close(); snapshots.close(); }
});
test('archive paginates settled tournaments in stable order, including ties', () => {
 const snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
 try {
  for (let i = 0; i < 25; i++) {
   const id = `archive-${String(i).padStart(2, '0')}`;
   tournaments.createTournament({ id, bracketUsdc: 50, startsAtMs: 100, endsAtMs: i < 22 ? 200 : 300 });
   tournaments.db.prepare('INSERT INTO paper_results VALUES (?, ?, ?, ?)').run(id, 'fixture', 300, '[]');
  }
  tournaments.createTournament({ id: 'unsettled', bracketUsdc: 50, startsAtMs: 100, endsAtMs: 400 });
  const first = tournaments.listLeaderboards();
  assert.equal(first.tournaments.length, 20); assert.equal(first.mode, 'paper');
  const second = tournaments.listLeaderboards(first.nextCursor);
  assert.equal(second.tournaments.length, 5); assert.equal(second.nextCursor, null);
  const ids = [...first.tournaments, ...second.tournaments].map(item => item.id);
  assert.equal(new Set(ids).size, 25); assert.deepEqual(ids.slice(0, 3), ['archive-22', 'archive-23', 'archive-24']);
  assert.throws(() => tournaments.listLeaderboards('unsettled'), /cursor/);
 } finally { tournaments.close(); snapshots.close(); }
});
test('coordinator settles when end prices are available', async () => {
 const snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
 try {
  tournaments.createTournament({ id: 'paper-50', bracketUsdc: 50, startsAtMs: 1000000, endsAtMs: 2000000 });
  const id = tournaments.createEntry({ tournamentId: 'paper-50', owner: owners[0], allocations: [{ mint: usd, basisPoints: 10000 }], nowMs: 999999 });
  let now = 1000000;
  const market = { prices: async mints => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: now, prices: mints.map(mint => ({ mint, priceUsdE18: '1000000000000000000', lastTradeAtMs: now - 1000 })) }) };
  const coordinator = createStartCoordinator({ tournaments, snapshots, market, clock: () => now });
  assert.equal((await coordinator.tick())[0].status, 'activated');
  assert.ok(tournaments.getEntry(id, owners[0]).portfolio);
  now = 2000000;
  assert.equal((await coordinator.tick())[0].status, 'settled');
  assert.equal(tournaments.getLeaderboard('paper-50').standings[0].rank, 1);
  assert.deepEqual(await coordinator.tick(), []);
 } finally { tournaments.close(); snapshots.close(); }
});
