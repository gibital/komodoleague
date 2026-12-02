import { CURRENT_PRICE_POLICY, marketSourceAllowed, priceObservation } from './price-policy.mjs';
export const BRACKETS = [50, 100, 250, 500, 1000, 2500, 5000, 10000];
export function upcomingTournaments(nowMs) {
  const now = new Date(nowMs);
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 1);
  const date = new Date(start);
  const month = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  return BRACKETS.map(bracketUsdc => ({ id: `${month}-${bracketUsdc}`, bracketUsdc, startsAtMs: start, endsAtMs: end, mode: 'paper', pricePolicy: CURRENT_PRICE_POLICY }));
}
export function demoTournaments(startMs, durationMs) {
  if (!Number.isSafeInteger(startMs) || startMs <= 0 || !Number.isSafeInteger(durationMs) || durationMs < 120000 || durationMs > 86400000 || !Number.isSafeInteger(startMs + durationMs)) throw new RangeError('Invalid demo tournament timing');
  return BRACKETS.map(bracketUsdc => ({ id: `demo-${startMs}-${bracketUsdc}`, bracketUsdc, startsAtMs: startMs, endsAtMs: startMs + durationMs, mode: 'paper', demo: true, pricePolicy: CURRENT_PRICE_POLICY }));
}
async function readJson(req) {
  let body = '';
  for await (const chunk of req) { body += chunk.toString('utf8'); if (body.length > 16384) throw new Error('Body too large'); }
  return JSON.parse(body);
}
export function createHandler({ market, auth, tournaments, snapshots, evolution, schedules, strategies, winnerArtifacts, demo = [], clock = Date.now }) {
  return async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const url = new URL(req.url || '/', 'http://localhost');
    const send = (status, body) => { res.writeHead(status); res.end(JSON.stringify(body)); };
    if (req.method === 'POST' && ['/v1/auth/challenge', '/v1/auth/verify'].includes(url.pathname)) {
      try { const input = await readJson(req); const result = url.pathname.endsWith('/challenge') ? auth.challenge(input.wallet, clock()) : auth.authenticate(input.id, input.signature, clock()); send(200, result); }
      catch { send(400, { error: 'Authentication failed.' }); }
      return;
    }
    if (req.method === 'GET' && url.pathname === '/health') { send(200, { status: 'ok' }); return; }
    if (req.method === 'GET' && url.pathname === '/v1/tournaments') { const now = clock(); send(200, { tournaments: [...upcomingTournaments(now), ...demo.filter(item => now < item.startsAtMs)] }); return; }
    if (req.method === 'GET' && url.pathname === '/v1/leaderboards') {
      try {
        const cursors = url.searchParams.getAll('before');
        if (cursors.length > 1) throw new Error('Invalid archive cursor');
        send(200, tournaments.listLeaderboards(cursors.length ? cursors[0] : null));
      } catch { send(400, { error: 'Archive cursor is invalid.' }); }
      return;
    }
    if (req.method === 'GET' && /^\/v1\/leaderboards\/[A-Za-z0-9_-]{1,80}\/winners$/.test(url.pathname)) {
      const tournamentId = url.pathname.split('/')[3];
      const winners = winnerArtifacts?.get(tournamentId);
      if (!winners) { send(404, { error: 'Winner artifacts not available.' }); return; }
      send(200, winners); return;
    }
    if (req.method === 'GET' && /^\/v1\/leaderboards\/[A-Za-z0-9_-]{1,80}$/.test(url.pathname)) {
      const tournamentId = url.pathname.split('/').at(-1);
      const leaderboard = tournaments.getLeaderboard(tournamentId);
      if (!leaderboard) { send(404, { error: 'Leaderboard not available.' }); return; }
      send(200, leaderboard); return;
    }
    if (req.method === 'GET' && url.pathname === '/v1/entries') {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
      const owner = auth.resolve(token, clock());
      if (!owner) { send(401, { error: 'Wallet verification required.' }); return; }
      send(200, { mode: 'paper', entries: tournaments.listEntries(owner) }); return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/paper/price-readiness') {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
      if (!auth.resolve(token, clock())) { send(401, { error: 'Wallet verification required.' }); return; }
      try {
        const input = await readJson(req);
        if (!Array.isArray(input.mints) || input.mints.length < 1 || input.mints.length > 100 || new Set(input.mints).size !== input.mints.length || input.mints.some(mint => typeof mint !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint))) throw new Error('Invalid mint list');
        const marketData = await market.prices(input.mints);
        const nowMs = clock();
        if (!marketSourceAllowed(marketData.source) || !Number.isSafeInteger(marketData.fetchedAtMs) || marketData.fetchedAtMs > nowMs || nowMs - marketData.fetchedAtMs >= 30000 || !Array.isArray(marketData.prices) || marketData.prices.length !== input.mints.length) throw new Error('Invalid market response');
        const prices = input.mints.map(mint => {
          const matching = marketData.prices.filter(item => item.mint === mint);
          const observation = priceObservation(matching.length === 1 ? matching[0] : null);
          const time = observation.time;
          const status = !Number.isSafeInteger(time) ? 'missing-timestamp' : time > marketData.fetchedAtMs ? 'future-timestamp' : nowMs - time >= 900000 ? 'stale' : 'fresh';
          return { mint, status, timestampKind: observation.kind, observedAtMs: Number.isSafeInteger(time) ? time : null };
        });
        send(200, { mode: 'paper', fetchedAtMs: marketData.fetchedAtMs, checkedAtMs: nowMs, maxTradeAgeMs: 900000, ready: prices.every(item => item.status === 'fresh'), prices });
      } catch { send(400, { error: 'Price check unavailable. Check selected tokens and the market connection.' }); }
      return;
    }
    if ((req.method === 'GET' || req.method === 'POST') && ['/v1/paper/schedules', '/v1/paper/schedules/cancel'].includes(url.pathname)) {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
      const owner = auth.resolve(token, clock());
      if (!owner) { send(401, { error: 'Wallet verification required.' }); return; }
      try {
        if (!schedules) throw new Error('Unavailable');
        if (req.method === 'GET' && url.pathname === '/v1/paper/schedules') {
          send(200, { mode: 'paper', schedules: schedules.list(url.searchParams.get('entryId'), owner) });
        } else if (req.method === 'POST') {
          const input = await readJson(req);
          if (url.pathname.endsWith('/cancel')) send(200, { mode: 'paper', schedule: schedules.cancel(input.id, owner) });
          else send(201, { mode: 'paper', schedule: schedules.create({ entryId: input.entryId, owner, inputMint: input.inputMint, outputMint: input.outputMint, inputUnits: input.inputUnits, minOutputUnits: input.minOutputUnits, dueAtMs: input.dueAtMs, expiresAtMs: input.expiresAtMs, nowMs: clock() }) });
        } else send(404, { error: 'Not found' });
      } catch { send(400, { error: 'Schedule unavailable. Check the entry, timing, and token pair.' }); }
      return;
    }
    if ((req.method === 'GET' || req.method === 'POST') && ['/v1/paper/strategies', '/v1/paper/strategies/cancel'].includes(url.pathname)) {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
      const owner = auth.resolve(token, clock());
      if (!owner) { send(401, { error: 'Wallet verification required.' }); return; }
      try {
        if (!strategies) throw new Error('Unavailable');
        if (req.method === 'GET' && url.pathname === '/v1/paper/strategies') send(200, { mode: 'paper', strategies: strategies.list(url.searchParams.get('entryId'), owner) });
        else if (req.method === 'POST') {
          const input = await readJson(req);
          if (url.pathname.endsWith('/cancel')) send(200, { mode: 'paper', strategy: strategies.cancel(input.id, owner) });
          else send(201, { mode: 'paper', strategy: strategies.create({ entryId: input.entryId, owner, inputMint: input.inputMint, outputMint: input.outputMint, inputUnits: input.inputUnits, minOutputUnits: input.minOutputUnits, maxInputUnits: input.maxInputUnits, maxTrades: input.maxTrades, intervalMs: input.intervalMs, expiresAtMs: input.expiresAtMs, rule: input.rule, nowMs: clock() }) });
        } else send(404, { error: 'Not found' });
      } catch { send(400, { error: 'Strategy unavailable. Check the entry, limits, timing, and token pair.' }); }
      return;
    }
    if (req.method === 'GET' && /^\/v1\/creatures\/[A-Za-z0-9_-]{1,80}$/.test(url.pathname)) {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
      const owner = auth.resolve(token, clock());
      if (!owner) { send(401, { error: 'Wallet verification required.' }); return; }
      const creature = evolution?.forEntry(url.pathname.split('/').at(-1), owner);
      if (!creature) { send(404, { error: 'Creature data not available.' }); return; }
      send(200, creature); return;
    }
    if (req.method === 'POST' && url.pathname === '/v1/entries') {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
      const owner = auth.resolve(token, clock());
      if (!owner) { send(401, { error: 'Wallet verification required.' }); return; }
      try {
        const input = await readJson(req);
        const nowMs = clock();
        const available = [...upcomingTournaments(nowMs), ...demo.filter(item => nowMs < item.startsAtMs)];
        const tournament = available.find(item => item.bracketUsdc === input.bracketUsdc && (input.tournamentId === undefined ? !item.demo : input.tournamentId === item.id));
        if (!tournament) throw new Error('Invalid bracket');
        tournaments.ensureTournament(tournament);
        const id = tournaments.createEntry({ tournamentId: tournament.id, owner, allocations: input.allocations, nowMs });
        send(201, { entry: tournaments.getEntry(id, owner), mode: 'paper', message: 'Simulated entry registered; no funds have been deposited.' });
      } catch { send(400, { error: 'Entry could not be registered. Check the allocation and whether this wallet is already entered.' }); }
      return;
    }
    if (req.method === 'POST' && ['/v1/paper/quote', '/v1/paper/trade'].includes(url.pathname)) {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
      const owner = auth.resolve(token, clock());
      if (!owner) { send(401, { error: 'Wallet verification required.' }); return; }
      try {
        const input = await readJson(req);
        const entry = tournaments.getEntry(input.entryId, owner);
        const now = clock();
        if (!entry?.portfolio || now < entry.startsAtMs || now >= entry.endsAtMs) throw new Error('Entry is not active');
        if (url.pathname.endsWith('/quote')) {
          if (input.inputMint === input.outputMint || !entry.portfolio.selectedMints.includes(input.inputMint) || !entry.portfolio.selectedMints.includes(input.outputMint)) throw new Error('Invalid pair');
          const snapshot = await snapshots.capture(market, [input.inputMint, input.outputMint]);
          tournaments.assertSnapshotPolicy(entry.tournamentId, snapshot.id);
          const quote = snapshots.paperQuote(snapshot.id, input.inputMint, input.outputMint, clock());
          const preview = executePaperTrade(entry.portfolio, { id: randomUUID(), inputMint: input.inputMint, outputMint: input.outputMint, inputUnits: input.inputUnits, minOutputUnits: '0' }, quote, clock());
          send(200, { mode: 'paper', snapshotId: snapshot.id, outputUnits: preview.trades.at(-1).outputUnits, feeBps: quote.feeBps, expiresAtMs: quote.expiresAtMs });
        } else {
          const updated = tournaments.executeTrade({ entryId: input.entryId, owner, snapshotId: input.snapshotId, order: input.order, nowMs: clock() });
          send(200, { mode: 'paper', entry: updated });
        }
      } catch { send(400, { error: 'Paper trade unavailable. Check the entry, balance, pair and price freshness.' }); }
      return;
    }
    if (req.method === 'POST' && ['/v1/paper/rebalance/preview', '/v1/paper/rebalance/commit'].includes(url.pathname)) {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
      const owner = auth.resolve(token, clock());
      if (!owner) { send(401, { error: 'Wallet verification required.' }); return; }
      try {
        const input = await readJson(req);
        const entry = tournaments.getEntry(input.entryId, owner), nowMs = clock();
        if (!entry?.portfolio || nowMs < entry.startsAtMs || nowMs >= entry.endsAtMs) throw new Error('Entry not active');
        if (url.pathname.endsWith('/preview')) {
          const snapshot = await snapshots.capture(market, entry.portfolio.selectedMints);
          tournaments.assertSnapshotPolicy(entry.tournamentId, snapshot.id);
          const requestId = randomUUID();
          const plan = planRebalance({ portfolio: entry.portfolio, targets: input.targets, snapshots, snapshotId: snapshot.id, requestId, nowMs: clock() });
          const expiresAtMs = Math.min(snapshot.fetchedAtMs + 30000, ...snapshot.prices.map(price => priceObservation(price).time + 900000));
          send(200, { mode: 'paper', requestId, snapshotId: snapshot.id, digest: plan.digest, expiresAtMs, totalValueUsdE24: plan.totalValueUsdE24, projectedBalances: plan.projectedBalances, plannedTrades: plan.plannedTrades });
        } else {
          const result = tournaments.executeRebalance({ entryId: input.entryId, owner, targets: input.targets, snapshotId: input.snapshotId, requestId: input.requestId, expectedDigest: input.digest, nowMs: clock() });
          send(200, { mode: 'paper', entry: result });
        }
      } catch { send(400, { error: 'Rebalance unavailable. Check allocations, price freshness, and whether your portfolio has changed.' }); }
      return;
    }
    if (req.method === 'GET' && url.pathname === '/v1/tokens/search') {
      try { send(200, await market.search(url.searchParams.get('q') || '')); }
      catch (error) { send(error instanceof RangeError ? 400 : 502, { error: error instanceof RangeError ? error.message : 'Market data unavailable. Please try again.' }); }
      return;
    }
    send(404, { error: 'Not found' });
  };
}
import { randomUUID } from 'node:crypto';
import { executePaperTrade } from './paper-trading.mjs';
import { planRebalance } from './rebalance.mjs';
