import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { Readable } from 'node:stream';
import { generateKeyPairSync, sign } from 'node:crypto';
import { WalletAuth } from './auth.mjs';
import { TournamentStore } from './tournaments.mjs';
import { SnapshotStore } from './snapshots.mjs';
import { createHandler, upcomingTournaments, demoTournaments } from './http.mjs';
import { createStartCoordinator } from './coordinator.mjs';
import { EvolutionSamples } from './evolution-samples.mjs';
import { WinnerArtifacts } from './winner-artifacts.mjs';
import { PaperSchedules, createScheduleWorker } from './schedules.mjs';
import { PaperStrategies, createStrategyWorker } from './strategies.mjs';
const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(bytes) { let n = BigInt(`0x${Buffer.from(bytes).toString('hex')}`), result = ''; while (n) { result = alphabet[Number(n % 58n)] + result; n /= 58n; } for (const x of bytes) { if (x) break; result = `1${result}`; } return result; }
async function request(handler, method, url, body, token) {
 const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []); req.method = method; req.url = url; req.headers = token ? { authorization: `Bearer ${token}` } : {};
 const res = { status: 200, setHeader() {}, writeHead(status) { this.status = status; }, end(data) { this.body = JSON.parse(data); } };
 await handler(req, res); return res;
}
test('calendar selects next UTC month, including year rollover', () => {
 const t = upcomingTournaments(Date.UTC(2026, 11, 31, 23, 59))[0];
 assert.equal(t.id, '2027-01-50'); assert.equal(t.startsAtMs, Date.UTC(2027, 0, 1)); assert.equal(t.endsAtMs, Date.UTC(2027, 1, 1));
});
test('price readiness reports stale and missing trade timestamps without treating them as fresh', async () => {
 const auth = new WalletAuth(':memory:', 'localhost');
 try {
  const now = 2000000, pair = generateKeyPairSync('ed25519');
  const wallet = b58(pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
  const challenge = auth.challenge(wallet, now), token = auth.authenticate(challenge.id, b58(sign(null, Buffer.from(challenge.message), pair.privateKey)), now).token;
  const mints = ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'So11111111111111111111111111111111111111112', 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'];
  const market = { prices: async requested => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: now, prices: requested.map((mint, index) => ({ mint, lastTradeAtMs: [now - 1000, now - 900000, null][index] })) }) };
  const handler = createHandler({ auth, market, clock: () => now });
  assert.equal((await request(handler, 'POST', '/v1/paper/price-readiness', { mints })).status, 401);
  const checked = await request(handler, 'POST', '/v1/paper/price-readiness', { mints }, token);
  assert.equal(checked.status, 200); assert.equal(checked.body.ready, false);
  assert.deepEqual(checked.body.prices.map(price => price.status), ['fresh', 'stale', 'missing-timestamp']);
  assert.equal((await request(handler, 'POST', '/v1/paper/price-readiness', { mints: [mints[0], mints[0]] }, token)).status, 400);
 } finally { auth.close(); }
});
test('an opt-in short paper round runs from signed registration through frozen winners', async () => {
 const auth = new WalletAuth(':memory:', 'localhost'), snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
 try {
  let now = Date.UTC(2026, 11, 2), start = now + 60000;
  const demo = demoTournaments(start, 120000), evolution = new EvolutionSamples(tournaments, snapshots), winnerArtifacts = new WinnerArtifacts(tournaments, snapshots, evolution);
  assert.throws(() => demoTournaments(start, 1000), /timing/);
  const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', sol = 'So11111111111111111111111111111111111111112';
  const market = { prices: async mints => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: now, prices: mints.map(mint => ({ mint, priceSource: 'coingecko-aggregate', coinId: mint === usd ? 'usd-coin' : 'solana', priceUsdE18: mint === usd ? '1000000000000000000' : '200000000000000000000', lastUpdatedAtMs: now - 1000 })) }) };
  const handler = createHandler({ auth, tournaments, snapshots, evolution, winnerArtifacts, market, demo, clock: () => now });
  const coordinator = createStartCoordinator({ tournaments, snapshots, evolution, winnerArtifacts, market, clock: () => now });
  assert.equal((await request(handler, 'GET', '/v1/tournaments')).body.tournaments.filter(item => item.demo).length, 8);
  const pair = generateKeyPairSync('ed25519'), wallet = b58(pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
  const challenge = auth.challenge(wallet, now), signature = b58(sign(null, Buffer.from(challenge.message), pair.privateKey));
  const token = auth.authenticate(challenge.id, signature, now).token;
  const requestEntry = { tournamentId: demo[0].id, bracketUsdc: 50, allocations: [{ mint: usd, basisPoints: 8000 }, { mint: sol, basisPoints: 2000 }] };
  assert.equal((await request(handler, 'POST', '/v1/entries', { ...requestEntry, tournamentId: 'unknown' }, token)).status, 400);
  assert.equal((await request(handler, 'POST', '/v1/entries', { ...requestEntry, bracketUsdc: 100 }, token)).status, 400);
  const registered = await request(handler, 'POST', '/v1/entries', requestEntry, token);
  assert.equal(registered.status, 201);
  now = start;
  const started = await coordinator.tick();
  assert.ok(started.some(result => result.status === 'activated'));
  assert.ok(started.some(result => result.status === 'evolution-sampled'));
  assert.equal((await request(handler, 'POST', '/v1/entries', requestEntry, token)).status, 400);
  assert.equal((await request(handler, 'GET', '/v1/tournaments')).body.tournaments.some(item => item.demo), false);
  now += 1000;
  const quote = await request(handler, 'POST', '/v1/paper/quote', { entryId: registered.body.entry.id, inputMint: usd, outputMint: sol, inputUnits: '1000000' }, token);
  assert.equal(quote.status, 200);
  const traded = await request(handler, 'POST', '/v1/paper/trade', { entryId: registered.body.entry.id, snapshotId: quote.body.snapshotId, order: { id: 'demo-trade', inputMint: usd, outputMint: sol, inputUnits: '1000000', minOutputUnits: quote.body.outputUnits } }, token);
  assert.equal(traded.status, 200);
  now = start + 120000;
  const finished = await coordinator.tick();
  assert.ok(finished.some(result => result.status === 'settled'));
  assert.ok(finished.some(result => result.status === 'winner-artifacts-frozen'));
  const archive = await request(handler, 'GET', '/v1/leaderboards');
  assert.equal(archive.body.mode, 'paper'); assert.equal(archive.body.tournaments[0].id, demo[0].id);
  assert.equal((await request(handler, 'GET', '/v1/leaderboards?before=missing')).status, 400);
  const result = await request(handler, 'GET', `/v1/leaderboards/${demo[0].id}/winners`);
  assert.equal(result.body.mode, 'paper'); assert.equal(result.body.artifacts[0].wallet, wallet);
  assert.equal(result.body.artifacts[0].input.snapshots.at(-1).time, now);
 } finally { tournaments.close(); snapshots.close(); auth.close(); }
});
test('verified session registers one paper entry and cannot impersonate another wallet', async () => {
 const auth = new WalletAuth(':memory:', 'localhost'), snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
 try {
  const now = Date.UTC(2026, 11, 2), pair = generateKeyPairSync('ed25519');
  const wallet = b58(pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
  const handler = createHandler({ auth, tournaments, market: {}, clock: () => now });
  const entry = { bracketUsdc: 50, owner: 'untrusted', allocations: [{ mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', basisPoints: 10000 }] };
  assert.equal((await request(handler, 'POST', '/v1/entries', entry)).status, 401);
  const challenge = await request(handler, 'POST', '/v1/auth/challenge', { wallet });
  const signature = b58(sign(null, Buffer.from(challenge.body.message), pair.privateKey));
  const session = await request(handler, 'POST', '/v1/auth/verify', { id: challenge.body.id, signature });
  assert.equal(session.status, 200);
  const result = await request(handler, 'POST', '/v1/entries', entry, session.body.token);
  assert.equal(result.status, 201); assert.equal(result.body.entry.owner, wallet); assert.equal(result.body.mode, 'paper');
  assert.equal((await request(handler, 'POST', '/v1/entries', entry, session.body.token)).status, 400);
  assert.equal((await request(handler, 'POST', '/v1/auth/verify', { id: challenge.body.id, signature })).status, 400);
 } finally { tournaments.close(); snapshots.close(); auth.close(); }
});
test('paper quotes and trades use stored snapshots, enforce owner and prevent order replay', async () => {
 const auth = new WalletAuth(':memory:', 'localhost'), snapshots = new SnapshotStore(':memory:'), tournaments = new TournamentStore(':memory:', snapshots);
 try {
  const schedules = new PaperSchedules(tournaments, snapshots);
  const strategies = new PaperStrategies(tournaments, snapshots);
  let now = Date.UTC(2026, 11, 2);
  const pair = generateKeyPairSync('ed25519');
  const wallet = b58(pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
  const usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', sol = 'So11111111111111111111111111111111111111112';
  const market = { prices: async mints => ({ source: 'coingecko-solana-paper-v2', fetchedAtMs: now, prices: mints.map(mint => ({ mint, priceUsdE18: mint === usd ? '1000000000000000000' : '200000000000000000000', rawUsd: mint === usd ? '1' : '200', lastTradeAtMs: now - 1000 })) }) };
  const handler = createHandler({ auth, tournaments, snapshots, schedules, strategies, market, clock: () => now });
  const challenge = auth.challenge(wallet, now), signature = b58(sign(null, Buffer.from(challenge.message), pair.privateKey));
  let token = auth.authenticate(challenge.id, signature, now).token;
  const registered = await request(handler, 'POST', '/v1/entries', { bracketUsdc: 50, allocations: [{ mint: usd, basisPoints: 8000 }, { mint: sol, basisPoints: 2000 }] }, token);
  now = Date.UTC(2027, 0, 1);
  const freshChallenge = auth.challenge(wallet, now), freshSignature = b58(sign(null, Buffer.from(freshChallenge.message), pair.privateKey));
  token = auth.authenticate(freshChallenge.id, freshSignature, now).token;
  const start = await snapshots.capture(market, [usd, sol]);
  tournaments.activateEntry({ entryId: registered.body.entry.id, owner: wallet, snapshotId: start.id, nowMs: now });
  const list = await request(handler, 'GET', '/v1/entries', null, token);
  assert.equal(list.body.entries.length, 1);
  const quote = await request(handler, 'POST', '/v1/paper/quote', { entryId: registered.body.entry.id, inputMint: usd, outputMint: sol, inputUnits: '10000000' }, token);
  assert.equal(quote.status, 200); assert.equal(quote.body.outputUnits, '49850');
  const order = { id: 'order1', inputMint: usd, outputMint: sol, inputUnits: '10000000', minOutputUnits: quote.body.outputUnits };
  const trade = { entryId: registered.body.entry.id, snapshotId: quote.body.snapshotId, order };
  const result = await request(handler, 'POST', '/v1/paper/trade', trade, token);
  assert.equal(result.status, 200); assert.equal(result.body.entry.portfolio.balances[usd], '30000000');
  assert.equal((await request(handler, 'POST', '/v1/paper/trade', trade, token)).status, 400);
  assert.equal((await request(handler, 'POST', '/v1/paper/quote', { ...trade, inputMint: usd, outputMint: wallet, inputUnits: '1' }, token)).status, 400);
  assert.equal((await request(handler, 'POST', '/v1/paper/trade', trade)).status, 401);
  const scheduled = await request(handler, 'POST', '/v1/paper/schedules', { entryId: registered.body.entry.id, inputMint: usd, outputMint: sol, inputUnits: '10000000', minOutputUnits: '49000', dueAtMs: now + 1000, expiresAtMs: now + 60000, owner: 'untrusted' }, token);
  assert.equal(scheduled.status, 201);
  assert.equal((await request(handler, 'GET', `/v1/paper/schedules?entryId=${registered.body.entry.id}`, null, token)).body.schedules.length, 1);
  now += 1000;
  await createScheduleWorker({ schedules, snapshots, market, clock: () => now }).tick();
  assert.equal(schedules.get(scheduled.body.schedule.id, wallet).status, 'executed');
  assert.equal(tournaments.getEntry(registered.body.entry.id, wallet).portfolio.balances[usd], '20000000');
  const strategy = await request(handler, 'POST', '/v1/paper/strategies', { entryId: registered.body.entry.id, inputMint: usd, outputMint: sol, inputUnits: '10000000', minOutputUnits: '0', maxInputUnits: '10000000', maxTrades: 1, intervalMs: 60000, expiresAtMs: now + 120000, rule: { op: 'price', mint: sol, comparator: 'lte', priceUsdE18: '200000000000000000000' }, owner: 'untrusted' }, token);
  assert.equal(strategy.status, 201);
  assert.equal((await request(handler, 'GET', `/v1/paper/strategies?entryId=${registered.body.entry.id}`, null, token)).body.strategies.length, 1);
  now += 60000;
  await createStrategyWorker({ strategies, snapshots, market, clock: () => now }).tick();
  assert.equal(strategies.get(strategy.body.strategy.id, wallet).status, 'completed');
  assert.equal(tournaments.getEntry(registered.body.entry.id, wallet).portfolio.balances[usd], '10000000');
  assert.equal((await request(handler, 'POST', '/v1/paper/strategies/cancel', { id: strategy.body.strategy.id })).status, 401);
  const targets = [{ mint: usd, basisPoints: 5000 }, { mint: sol, basisPoints: 5000 }];
  const preview = await request(handler, 'POST', '/v1/paper/rebalance/preview', { entryId: registered.body.entry.id, targets }, token);
  assert.equal(preview.status, 200); assert.equal(preview.body.mode, 'paper');
  const rebalance = { entryId: registered.body.entry.id, targets, snapshotId: preview.body.snapshotId, requestId: preview.body.requestId, digest: preview.body.digest };
  assert.equal((await request(handler, 'POST', '/v1/paper/rebalance/commit', { ...rebalance, digest: '0'.repeat(64) }, token)).status, 400);
  assert.equal((await request(handler, 'POST', '/v1/paper/rebalance/commit', rebalance, token)).status, 200);
  assert.equal((await request(handler, 'POST', '/v1/paper/rebalance/commit', rebalance, token)).status, 400);
  assert.equal((await request(handler, 'POST', '/v1/paper/rebalance/preview', { entryId: registered.body.entry.id, targets })).status, 401);
  const oldPreview = await request(handler, 'POST', '/v1/paper/rebalance/preview', { entryId: registered.body.entry.id, targets }, token);
  const interveningQuote = await request(handler, 'POST', '/v1/paper/quote', { entryId: registered.body.entry.id, inputMint: usd, outputMint: sol, inputUnits: '1000000' }, token);
  const interveningOrder = { id: 'after-preview', inputMint: usd, outputMint: sol, inputUnits: '1000000', minOutputUnits: interveningQuote.body.outputUnits };
  assert.equal((await request(handler, 'POST', '/v1/paper/trade', { entryId: registered.body.entry.id, snapshotId: interveningQuote.body.snapshotId, order: interveningOrder }, token)).status, 200);
  const changed = await request(handler, 'POST', '/v1/paper/rebalance/commit', { entryId: registered.body.entry.id, targets, snapshotId: oldPreview.body.snapshotId, requestId: oldPreview.body.requestId, digest: oldPreview.body.digest }, token);
  assert.equal(changed.status, 400);
 } finally { tournaments.close(); snapshots.close(); auth.close(); }
});
