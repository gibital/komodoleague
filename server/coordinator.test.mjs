import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { SnapshotStore } from './snapshots.mjs';
import { TournamentStore } from './tournaments.mjs';
import { createStartCoordinator } from './coordinator.mjs';
const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const sol = 'So11111111111111111111111111111111111111112';
const owner = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const allocations = [{ mint: usd, basisPoints: 8000 }, { mint: sol, basisPoints: 2000 }];
const price = mint => ({ mint, priceUsdE18: mint === usd ? '1000000000000000000' : '200000000000000000000', rawUsd: mint === usd ? '1' : '200', lastTradeAtMs: 999000 });
test('activates every entry using one persisted start snapshot', async () => {
 const snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
 try {
  tournaments.createTournament({ id: 'dec-50', bracketUsdc: 50, startsAtMs: 1000000, endsAtMs: 1100000 });
  const first = tournaments.createEntry({ tournamentId: 'dec-50', owner, allocations, nowMs: 999999 });
  const second = tournaments.createEntry({ tournamentId: 'dec-50', owner: sol, allocations, nowMs: 999999 });
  let requests = 0;
  const market = { prices: async mints => { requests++; return { source: 'coingecko-solana-paper-v2', fetchedAtMs: 1000001, prices: mints.map(price) }; } };
  const coordinator = createStartCoordinator({ tournaments, snapshots, market, clock: () => 1000001 });
  assert.equal((await coordinator.tick())[0].activated, 2);
  assert.equal(requests, 1);
  assert.equal(tournaments.getEntry(first, owner).portfolio.startSnapshotId, tournaments.getEntry(second, sol).portfolio.startSnapshotId);
  assert.deepEqual(await coordinator.tick(), []);
 } finally { tournaments.close(); snapshots.close(); }
});
test('fails closed on missing prices and refuses to fabricate a late snapshot', async () => {
 const snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
 try {
  tournaments.createTournament({ id: 'dec-50', bracketUsdc: 50, startsAtMs: 1000000, endsAtMs: 1100000 });
  const id = tournaments.createEntry({ tournamentId: 'dec-50', owner, allocations, nowMs: 999999 });
  const market = { prices: async () => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: 1000001, prices: [price(usd)] }) };
  let now = 1000001;
  const coordinator = createStartCoordinator({ tournaments, snapshots, market, clock: () => now });
  assert.equal((await coordinator.tick())[0].status, 'start-failed');
  assert.equal(tournaments.getEntry(id, owner).portfolio, null);
  now = 1030000;
  assert.equal((await coordinator.tick())[0].status, 'missed-start-window');
 } finally { tournaments.close(); snapshots.close(); }
});
test('resumes remaining entries from the fixed snapshot after an interrupted start', async () => {
 const snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
 try {
  tournaments.createTournament({ id: 'dec-50', bracketUsdc: 50, startsAtMs: 1000000, endsAtMs: 1100000 });
  const first = tournaments.createEntry({ tournamentId: 'dec-50', owner, allocations, nowMs: 999999 });
  const second = tournaments.createEntry({ tournamentId: 'dec-50', owner: sol, allocations, nowMs: 999999 });
  const recorded = await snapshots.capture({ prices: async mints => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: 1000001, prices: mints.map(price) }) }, [usd, sol]);
  tournaments.bindStartSnapshot('dec-50', recorded.id, 1000001);
  tournaments.activateEntry({ entryId: first, owner, snapshotId: recorded.id, nowMs: 1000001 });
  const coordinator = createStartCoordinator({ tournaments, snapshots, market: { prices: () => { throw new Error('must not refetch'); } }, clock: () => 1040000 });
  assert.equal((await coordinator.tick())[0].activated, 1);
  assert.equal(tournaments.getEntry(second, sol).portfolio.startSnapshotId, recorded.id);
 } finally { tournaments.close(); snapshots.close(); }
});
