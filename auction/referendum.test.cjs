const test = require('node:test');
const assert = require('node:assert/strict');
const { Room } = require('./server.cjs');
const { publicEncrypt } = require('node:crypto');
const { sealVote, label } = require('./public/ballot.mjs');
const { tally } = require('./referendum.cjs');

function fixture(users = ['a', 'a', 'b']) {
  let now = 1800000000;
  const room = new Room({ bots: false, clock: () => now });
  for (const name of new Set(users)) room.handle(name, 'join');
  const bid = (name, id, ticks) => {
    const p = room.players.get(name);
    room.orders.set(name + ':' + id, room.pool.bid(p, id, ticks));
    p.latest = 'practice';
  };
  users.forEach((name, id) => bid(name, id, 30));
  if (users.includes('b')) bid('b', 0, 10);
  const state = name => room.handle(name, 'state');
  assert.equal(state('a').league, undefined);
  now = room.close;
  const poll = state('a').league.vote;
  const seal = (id, choice, revision = 0) => sealVote(room.id, poll.key, id, revision, choice);
  return { room, poll, seal, state, at: time => { now = time; } };
}

test('lower median excludes abstentions, defaults only without ballots and respects the ceiling', () => {
  assert.deepEqual(tally([]), { cap: 10, turnout: 0 });
  assert.deepEqual(tally([null, null]), { cap: 10, turnout: 0 });
  assert.deepEqual(tally([50, null, 2]), { cap: 2, turnout: 2 });
  assert.deepEqual(tally([50, 50, 25, null]), { cap: 50, turnout: 3 });
  assert.deepEqual(tally([3, 5, 6, 9, 7].flatMap((n, i) => Array(n).fill([2, 5, 10, 25, 50][i]))),
    { cap: 25, turnout: 30 });
  assert.deepEqual(tally([0, null, 100]), { cap: 0, turnout: 2 });
  assert.deepEqual(tally([0, 37, 100]), { cap: 37, turnout: 3 });
  for (const invalid of [-1, 1.5, 101, 255, 256, '1', NaN]) assert.throws(() => tally([invalid]));
});

test('spot only is a vote, withdrawal is not, and every integer through 100 is selectable', async () => {
  const { room, poll, seal } = fixture(['a']);
  room.handle('a', 'practice');
  assert.deepEqual(poll.options, Array.from({length: 101}, (_, i) => i));
  for (const invalid of [-1, 0.5, 101, 255, 256]) await assert.rejects(seal(0, invalid));
  for (const [revision, choice] of [100, 0, null, 1, 0].entries()) {
    const result = room.handle('a', 'vote', await seal(0, choice, revision));
    assert.equal(result.mine[0].vote.choice, choice);
  }
  assert.deepEqual(room.handle('a', 'reveal').league.vote, { deadline: poll.deadline, cap: 0, turnout: 1 });
  assert.equal(room.handle('a', 'hatch').league.vote.cap, 0);
});

test('only winners can vote, only the owner sees their receipt, and a ballot cannot move between seats', async () => {
  const { room, poll, state, seal, at } = fixture();
  const first = await seal(0, 50);
  const cast = (user, ballot) => room.handle(user, 'vote', ballot);
  const unchanged = state('spectator');
  assert.throws(() => cast('a', first));
  room.handle('b', 'practice');
  assert.throws(() => cast('b', first));
  assert.throws(() => room.handle('b', 'reveal'), /solo/);
  const before = room.handle('a', 'practice');
  assert.deepEqual(Object.keys(poll).sort(), ['deadline', 'key', 'options']);
  assert.equal(poll.deadline, room.close + 2 * room.daySeconds);
  assert.equal(room.tradingStart - poll.deadline, room.daySeconds);
  assert.throws(() => cast('a', { ...first, id: 1 }), /Invalid sealed/);
  const bad = { ...first, ballot: publicEncrypt({
    key: Buffer.from(poll.key, 'base64'), type: 'spki', format: 'der',
    oaepHash: 'sha256', oaepLabel: label(room.id, 0, 0),
  }, Buffer.of(101)).toString('base64') };
  assert.throws(() => cast('a', bad), /Invalid sealed/);
  assert.throws(() => cast('a', { ...first, ballot: 5 }), /Invalid sealed/);
  const foreign = await sealVote('other-room', poll.key, 0, 0, 50);
  assert.throws(() => cast('a', foreign), /Invalid sealed/);
  const own = cast('a', first);
  assert.deepEqual(own.mine[0].vote, { choice: 50, revision: 1 });
  assert.deepEqual(own.mine[0].allocations, before.mine[0].allocations);
  assert.equal(own.mine[0].revision, before.mine[0].revision);
  assert.deepEqual(state('spectator'), unchanged);
  assert.equal(state('b').mine[0].vote, undefined);
  assert.throws(() => cast('a', first), /changed/);
  assert.throws(() => cast('a', { ...first, revision: 1 }), /Invalid sealed/);
  cast('a', await seal(1, 2));
  cast('b', await seal(2, 5));
  const withdrawn = cast('b', await seal(2, null, 1));
  assert.deepEqual(withdrawn.mine[1].vote, { choice: null, revision: 2 });
  at(poll.deadline - 1);
  cast('a', await seal(1, 25, 1));
  assert.equal(room.handle('a', 'disconnect').mine[0].vote, undefined);
  assert.deepEqual(state('spectator').league.vote, poll);
  room.handle('a', 'practice');
  at(poll.deadline);
  const late = await seal(0, 2, 1);
  assert.throws(() => cast('a', late), /closed/);
  const result = { deadline: poll.deadline, cap: 25, turnout: 2 };
  assert.deepEqual(state('spectator').league.vote, result);
  assert.equal(room.poll.privateKey, undefined);
  assert.equal(room.poll.ballots, undefined);
  assert.equal(state('a').mine[0].vote, undefined);
  assert.equal(state('a').league.preparing, true);
  if (room.market) room.handle('a', 'portfolio', {
    id: 1, revision: 0, allocations: [['SOL', 6000], ['USDC', 4000]],
  });
  at(room.end);
  assert.deepEqual(state('a').league.vote, result);
  assert.equal(state('a').league.hour, 720);
});

test('solo reveal reserves the last day for portfolio edits and a skipped vote uses 10×', () => {
  const { room } = fixture(['a']);
  assert.throws(() => room.handle('a', 'hatch'), /vote/);
  const reveal = room.handle('a', 'reveal');
  assert.equal(reveal.league.vote.cap, 10);
  assert.equal(reveal.league.vote.turnout, 0);
  assert.equal(reveal.league.tradingStart - reveal.time, 60);
  assert.throws(() => room.handle('a', 'reveal'));
  const start = room.handle('a', 'hatch');
  assert.equal(start.league.preparing, false);
  assert.deepEqual(start.league.vote, reveal.league.vote);
});

test('a late first visit finalizes at the original cutoff with no extra time', async () => {
  const { room, at, state, seal } = fixture(['a']);
  room.handle('a', 'practice');
  room.handle('a', 'vote', await seal(0, 50));
  at(room.tradingStart + 90);
  const { league } = state('spectator');
  assert.equal(league.vote.cap, 50);
  assert.equal(league.hour, 36);
  assert.equal(league.preparing, false);
});
