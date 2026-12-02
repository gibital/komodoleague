import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { SnapshotStore } from './snapshots.mjs';
import { TournamentStore } from './tournaments.mjs';
import { EvolutionSamples } from './evolution-samples.mjs';
const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', sol = 'So11111111111111111111111111111111111111112', owner = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
test('recorded samples deterministically drive evolution and remain owner scoped', async () => {
 const snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots), evolution = new EvolutionSamples(tournaments, snapshots);
 try {
  const start = 1000000, later = start + 3600000;
  tournaments.createTournament({ id: 'sample-50', bracketUsdc: 50, startsAtMs: start, endsAtMs: later + 1000000 });
  const id = tournaments.createEntry({ tournamentId: 'sample-50', owner, allocations: [{ mint: usd, basisPoints: 5000 }, { mint: sol, basisPoints: 5000 }], nowMs: start - 1 });
  const market = (time, solPrice) => ({ prices: async mints => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: time, prices: mints.map(mint => ({ mint, priceUsdE18: mint === usd ? '1000000000000000000' : solPrice, lastTradeAtMs: time - 1000 })) }) });
  const first = await snapshots.capture(market(start, '200000000000000000000'), [usd, sol]);
  tournaments.bindStartSnapshot('sample-50', first.id, start);
  tournaments.activateEntry({ entryId: id, owner, snapshotId: first.id, nowMs: start });
  evolution.record('sample-50', first.id, start);
  assert.deepEqual(evolution.forEntry(id, owner).evolution.traits, []);
  assert.equal(evolution.forEntry(id, sol), null);
  const next = await snapshots.capture(market(later, '400000000000000000000'), [usd, sol]);
  evolution.record('sample-50', next.id, later);
  const result = evolution.forEntry(id, owner);
  assert.equal(result.evolution.returnBps, 5000);
  assert.ok(result.evolution.traits.includes('armor:jade'));
  assert.equal(result.input.snapshots.length, 2);
  assert.throws(() => evolution.record('sample-50', next.id, later), /sequence/);
 } finally { tournaments.close(); snapshots.close(); }
});
