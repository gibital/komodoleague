import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SnapshotStore } from './snapshots.mjs';
import { TournamentStore } from './tournaments.mjs';
const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const sol = 'So11111111111111111111111111111111111111112';
const owner = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const snapshot = { source: 'coingecko-solana-paper-v2', fetchedAtMs: 1000000, prices: [{ mint: usd, priceUsdE18: '1000000000000000000', lastTradeAtMs: 999000 }, { mint: sol, priceUsdE18: '200000000000000000000', lastTradeAtMs: 999000 }] };
test('persists a bounded trade across reopen and rolls back rejected trades', async () => {
 const dir = mkdtempSync(join(tmpdir(), 'komodo-ledger-'));
 const snapshots = new SnapshotStore(join(dir, 'snapshots.sqlite'));
 let store = new TournamentStore(join(dir, 'entries.sqlite'), snapshots);
 try {
  store.createTournament({ id: 'dec-50', bracketUsdc: 50, startsAtMs: 1000000, endsAtMs: 1100000 });
  const entryId = store.createEntry({ tournamentId: 'dec-50', owner, allocations: [{ mint: usd, basisPoints: 8000 }, { mint: sol, basisPoints: 2000 }], nowMs: 999999 });
  const recorded = await snapshots.capture({ prices: async () => snapshot }, [usd, sol]);
  const order = { id: 'order-1', inputMint: usd, outputMint: sol, inputUnits: '10000000', minOutputUnits: '49000' };
  assert.throws(() => store.executeTrade({ entryId, owner, order, snapshotId: recorded.id, nowMs: 999999 }), /not active/);
  assert.equal(store.getEntry(entryId, owner).portfolio, null);
  const activated = store.activateEntry({ entryId, owner, snapshotId: recorded.id, nowMs: 1000000 });
  assert.equal(activated.portfolio.balances[usd], '40000000');
  assert.equal(activated.portfolio.balances[sol], '50000');
  const result = store.executeTrade({ entryId, owner, order, snapshotId: recorded.id, nowMs: 1001000 });
  assert.equal(result.portfolio.balances[usd], '30000000');
  assert.throws(() => store.executeTrade({ entryId, owner, order, snapshotId: recorded.id, nowMs: 1001000 }), /duplicate/);
  assert.equal(store.getEntry(entryId, owner).portfolio.trades.length, 1);
  assert.equal(store.getEntry(entryId, sol), null);
  store.close(); store = new TournamentStore(join(dir, 'entries.sqlite'), snapshots);
  assert.equal(store.getEntry(entryId, owner).portfolio.balances[usd], '30000000');
  assert.throws(() => store.executeTrade({ entryId, owner, order: { ...order, id: 'late' }, snapshotId: recorded.id, nowMs: 1100000 }), /not active/);
 } finally { store.close(); snapshots.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('registration closes at tournament start and permits only one entry per wallet', () => {
 const snapshots = new SnapshotStore(':memory:');
 const store = new TournamentStore(':memory:', snapshots);
 try {
  store.createTournament({ id: 'jan-50', bracketUsdc: 50, startsAtMs: 10, endsAtMs: 20 });
  const entry = { tournamentId: 'jan-50', owner, allocations: [{ mint: usd, basisPoints: 10000 }], nowMs: 9 };
  store.createEntry(entry);
  assert.throws(() => store.createEntry(entry));
  assert.throws(() => store.createEntry({ ...entry, owner: sol, nowMs: 10 }), /closed/);
 } finally { store.close(); snapshots.close(); }
});
test('all entries in a bracket use the same start snapshot', async () => {
 const snapshots = new SnapshotStore(':memory:');
 const store = new TournamentStore(':memory:', snapshots);
 try {
  store.createTournament({ id: 'same-start', bracketUsdc: 50, startsAtMs: 1000000, endsAtMs: 1100000 });
  const allocations = [{ mint: usd, basisPoints: 8000 }, { mint: sol, basisPoints: 2000 }];
  const first = store.createEntry({ tournamentId: 'same-start', owner, allocations, nowMs: 999999 });
  const second = store.createEntry({ tournamentId: 'same-start', owner: sol, allocations, nowMs: 999999 });
  const a = await snapshots.capture({ prices: async () => snapshot }, [usd, sol]);
  const b = await snapshots.capture({ prices: async () => snapshot }, [usd, sol]);
  store.activateEntry({ entryId: first, owner, snapshotId: a.id, nowMs: 1000001 });
  assert.throws(() => store.activateEntry({ entryId: second, owner: sol, snapshotId: b.id, nowMs: 1000001 }), /already fixed/);
  const activated = store.activateEntry({ entryId: second, owner: sol, snapshotId: a.id, nowMs: 1000001 });
  assert.equal(activated.portfolio.startSnapshotId, a.id);
 } finally { store.close(); snapshots.close(); }
});
test('pins the tournament price policy and rejects snapshots from a different policy', async () => {
 const snapshots = new SnapshotStore(':memory:'), store = new TournamentStore(':memory:', snapshots);
 try {
  store.createTournament({ id: 'policy-50', bracketUsdc: 50, startsAtMs: 1000000, endsAtMs: 1100000 });
  assert.equal(store.pricePolicy('policy-50'), 'coingecko-solana-paper-v2');
  const entry = store.createEntry({ tournamentId: 'policy-50', owner, allocations: [{ mint: usd, basisPoints: 8000 }, { mint: sol, basisPoints: 2000 }], nowMs: 999999 });
  const capture = async (source, time) => snapshots.capture({ prices: async () => ({ ...snapshot, source, fetchedAtMs: time, prices: snapshot.prices.map(p => ({ ...p, lastTradeAtMs: time - 1000 })) }) }, [usd, sol]);
  const wrong = await capture('coingecko-onchain-solana-mainnet', 1000000);
  assert.throws(() => store.bindStartSnapshot('policy-50', wrong.id, 1000000), /policy mismatch/);
  assert.throws(() => store.activateEntry({ entryId: entry, owner, snapshotId: wrong.id, nowMs: 1000000 }), /policy mismatch/);
  const start = await capture('coingecko-solana-paper-v2', 1000000);
  store.activateEntry({ entryId: entry, owner, snapshotId: start.id, nowMs: 1000000 });
  const order = { id: 'wrong-source', inputMint: usd, outputMint: sol, inputUnits: '1000000', minOutputUnits: '0' };
  assert.throws(() => store.executeTrade({ entryId: entry, owner, snapshotId: wrong.id, order, nowMs: 1001000 }), /policy mismatch/);
  assert.equal(store.getEntry(entry, owner).portfolio.trades.length, 0);
  const finish = await capture('coingecko-onchain-solana-mainnet', 1100000);
  assert.throws(() => store.settle({ tournamentId: 'policy-50', snapshotId: finish.id, nowMs: 1100000 }), /policy mismatch/);
  assert.equal(store.getLeaderboard('policy-50'), null);
  store.db.prepare('DELETE FROM tournament_price_policies WHERE tournament_id = ?').run('policy-50');
  assert.throws(() => store.ensureTournament({ id: 'policy-50', bracketUsdc: 50, startsAtMs: 1000000, endsAtMs: 1100000 }), /configuration mismatch/);
  assert.throws(() => store.assertSnapshotPolicy('policy-50', start.id), /policy mismatch/);
 } finally { store.close(); snapshots.close(); }
});
