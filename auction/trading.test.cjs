const test = require('node:test');
const assert = require('node:assert/strict');
const { Room } = require('./server.cjs');
const { mark } = require('./prices.cjs');
const { sealVote } = require('./public/ballot.mjs');
const enabled = { skip: !require('./market.cjs').defaultDirectory() };
async function demo(shared = false, cap = 10) {
  let now = 1800000000;
  const room = new Room({ clock: () => now, bots: false });
  const handle = (action, body) => room.handle('a', action, body);
  handle('join');
  if (shared) room.handle('b', 'join');
  const p = room.players.get('a');
  p.latest = 'test';
  for (const id of [0, 1]) room.orders.set('a:' + id, room.pool.bid(p, id, 30));
  now = room.close;
  const view = handle('practice');
  handle('vote', await sealVote(room.id, view.league.vote.key, 0, 0, cap));
  now = room.tradingStart;
  const trade = (body) => handle('trade', { id: 0, revision: 0, ...body });
  return {
    room,
    handle,
    trade,
    advance: (seconds) => {
      now += seconds;
      return handle('state');
    },
  };
}
const long = { command: 'open', side: 'long', collateral: '10000000', leverage: 5, stop: 0, take: 0 };
const rule = {
  command: 'add',
  side: 'USDC',
  to: 'SOL',
  percent: 10,
  interval: 2,
  runs: 3,
  trigger: 'schedule',
  lookback: 1,
  threshold: 0,
};
test(
  'isolated SOL position reserves margin, respects ballots and affects only its own seat',
  enabled,
  async () => {
    const { room, handle, trade } = await demo(false, 5);
    const start = handle('state');
    assert.throws(() => trade({ ...long, leverage: 6 }), /season cap/);
    assert.throws(() => trade({ ...long, collateral: '9999999999' }), /free margin/);
    const opened = trade(long);
    assert.equal(opened.mine[0].desk.spot, String(BigInt(start.mine[0].holdings.USDC) - 10000000n));
    assert.equal(opened.mine[1].desk.position, null);
    assert.equal(opened.mine[0].desk.position.net, '-60000');
    assert.throws(
      () => handle('quote', { id: 0, side: 'USDC', amount: start.mine[0].holdings.USDC }),
      /reserved/,
    );
    assert.throws(() => trade(long), /changed/);
    assert.throws(() => room.handle('visitor', 'trade', { ...long, id: 0, revision: 1 }), /Connect/);
    assert.throws(() => room.handle('visitor', 'forward', { hours: 24 }), /Connect/);
    const next = handle('forward', { hours: 24 });
    const net = (50000000n * (mark(24) - mark(0))) / mark(0) - 180000n;
    assert.equal(next.mine[0].desk.position.net, String(net));
    assert.equal(next.league.board[0].id, 0);
    const closed = trade({ command: 'close', revision: 1 });
    assert.equal(closed.mine[0].desk.realized, String(net));
    assert.deepEqual(closed.league.board, next.league.board);
    assert.equal(handle('disconnect').mine[0].desk, undefined);
  },
);
test(
  'fast forward replays each hour like polling, including conditional swaps and exits',
  enabled,
  async () => {
    const a = await demo(),
      b = await demo();
    for (const { trade, handle } of [a, b]) {
      assert.throws(() => trade({ ...rule, to: 'FAKE' }), /screened/);
      assert.throws(() => trade({ ...rule, interval: 0 }), /interval/);
      trade({ ...long, take: 3 });
      trade({ ...rule, revision: 1, trigger: 'rise', threshold: 1 });
      trade({ ...rule, revision: 2, trigger: 'above', threshold: 1, lookback: 3 });
      assert.throws(() => handle('forward', { hours: -2 }));
    }
    const fast = a.handle('forward', { hours: 24 });
    let slow;
    for (let i = 0; i < 24; i++) slow = b.advance(2.5);
    assert.deepEqual(fast.mine[0].desk, slow.mine[0].desk);
    assert.deepEqual(fast.mine[0].holdings, slow.mine[0].holdings);
    assert.deepEqual(a.room.observations, b.room.observations);
    assert.equal(fast.mine[0].desk.position, null);
    assert.equal(fast.mine[0].desk.rules.length, 0);
    assert.ok(fast.mine[0].desk.history.some((h) => h.text.startsWith('Take profit')));
    assert.ok(BigInt(fast.mine[0].holdings.SOL) > BigInt(fast.mine[1].holdings.SOL));
    const end = a.handle('forward', { hours: 720 });
    assert.equal(end.league.hour, 720);
    assert.equal(a.room.observations.get(0).length, 721);
    assert.throws(() => a.handle('forward', { hours: 24 }));
    assert.throws(() => a.trade(long));
  },
);
test('liquidation bounds losses, rules cancel and shared clocks cannot skip', enabled, async () => {
  const { trade, handle, advance } = await demo(true, 50);
  assert.throws(() => handle('forward', { hours: 24 }), /solo/);
  trade(rule);
  trade({ command: 'remove', rule: 1, revision: 1 });
  trade({ ...long, revision: 2, side: 'short', leverage: 50 });
  const after = advance(60).mine[0];
  assert.equal(after.desk.position, null);
  assert.match(after.desk.history[0].text, /Liquidated/);
  assert.ok(BigInt(after.desk.realized) >= -10000000n);
  assert.equal(after.desk.rules.length, 0);
  assert.equal(after.desk.spot, String(BigInt(after.holdings.USDC) + BigInt(after.desk.realized)));
});
test(
  'saved rules and isolated collateral resume privately and settle at the last hour',
  enabled,
  async (t) => {
    const { mkdtempSync, rmSync } = require('node:fs');
    const { join } = require('node:path');
    const dir = mkdtempSync(join(require('node:os').tmpdir(), 'komodo-trade-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const { rehearsalStore } = require('./rehearsal-store.cjs');
    const { room, trade, handle } = await demo();
    trade({ ...long, leverage: 2 });
    const opened = trade({ ...rule, revision: 1 });
    rehearsalStore(dir, Room, room.clock).save(room);
    const loaded = rehearsalStore(dir, Room, room.clock).rooms.get(room.id);
    assert.equal(loaded.handle('a', 'state').mine[0].desk, undefined);
    assert.deepEqual(loaded.handle('visitor', 'join').mine, []);
    assert.deepEqual(loaded.handle('a', 'practice').mine[0].desk, opened.mine[0].desk);
    const end = loaded.handle('a', 'forward', { hours: 720 });
    assert.deepEqual(end.mine[0].desk, handle('forward', { hours: 720 }).mine[0].desk);
    assert.equal(end.mine[0].desk.position, null);
    assert.match(end.mine[0].desk.history[0].text, /Season close/);
    assert.equal(end.mine[0].desk.history[0].hour, 720);
  },
);

test('spectators see five recent fills, never the active rules or pending instructions', enabled, async () => {
  const {room, handle, trade} = await demo();
  const inspect = () => room.handle('visitor','state').league.vaults[0];
  const before = inspect();
  trade({...rule, runs: 10});
  assert.deepEqual(inspect(), before);
  trade({...long, revision: 1});
  assert.deepEqual(inspect().trades[0], {hour:0, action:'Opened', market:'SOL', side:'long', leverage:5});
  trade({command:'close', revision:2});
  assert.equal(inspect().trades[0].action, 'Closed');
  const state = handle('forward', {hours: 24});
  const view = inspect();
  assert.deepEqual(view.trades.map(t=>t.hour), [20,18,16,14,12]);
  assert.ok(view.trades.every(t=>t.from==='USDC' && t.to==='SOL' && BigInt(t.amount)>0n));
  assert.doesNotMatch(JSON.stringify(view), /threshold|interval|trigger|rules|stop|instruction|revision|history|quoteKey/);
  assert.deepEqual(view, state.league.vaults[0]);
  assert.equal(view.perpAdjustment, state.mine[0].desk.realized);
});

test('spot-only seasons reject quotes and positions but allow spot strategies', enabled, async () => {
  const { trade, handle } = await demo(false, 0);
  assert.throws(() => trade(long), /Spot only/);
  await assert.rejects(handle('perp-quote', { ...long, id: 0, revision: 0 }), /Spot only/);
  assert.equal(trade(rule).mine[0].desk.rules.length, 1);
});

test('the voted cap permits 1×, intermediate values and 100× exactly', enabled, async () => {
  for (const leverage of [1, 37, 100]) {
    const { trade } = await demo(false, leverage);
    assert.throws(() => trade({ ...long, leverage: leverage + 1 }), /season cap/);
    assert.throws(() => trade({ ...long, leverage: 0 }), /season cap/);
    assert.equal(trade({ ...long, leverage }).mine[0].desk.position.leverage, leverage);
  }
});
