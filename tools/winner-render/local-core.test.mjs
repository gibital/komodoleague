import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { createUmi } from '@metaplex-foundation/umi-bundle-defaults';
import { mplCore } from '@metaplex-foundation/mpl-core';
import { generateSigner, signerIdentity, sol } from '@metaplex-foundation/umi';
import { PNG } from 'pngjs';
import { SnapshotStore } from '../../server/snapshots.mjs';
import { TournamentStore } from '../../server/tournaments.mjs';
import { EvolutionSamples } from '../../server/evolution-samples.mjs';
import { WinnerArtifacts } from '../../server/winner-artifacts.mjs';
import { MintReservations } from '../../server/mint-reservations.mjs';
import { makeMetadata } from './metadata.mjs';
import { stageSignedMint, broadcastRecordedMint, inspectRecordedMint } from './submit-mint.mjs';

const CORE = 'CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d';
const DEVNET = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const USD = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const program = process.env.KOMODO_CORE_PROGRAM_FILE || '/private/tmp/komodo-metaplex-core-devnet.so';

test('local validator executes the recorded winner mint using the public Core program', { timeout: 120000 }, async () => {
 assert.ok(existsSync(program), 'Set KOMODO_CORE_PROGRAM_FILE to a verified devnet Core program dump');
 const dir = mkdtempSync(join(tmpdir(), 'komodo-core-validator-'));
 const validator = spawn('solana-test-validator', ['--reset', '--ledger', join(dir, 'ledger'), '--rpc-port', '18879', '--faucet-port', '19880', '--bpf-program', CORE, program, '--quiet'], { stdio: ['ignore', 'ignore', 'pipe'] });
 let errors = ''; validator.stderr.on('data', chunk => { errors += chunk.toString().slice(0, 2000); });
 const snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
 try {
  const umi = createUmi('http://127.0.0.1:18879').use(mplCore());
  const payer = generateSigner(umi); umi.use(signerIdentity(payer));
  let ready = false;
  for (let i = 0; i < 60; i++) {
   if (validator.exitCode !== null) throw new Error(`Validator exited: ${errors}`);
   try { await umi.rpc.getLatestBlockhash({ commitment: 'confirmed' }); ready = true; break; } catch { await sleep(500); }
  }
  assert.ok(ready, `Validator did not start: ${errors}`);
  assert.notEqual(await umi.rpc.getGenesisHash(), DEVNET);
  await umi.rpc.airdrop(payer.publicKey, sol(2));
  // This test-only substitution permits the devnet-only workflow on the local
  // chain. All signing, RPC calls and program execution below are real locally.
  umi.rpc.getGenesisHash = async () => DEVNET;
  const evolution = new EvolutionSamples(tournaments, snapshots), winners = new WinnerArtifacts(tournaments, snapshots, evolution), reservations = new MintReservations(tournaments, winners);
  tournaments.createTournament({ id: 'local-core-50', bracketUsdc: 50, startsAtMs: 1000000, endsAtMs: 2000000 });
  const entryId = tournaments.createEntry({ tournamentId: 'local-core-50', owner: payer.publicKey, nowMs: 999999, allocations: [{ mint: USD, basisPoints: 10000 }] });
  let now = 1000000;
  const market = { prices: async mints => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: now, prices: mints.map(mint => ({ mint, priceUsdE18: '1000000000000000000', lastTradeAtMs: now - 1000 })) }) };
  const start = await snapshots.capture(market, [USD]); tournaments.bindStartSnapshot('local-core-50', start.id, now); tournaments.activateEntry({ entryId, owner: payer.publicKey, snapshotId: start.id, nowMs: now }); evolution.record('local-core-50', start.id, now);
  now = 2000000; const end = await snapshots.capture(market, [USD]); tournaments.settle({ tournamentId: 'local-core-50', snapshotId: end.id, nowMs: now });
  const winner = winners.freeze('local-core-50', now).artifacts[0];
  const png = PNG.sync.write({ width: 768, height: 768, data: Buffer.alloc(768 * 768 * 4) });
  const render = { schema: 1, kind: 'paper-winner-render', winnerCommitmentSha256: winner.commitmentSha256, tournamentId: winner.tournamentId, wallet: payer.publicKey, rank: 1, traits: winner.evolution.traits, imageSha256: createHash('sha256').update(png).digest('hex'), sceneSha256: 'a'.repeat(64) };
  const metadataBytes = Buffer.from(JSON.stringify(makeMetadata(winner, render, png, 'https://example.com/image.png')));
  const fetchImpl = async url => new Response(url.endsWith('metadata.json') ? metadataBytes : png);
  const args = { umi, reservations, tournamentId: 'local-core-50', entryId, render, png, metadataBytes, metadataUri: 'https://example.com/metadata.json', masterSecret: Buffer.alloc(32, 21), nowMs: now };
  const staged = await stageSignedMint(args, { allowedOrigins: ['https://example.com'], fetchImpl });
  const broadcast = { umi, reservations, tournamentId: 'local-core-50', entryId, allowedOrigins: ['https://example.com'], fetchImpl };
  assert.equal((await broadcastRecordedMint(broadcast)).status, 'submitted');
  let outcome;
  for (let i = 0; i < 90; i++) { outcome = await inspectRecordedMint(broadcast); if (outcome.status === 'finalized' || outcome.status === 'failed') break; await sleep(500); }
  assert.equal(outcome?.status, 'finalized');
  assert.equal(outcome.asset.assetAddress, staged.reservation.assetAddress); assert.equal(outcome.asset.recipient, payer.publicKey);
  assert.deepEqual(reservations.getAttempt('local-core-50', entryId).signature, staged.attempt.signature);
 } finally {
  tournaments.close(); snapshots.close(); validator.kill('SIGTERM');
  await Promise.race([new Promise(resolve => validator.once('exit', resolve)), sleep(5000)]);
  if (validator.exitCode === null) validator.kill('SIGKILL');
  rmSync(dir, { recursive: true, force: true });
 }
});
