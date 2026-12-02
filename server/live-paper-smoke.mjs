// Explicitly invoked, disposable end-to-end paper test using real CoinGecko data.
// The signing key, ledger and result live only in memory; nothing touches Solana.
import { createServer } from 'node:http';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { setTimeout as sleep } from 'node:timers/promises';
import { WalletAuth } from './auth.mjs';
import { SnapshotStore } from './snapshots.mjs';
import { TournamentStore } from './tournaments.mjs';
import { createHandler, demoTournaments } from './http.mjs';
import { EvolutionSamples } from './evolution-samples.mjs';
import { WinnerArtifacts } from './winner-artifacts.mjs';
import { createStartCoordinator } from './coordinator.mjs';
import { createMarketClient } from './market.mjs';

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(bytes) {
  let number = BigInt(`0x${Buffer.from(bytes).toString('hex')}`), result = '';
  while (number) { result = alphabet[Number(number % 58n)] + result; number /= 58n; }
  for (const byte of bytes) { if (byte) break; result = `1${result}`; }
  return result;
}
const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const sol = 'So11111111111111111111111111111111111111112';
const market = createMarketClient({ apiKey: process.env.COINGECKO_API_KEY, tier: process.env.COINGECKO_API_TIER || 'pro' });
const auth = new WalletAuth(':memory:', 'localhost'), snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
const evolution = new EvolutionSamples(tournaments, snapshots), winnerArtifacts = new WinnerArtifacts(tournaments, snapshots, evolution);
const start = Date.now() + 15000, demo = demoTournaments(start, 120000), selected = demo[0];
const coordinator = createStartCoordinator({ tournaments, snapshots, market, evolution, winnerArtifacts });
const server = createServer(createHandler({ market, auth, tournaments, snapshots, evolution, winnerArtifacts, demo }));
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const address = server.address();
if (!address || typeof address === 'string') throw new Error('Unable to start local smoke-test server');
const base = `http://127.0.0.1:${address.port}`;
async function call(method, path, body, token) {
  const response = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(`${path}: ${typeof data.error === 'string' ? data.error : response.status}`);
  return data;
}
async function waitUntil(time) { await sleep(Math.max(0, time - Date.now())); }
try {
  const pair = generateKeyPairSync('ed25519'), wallet = b58(pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
  const challenge = await call('POST', '/v1/auth/challenge', { wallet });
  const signature = b58(sign(null, Buffer.from(challenge.message), pair.privateKey));
  const session = await call('POST', '/v1/auth/verify', { id: challenge.id, signature });
  assert.equal(session.wallet, wallet);
  const readiness = await call('POST', '/v1/paper/price-readiness', { mints: [usd, sol] }, session.token);
  if (!readiness.ready) throw new Error('CoinGecko prices do not meet the paper freshness policy');
  const registered = await call('POST', '/v1/entries', { tournamentId: selected.id, bracketUsdc: 50, allocations: [{ mint: usd, basisPoints: 8000 }, { mint: sol, basisPoints: 2000 }] }, session.token);
  assert.equal(registered.mode, 'paper');
  console.log('Verified an ephemeral wallet and registered a simulated entry.');
  await waitUntil(start);
  const started = await coordinator.tick();
  assert.ok(started.some(result => result.status === 'activated'), `Start failed: ${started.map(result => result.status).join(', ')}`);
  assert.ok(started.some(result => result.status === 'evolution-sampled'), 'Start evolution sample missing');
  const quote = await call('POST', '/v1/paper/quote', { entryId: registered.entry.id, inputMint: usd, outputMint: sol, inputUnits: '1000000' }, session.token);
  const trade = await call('POST', '/v1/paper/trade', { entryId: registered.entry.id, snapshotId: quote.snapshotId, order: { id: randomUUID(), inputMint: usd, outputMint: sol, inputUnits: '1000000', minOutputUnits: quote.outputUnits } }, session.token);
  assert.equal(trade.mode, 'paper'); assert.equal(trade.entry.portfolio.trades.length, 1);
  console.log('Started the round and recorded one simulated trade using live CoinGecko prices. Waiting for the two-minute finish.');
  await waitUntil(selected.endsAtMs);
  const finished = await coordinator.tick();
  assert.ok(finished.some(result => result.status === 'settled'), `Settlement failed: ${finished.map(result => result.status).join(', ')}`);
  assert.ok(finished.some(result => result.status === 'winner-artifacts-frozen'), 'Winner artifact not frozen');
  const leaderboard = await call('GET', `/v1/leaderboards/${selected.id}`);
  const winners = await call('GET', `/v1/leaderboards/${selected.id}/winners`);
  assert.equal(leaderboard.mode, 'paper'); assert.equal(leaderboard.standings.length, 1);
  assert.equal(winners.mode, 'paper'); assert.equal(winners.artifacts.length, 1);
  assert.equal(winners.artifacts[0].wallet, wallet); assert.equal(winners.artifacts[0].status, 'awaiting-render');
  console.log('PASS: simulated round settled and its winner traits were frozen. No tokens moved and no NFT was minted.');
} finally {
  await new Promise(resolve => server.close(resolve));
  tournaments.close(); snapshots.close(); auth.close();
}
