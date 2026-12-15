const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, sign } = require('node:crypto');
const { getAddressDecoder } = require('@solana/kit');
const { Room } = require('./server.cjs');
const { mark } = require('./standings.cjs');

function signer() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const address = getAddressDecoder().decode(
    publicKey.export({ format: 'der', type: 'spki' }).subarray(-32),
  );
  return {
    address,
    sign: (message) => ({ signature: sign(null, Buffer.from(message), privateKey).toString('hex') }),
  };
}

function login(room, user, wallet) {
  const { message } = room.handle(user, 'challenge', { address: wallet.address });
  return room.handle(user, 'verify', wallet.sign(message));
}

test('login challenges expire and bind the exact key, browser, room and origin', () => {
  let now = 100;
  const r = new Room({ bots: false, clock: () => now });
  const alice = signer(),
    bob = signer();
  r.handle('a', 'join');
  const challenge = () => r.handle('a', 'challenge', { address: alice.address }).message;
  assert.throws(() => r.handle('a', 'challenge', { address: '11111111111111111111111111111111' }));
  assert.throws(() => r.handle('a', 'verify', bob.sign(challenge())));
  const proof = alice.sign(challenge());
  assert.throws(() => r.handle('b', 'verify', proof));
  assert.throws(() => r.handle('a', 'verify', proof, 'http://other'));
  const expired = alice.sign(challenge());
  now += 120;
  assert.throws(() => r.handle('a', 'verify', expired));
  const text = challenge();
  assert.ok(text.includes(r.id));
  const fresh = alice.sign(text);
  assert.equal(r.handle('a', 'verify', fresh).identity.address, alice.address);
  assert.throws(() => r.handle('a', 'verify', fresh));
  assert.throws(() => login(r, 'b', alice));
});

function bid(r, user, id, ticks) {
  const p = r.players.get(user);
  const position = r.pool.bid(p, id, ticks);
  r.orders.set(user + ':' + id, position);
  p.latest = 'submitted';
}
test('hourly growth catches up without polling and a swap cannot rewrite earlier hours', () => {
  let now = 1800000000;
  const room = new Room({ bots: false, clock: () => now });
  room.handle('a', 'join');
  bid(room, 'a', 0, 40);
  now = room.close;
  const growth = () => room.handle('a', 'state').league.board[0].growth;
  assert.equal(growth(), 0);
  now += 120;
  const partial = growth();
  assert.ok(partial > 0 && partial < 10);
  const past = room.observations.get(0).slice();
  assert.equal(past.length, 49);
  if (room.market) {
    room.handle('a', 'practice');
    const { preview } = room.handle('a', 'quote', { id: 0, side: 'SOL', amount: '1000000000' });
    now += 10;
    room.handle('a', 'swap', preview);
  }
  now = room.close + 1800;
  const end = growth();
  assert.ok(end > 95 && end < 110);
  assert.equal(growth(), end);
  const path = room.observations.get(0);
  assert.equal(path.length, 721);
  assert.deepEqual(path.slice(0, past.length), past);
  for (let h = 1; h <= 52; h++)
    assert.equal(path[h], Number(((mark(h) - mark(0)) * 10000n) / mark(0)));
  if (room.market) assert.notEqual(path[53], Number(((mark(53) - mark(0)) * 10000n) / mark(0)));
});
test('only the linked winner can open their own seats across browsers after close', () => {
  let now = 1800000000;
  const room = new Room({ bots: false, clock: () => now });
  const alice = signer(),
    bob = signer();
  room.handle('a', 'join');
  room.handle('b', 'join');
  login(room, 'a', alice);
  login(room, 'b', bob);
  bid(room, 'a', 0, 40);
  bid(room, 'a', 1, 80);
  bid(room, 'b', 0, 15);
  assert.throws(() => login(room, 'a', bob));
  assert.equal(room.handle('a', 'state').league, undefined);
  now = room.close;
  const initial = room.handle('a', 'state');
  assert.equal(initial.results[0].winner, alice.address);
  assert.equal(initial.mine.length, 2);
  assert.ok(initial.mine.every((b) => b.holdings && b.vault));
  assert.deepEqual(
    initial.league.board.map((row) => row.rank),
    [1, 1],
  );
  assert.deepEqual(
    initial.league.board.map((row) => row.value),
    ['360000000', '1185000000'],
  );
  assert.equal(room.handle('b', 'state').mine[0].vault, undefined);
  assert.deepEqual(room.handle('a', 'disconnect').mine, []);
  assert.throws(() => room.handle('a', 'practice'));
  const guest = room.handle('fresh', 'join');
  assert.deepEqual(guest.mine, []);
  assert.deepEqual(guest.league, initial.league);
  assert.deepEqual(login(room, 'fresh', signer()).mine, []);
  assert.throws(() => room.handle('fresh', 'quote', { id: 0, side: 'SOL', amount: '1000000' }));
  const winner = login(room, 'fresh', alice);
  assert.deepEqual(winner.mine, initial.mine);
  if (room.market) {
    const quote = room.handle('fresh', 'quote', { id: 0, side: 'SOL', amount: '1000000000' }).preview;
    room.handle('fresh', 'disconnect');
    assert.throws(() => room.handle('fresh', 'swap', quote));
    login(room, 'fresh', alice);
    assert.throws(() => room.handle('fresh', 'swap', quote));
    const preview = room.handle('fresh', 'quote', { id: 0, side: 'SOL', amount: '1000000000' }).preview;
    const traded = room.handle('fresh', 'swap', preview);
    assert.equal(traded.league.board[0].id, 1);
    assert.equal(traded.league.board[1].value, String(210000000n + BigInt(preview.received)));
    assert.deepEqual(traded.league, room.handle('viewer', 'state').league);
  }
  now += 60;
  const after = room.handle('fresh', 'state').league;
  assert.equal(after.hour, 24);
  assert.equal(after.rate, String(mark(24)));
  now += 1800;
  const end = room.handle('fresh', 'state');
  assert.equal(end.league.hour, 720);
  assert.ok(end.mine.every((b) => !b.canTrade));
  now += 3600;
  assert.deepEqual(room.handle('fresh', 'state').mine, []);
});

test('practice seats stay with the original browser and require explicit entry', () => {
  const r = new Room({ bots: false });
  r.handle('a', 'join');
  bid(r, 'a', 0, 50);
  assert.throws(() => login(r, 'a', signer()));
  const settled = r.handle('a', 'advance');
  assert.equal(settled.canPractice, true);
  assert.equal(settled.mine[0].vault, undefined);
  assert.throws(() => r.handle('b', 'practice'));
  assert.ok(r.handle('a', 'practice').mine[0].vault);
  assert.equal(r.handle('a', 'disconnect').mine[0].holdings, undefined);
});
