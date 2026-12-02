import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { SnapshotStore } from './snapshots.mjs';
import { TournamentStore } from './tournaments.mjs';
import { EvolutionSamples } from './evolution-samples.mjs';
import { WinnerArtifacts } from './winner-artifacts.mjs';
import { evolve } from '../mobile/src/evolution.ts';

const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const owners = ['So11111111111111111111111111111111111111112', 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3', '11111111111111111111111111111111', usd];
test('freezes replayable top-three artifacts once, after a settled tournament', async () => {
 const snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
 const evolution = new EvolutionSamples(tournaments, snapshots), winners = new WinnerArtifacts(tournaments, snapshots, evolution);
 try {
  tournaments.createTournament({ id: 'winners-50', bracketUsdc: 50, startsAtMs: 1000000, endsAtMs: 2000000 });
  const ids = owners.map(owner => tournaments.createEntry({ tournamentId: 'winners-50', owner, allocations: [{ mint: usd, basisPoints: 10000 }], nowMs: 999999 }));
  let now = 1000000;
  const market = { prices: async mints => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: now, prices: mints.map(mint => ({ mint, priceUsdE18: '1000000000000000000', lastTradeAtMs: now - 1000 })) }) };
  const start = await snapshots.capture(market, [usd]);
  tournaments.bindStartSnapshot('winners-50', start.id, now);
  ids.forEach((entryId, i) => tournaments.activateEntry({ entryId, owner: owners[i], snapshotId: start.id, nowMs: now }));
  assert.throws(() => winners.freeze('winners-50', now), /not settled/);
  evolution.record('winners-50', start.id, now);
  now = 2000000;
  const end = await snapshots.capture(market, [usd]);
  tournaments.settle({ tournamentId: 'winners-50', snapshotId: end.id, nowMs: now });
  assert.deepEqual(winners.pending(), ['winners-50']);
  const frozen = winners.freeze('winners-50', now);
  assert.equal(frozen.artifacts.length, 3);
  assert.deepEqual(frozen.artifacts.map(item => item.rank), [1, 2, 3]);
  for (const artifact of frozen.artifacts) {
   assert.equal(artifact.status, 'awaiting-render');
   assert.equal(artifact.endSnapshotId, end.id);
   assert.equal(artifact.input.snapshots.at(-1).time, now);
   assert.deepEqual(evolve(artifact.input), artifact.evolution);
   assert.match(artifact.engineSha256, /^[0-9a-f]{64}$/);
   const { commitmentSha256, status, ...payload } = artifact;
   assert.equal(commitmentSha256, createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
  }
  assert.deepEqual(winners.freeze('winners-50', now + 1), frozen);
  assert.deepEqual(winners.get('winners-50'), frozen);
  assert.deepEqual(winners.pending(), []);
 } finally { tournaments.close(); snapshots.close(); }
});
