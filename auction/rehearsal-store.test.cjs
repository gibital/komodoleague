const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, statSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Room } = require('./server.cjs');
const { rehearsalStore } = require('./rehearsal-store.cjs');

test('a restart preserves escrow, rivals, referrals and trading balances but drops login and quote', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'komodo-room-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let time = 1000;
  const clock = () => time;
  const store = () => rehearsalStore(dir, Room, clock);
  let room = new Room({ clock });
  const id = room.id;
  function restart() {
    store().save(room);
    assert.equal(statSync(join(dir, id + '.room')).mode & 0o777, 0o600);
    room = store().rooms.get(id);
  }
  room.handle('a', 'join');
  const player = room.players.get('a');
  const bid = room.pool.bid(player, 0, 400);
  player.latest = 'practice';
  room.orders.set('a:0', bid);
  room.invites.set('example', bid);
  time += 60;
  const before = room.handle('a', 'state');
  const cursor = room.rivals.cursor;
  restart();
  assert.equal(room.rivals.cursor, cursor);
  assert.equal(room.invites.get('example'), room.orders.get('a:0'));
  assert.equal(room.orders.get('a:0').player, room.players.get('a'));
  assert.deepEqual(room.handle('a', 'state'), before);
  const closed = room.handle('a', 'advance');
  assert.equal(closed.league.board.length, 30);
  const seat = room.handle('a', 'practice').mine[0];
  const { sealVote } = require('./public/ballot.mjs');
  room.handle('a', 'vote', await sealVote(room.id, closed.league.vote.key, 0, 0, 25));
  assert.ok(seat.holdings);
  const allocations = [['SOL', 4500], ['USDC', 500], ['SKR', 5000]];
  if (room.market) room.handle('a', 'portfolio', { id: 0, revision: 0, allocations });
  restart();
  const restored = room.handle('a', 'practice');
  assert.deepEqual(restored.mine[0].vote, { choice: 25, revision: 1 });
  assert.equal(restored.league.vote.cap, undefined);
  time += 120;
  const finalVote = room.handle('a', 'state').league.vote;
  assert.ok(finalVote.turnout >= 1 && finalVote.turnout <= 30);
  restart();
  assert.deepEqual(room.handle('viewer', 'state').league.vote, finalVote);
  assert.equal(room.poll.privateKey, undefined);
  time += 60;
  const opening = room.handle('a', 'practice').mine[0];
  if (room.market) {
    assert.deepEqual(opening.allocations, allocations);
    assert.equal(opening.revision, 1);
    // Each of the two Jupiter fills can leave up to ten input units behind.
    const remainder = BigInt(opening.holdings.SOL) - BigInt(opening.initial) * 45n / 100n;
    assert.ok(remainder >= 0n && remainder <= 20n);
  }
  time += 200;
  const current = room.handle('a', 'state').league;
  assert.equal(current.hour, 80);
  if (room.market) room.handle('a', 'quote', { id: 0, side: 'SOL', amount: '10000000' });
  restart();
  assert.equal(room.players.get('a').order, undefined);
  assert.equal(room.handle('a', 'state').identity, null);
  const resumed = room.handle('a', 'practice');
  assert.deepEqual(resumed.league, current);
  assert.deepEqual(resumed.mine[0].holdings, opening.holdings);
  if (room.market) {
    const { preview } = room.handle('a', 'quote', { id: 0, side: 'SOL', amount: '10000000' });
    const trade = room.handle('a', 'swap', preview);
    assert.notDeepEqual(trade.mine[0].holdings, opening.holdings);
    restart();
    assert.deepEqual(room.handle('a', 'practice').mine[0].holdings, trade.mine[0].holdings);
  }
  store().remove(id);
  assert.equal(store().rooms.size, 0);
});
