const test = require('node:test');
const assert = require('node:assert/strict');
const { planRivals } = require('./rivals.cjs');
const { Room } = require('./server.cjs');
const { seal } = require('./public/seal.mjs');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

// Inject a reproducible stream for tests only. The HTTP endpoint accepts no seed.
function seeded(seed) {
  return (limit) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * limit);
  };
}

test('random rival schedules preserve wallet, funding and referral invariants across 500 rooms', () => {
  const counts = new Set(),
    sizes = new Set(),
    referrals = new Set();
  const bins = [0, 0, 0, 0],
    popularity = [0, 0, 0];
  let positions = 0,
    raises = 0,
    eligible = 0,
    referred = 0,
    walletCount = 0;
  const draw = seeded(605);
  for (let i = 0; i < 500; i++) {
    const { wallets, events } = planRivals(30, 900, draw);
    assert.ok(wallets.length >= 36 && wallets.length <= 54);
    sizes.add(wallets.length);
    const seen = new Set(),
      latest = new Map(),
      funds = new Map();
    const eggs = Array.from({ length: 30 }, () => new Set());
    let previousTime = -1;
    for (const event of events) {
      const { position, at, ticks, raise } = event;
      const { wallet, id } = position;
      assert.ok(at >= previousTime && at >= 0 && at < 900);
      previousTime = at;
      assert.ok(Number.isInteger(ticks) && ticks >= 1 && ticks <= 300);
      if (!seen.has(wallet) && wallet.target) {
        assert.notEqual(wallet.target.wallet, wallet);
        assert.ok(latest.has(wallet.target));
      }
      seen.add(wallet);
      const last = latest.get(position);
      if (raise) {
        assert.ok(last && !last.raise && at > last.at && ticks > last.ticks);
        raises++;
      } else {
        assert.ok(at < 810 && !last && !eggs[id].has(wallet));
        positions++;
        eggs[id].add(wallet);
      }
      funds.set(wallet, (funds.get(wallet) || 0) + ticks - (last?.ticks ?? 0) + 1);
      latest.set(position, event);
    }
    for (const { ticks } of latest.values()) {
      bins[ticks <= 20 ? 0 : ticks <= 60 ? 1 : ticks <= 150 ? 2 : 3]++;
      if (ticks > 1) eligible++;
    }
    for (const w of wallets) assert.equal(funds.get(w), w.funding);
    for (const set of eggs) {
      assert.ok(set.size >= 2 && set.size <= 12);
      counts.add(set.size);
      popularity[set.size <= 4 ? 0 : set.size <= 7 ? 1 : 2]++;
    }
    const n = wallets.filter((w) => w.target).length;
    referrals.add(n);
    referred += n;
    walletCount += wallets.length;
  }
  assert.equal(sizes.size, 19);
  assert.equal(counts.size, 11);
  assert.ok(referrals.size > 10);
  const near = (got, expected) => assert.ok(Math.abs(got - expected) < 0.015, got + ' vs ' + expected);
  bins.forEach((n, i) => near(n / positions, [0.6, 0.3, 0.09, 0.01][i]));
  popularity.forEach((n, i) => near(n / 15000, [0.65, 0.3, 0.05][i]));
  near(raises / eligible, 0.25);
  near(referred / (walletCount - 500), 0.35);
});

test('blind rehearsal processes missed snapshots, a human bid and every scheduled rival exactly once', async () => {
  let time = 0;
  const room = new Room({ clock: () => time, draw: seeded(44) });
  const start = room.handle('tester', 'join');
  const { events } = room.rivals;
  const wallets = [...new Set(events.map((e) => e.position.wallet))];
  const wasm = new WebAssembly.Module(
    readFileSync(join(__dirname, 'prover/target/wasm32-wasip1/release/komodo-proof.wasm')),
  );
  const { request } = await seal(start, 0, 350, () => null, wasm);
  const live = room.handle('tester', 'bid', request);
  assert.equal(live.solo, true);
  assert.equal(live.results, undefined);
  assert.equal(live.rivalStats, undefined);
  assert.equal(live.summary.collateral, null);
  const next = room.handle('tester', 'day');
  assert.equal(next.time, 60);
  assert.equal(next.summary.prizeAsOf, 60);
  assert.ok(next.summary.prizeUnits > 2 * (1 + events.filter((e) => e.at < 60).length));
  assert.equal(next.rivalStats, undefined);
  time = 181;
  const missed = room.handle('tester', 'state');
  assert.equal(missed.summary.asOf, 240);
  assert.equal(missed.summary.prizeAsOf, 240);
  assert.ok(missed.summary.prizeUnits > 2 * (1 + events.filter((e) => e.at < 240).length));
  assert.deepEqual(room.handle('tester', 'state').summary, missed.summary);
  assert.equal(missed.results, undefined);
  // Freeze the final book just before close to compare MPC against real settlement.
  room.rivals.playThrough(room, 899);
  const prize = require('./mpc/index.cjs').dailyPrize(room.pool, room.orders.values());
  const end = room.handle('tester', 'advance');
  assert.equal(end.economics.prizeUnits, prize);
  const final = new Map(events.map((e) => [e.position, e.ticks]));
  assert.equal(end.phase, 'closed');
  assert.equal(end.mine[0].outcome, 'won');
  assert.equal(end.rivalStats.wallets, wallets.length);
  assert.equal(end.rivalStats.referred, wallets.filter((w) => w.target).length);
  assert.equal(end.rivalStats.raises, events.length - final.size);
  assert.equal(end.rivalStats.positions, final.size);
  assert.equal(end.economics.referred, events.filter((e) => e.position.wallet.target).length);
  assert.equal(end.economics.submissions, events.length + 1);
  assert.equal(
    end.summary.totalBid,
    350 + [...final.values()].reduce((sum, n) => sum + n, 0) + end.economics.referred / 4,
  );
  assert.ok(wallets.every((w) => w.player.free === 0));
  for (const [i, result] of end.results.entries()) {
    const seats = [...final.keys()].filter((p) => p.id === i);
    assert.equal(result.bidders, seats.length + Number(i === 0));
    assert.ok(result.awarded);
    if (i !== 0) {
      const rank = seats
        .map((p) => ({
          p,
          score: final.get(p) * 4 + events.filter((e) => e.position.wallet.target === p).length,
        }))
        .sort((a, b) => b.score - a.score);
      const winner = rank.find(({ p }) => p.wallet.player.publicKey.toString() === result.winner);
      assert.equal(winner.score, rank[0].score);
      assert.equal(
        result.trading,
        (rank[0].score - Math.min(rank[1].score + 4, Math.max(0, rank[0].score - 40))) / 4,
      );
    }
  }
  const spectator = room.handle('spectator', 'join');
  assert.deepEqual(spectator.rivalStats, end.rivalStats);
  assert.deepEqual(spectator.results, end.results);
  assert.deepEqual(spectator.mine, []);
  assert.deepEqual(room.handle('tester', 'state').economics, end.economics);
});

test('players-only and shared rooms cannot skip a day or acquire simulated rivals', () => {
  const room = new Room({ bots: false, clock: () => 0 });
  room.handle('a', 'join');
  assert.throws(() => room.handle('a', 'day'));
  const r = new Room({ clock: () => 0, draw: seeded(18) });
  r.handle('a', 'join');
  r.handle('b', 'join');
  assert.throws(() => r.handle('a', 'day'));
  assert.throws(() => r.handle('a', 'advance'));
  assert.equal(room.handle('a', 'advance').economics.submissions, 0);
});
