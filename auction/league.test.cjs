const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, sign } = require('node:crypto');
const { getAddressDecoder } = require('@solana/kit');
const { Room, createServer } = require('./server.cjs');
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

test('hosted demo allows optional owner login but rejects transaction signing', async t => {
  const domain = 'komodoleague.com';
  const server = createServer({domain,x:{}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  let cookie = '';
  const post = (action,body,status=200) => new Promise((resolve,reject)=>{
    const req = require('node:http').request({
      hostname:'127.0.0.1',port:server.address().port,path:'/'+action,method:'POST',
      headers:{host:domain,origin:'https://'+domain,cookie,'content-type':'application/json'},
    }, res=>{
      let raw = '';
      res.on('data',chunk=>{raw+=chunk;});
      res.on('end',()=>{
        try {
          assert.equal(res.statusCode,status,action);
          cookie = res.headers['set-cookie'][0].split(';')[0];
          resolve(JSON.parse(raw));
        } catch (e) { reject(e); }
      });
    });
    req.on('error',reject);
    req.end(JSON.stringify(body));
  });
  const {room,guided,signed,identity} = await post('create',{});
  assert.deepEqual([guided,signed,identity],[true,false,null]);
  const wallet = signer();
  const {message} = await post('challenge',{room,address:wallet.address});
  assert.ok(message.startsWith(domain+' wants you to sign in'));
  const verified = await post('verify',{room,...wallet.sign(message)});
  assert.equal(verified.identity.address,wallet.address);
  await post('verify',{room,...wallet.sign(message)},400);
  for (const action of ['prepare-wallet','submit-wallet']) await post(action,{room},400);
  assert.equal((await post('disconnect',{room})).identity,null);
  await post('create',{format:'sprint',signed:true},400);
  cookie = '';
  await post('challenge',{room,address:wallet.address},400);
});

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
test('a linked bidder must reconnect to read live referral credits', () => {
  const room = new Room({ bots: false, clock: () => 1800000000 });
  const alice = signer();
  room.handle('a', 'join');
  login(room, 'a', alice);
  bid(room, 'a', 0, 35);
  room.invites.set('invitation', room.orders.get('a:0'));
  room.handle('b', 'join', { ref: 'invitation' });
  bid(room, 'b', 1, 5);
  assert.equal(room.handle('a', 'state').mine[0].credits, 1);
  assert.equal(room.handle('a', 'disconnect').mine[0].credits, undefined);
  assert.equal(room.handle('b', 'state').mine[0].credits, 0);
  assert.equal(login(room, 'a', alice).mine[0].credits, 1);
});

test('hourly growth catches up without polling and a swap cannot rewrite earlier hours', () => {
  let now = 1800000000;
  const room = new Room({ bots: false, clock: () => now });
  room.handle('a', 'join');
  bid(room, 'a', 0, 40);
  now = room.close;
  const growth = () => room.handle('a', 'state').league.board[0].growth;
  assert.equal(growth(), 0);
  now = room.tradingStart;
  const holdings = room.handle('a', 'practice').mine[0].holdings;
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
  now = room.tradingStart + 1800;
  const end = growth();
  assert.ok(end > 95 && end < 110);
  assert.equal(growth(), end);
  const path = room.observations.get(0);
  assert.equal(path.length, 721);
  assert.deepEqual(path.slice(0, past.length), past);
  const start = 3900000000n * mark(0);
  const withoutSwap = h => {
    const current = BigInt(holdings.SOL) * mark(h) + BigInt(holdings.USDC) * 1000000000n +
      BigInt(holdings.SKR ?? 0) * mark(h, 'SKR') * 100n;
    return Number(((current - start) * 10000n) / start);
  };
  for (let h = 1; h <= 52; h++) assert.equal(path[h], withoutSwap(h));
  if (room.market) assert.notEqual(path[53], withoutSwap(53));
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
  assert.ok(winner.league.preparing);
  now = room.tradingStart;
  if (room.market) {
    const quote = room.handle('fresh', 'quote', { id: 0, side: 'SOL', amount: '100000000' }).preview;
    room.handle('fresh', 'disconnect');
    assert.throws(() => room.handle('fresh', 'swap', quote));
    login(room, 'fresh', alice);
    assert.throws(() => room.handle('fresh', 'swap', quote));
    const preview = room.handle('fresh', 'quote', { id: 0, side: 'SOL', amount: '100000000' }).preview;
    const traded = room.handle('fresh', 'swap', preview);
    assert.equal(traded.league.board[0].id, 1);
    const position = traded.mine[0].holdings;
    const value = BigInt(position.SOL) * mark(0) + BigInt(position.USDC) * 1000000000n +
      BigInt(position.SKR) * mark(0, 'SKR') * 100n;
    assert.equal(traded.league.board[1].value, String(value / 1000000000n));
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

test('shared selection deadline opens independent portfolios together and locks trading pairs', {
  skip: !require('./market.cjs').defaultDirectory(),
}, () => {
  let now = 1800000000;
  const r = new Room({ bots: false, clock: () => now });
  for (const user of ['a','b']) r.handle(user, 'join');
  bid(r, 'a', 0, 40);
  bid(r, 'a', 1, 20);
  bid(r, 'b', 2, 1);
  now = r.close;
  const a = r.handle('a', 'practice');
  const b = r.handle('b', 'practice');
  const extra = a.catalog.coins.slice(3).find(c => c.route.base === 'USDC')?.symbol ?? 'SKR';
  assert.equal(a.league.tradingStart, now + 180);
  assert.equal(b.league.tradingStart, a.league.tradingStart);
  assert.equal(r.end, now + 180 + 1800);
  assert.ok(a.league.preparing);
  assert.throws(() => r.handle('a', 'hatch'), /solo/);
  const plan = { id: 0, revision: 0, allocations: [['SOL',3000],['USDC',2000],[extra,5000]] };
  const quote = { id: 0, side: extra, to: 'USDC', amount: '10000000' };
  assert.throws(() => r.handle('b', 'portfolio', plan));
  assert.throws(() => r.handle('a', 'quote', quote), /after coin selection/);
  assert.throws(() => r.handle('b', 'portfolio', { ...plan, id: 2, allocations: [['SOL',9900],['USDC',100]] }), /6.67/);
  assert.equal(r.handle('visitor', 'state').catalog, undefined);
  now = r.tradingStart - 1;
  const market = require('./market.cjs');
  const originalQuote = market.quote;
  try {
    market.quote = (pool,bid,side,...rest) => {
      if (side === extra) throw Error('No executable exit');
      return originalQuote(pool,bid,side,...rest);
    };
    assert.throws(() => r.handle('a', 'portfolio', plan), /previous plan/);
    const unchanged = r.handle('a', 'state').mine[0];
    assert.deepEqual(unchanged.allocations, a.mine[0].allocations);
    assert.deepEqual(unchanged.holdings, a.mine[0].holdings);
  } finally { market.quote = originalQuote; }
  const saved = r.handle('a', 'portfolio', plan);
  assert.deepEqual(r.handle('visitor', 'state').league.vaults, {});
  assert.equal(r.winners.get(0).fills, undefined);
  assert.equal(saved.mine[0].holdings.SOL,a.mine[0].holdings.SOL);
  assert.equal(saved.mine[0].holdings[extra],'0');
  assert.deepEqual(saved.mine[0].allocations, plan.allocations);
  assert.deepEqual(saved.mine[1].allocations, a.mine[1].allocations);
  assert.throws(() => r.handle('a', 'portfolio', plan), /changed/);
  now++;
  assert.throws(() => r.handle('a', 'portfolio', { ...plan, revision: 1 }), /closed/);
  const started = r.handle('a', 'state');
  assert.equal(started.league.preparing, false);
  assert.equal(started.league.hour, 0);
  assert.equal(started.catalog, undefined);
  const remainder = BigInt(started.mine[0].holdings.SOL) - 1170000000n;
  assert.ok(remainder >= 0n && remainder <= 20n);
  assert.ok(BigInt(started.mine[0].holdings[extra]) > 0n);
  assert.ok(BigInt(r.handle('b', 'state').mine[0].holdings.SKR) > 0n);
  assert.throws(() => r.handle('a', 'quote', { ...quote, id: 1 }), /different coins/);
  assert.deepEqual(started.mine[0].pairs[extra],['USDC']);
  assert.throws(() => r.handle('a','quote',{...quote,to:'SOL'}), /screened/);
  const inspect = () => r.handle('visitor', 'state').league.vaults[0];
  const opening = inspect();
  assert.ok(opening.trades.length && opening.trades.every(t => t.opening && t.hour === 0));
  const { preview } = r.handle('a', 'quote', quote);
  assert.deepEqual(inspect(), opening);
  const traded = r.handle('a', 'swap', preview);
  const visible = inspect();
  assert.deepEqual(Object.fromEntries(visible.coins.map(c => [c.symbol, c.units])), traded.mine[0].holdings);
  assert.deepEqual(traded.league.vaults[1], started.league.vaults[1]);
  const spent = BigInt(started.mine[0].holdings[extra]) - BigInt(traded.mine[0].holdings[extra]);
  const received = BigInt(traded.mine[0].holdings.USDC) - BigInt(started.mine[0].holdings.USDC);
  assert.deepEqual(visible.trades[0], { hour: 0, from: extra, to: 'USDC', amount: String(spent), received: String(received) });
  assert.ok(spent >= 9999990n && spent <= 10000000n);
  assert.ok(BigInt(traded.mine[0].holdings.USDC) >= BigInt(started.mine[0].holdings.USDC) + BigInt(preview.minimum));
  assert.deepEqual(traded.mine[1].holdings, started.mine[1].holdings);
  now = r.end;
  assert.equal(r.handle('a', 'state').league.hour, 720);
  assert.throws(() => r.handle('a', 'quote', quote));
});

test('full-size coin lists use exact basis points and only eligible, unique coins', () => {
  const { validate } = require('./portfolio.cjs');
  const { split } = require('./public/weights.mjs');
  const symbols = ['SOL','USDC', ...Array.from({length:29}, (_,i) => 'C' + i)];
  const check = entries => validate({coins:symbols.map(symbol=>({symbol}))}, 1000000000n, entries);
  assert.equal(check(split(symbols.slice(0,30))).size, 30);
  assert.throws(() => check(split(symbols)));
  for (const extra of ['SOL', 'FAKE']) assert.throws(() => check(split(['SOL','USDC',extra])));
  assert.throws(() => check([['SOL',5000],['USDC',4999]]));
  assert.throws(() => check(split(['SOL','C0'])));
});

test('rebalancing drafts keeps custom proportions and respects the floor without losing basis points', () => {
  const { rebalance } = require('./public/weights.mjs');
  const portfolio = [['SOL', 6600], ['USDC', 3300], ['SKR', 100]];
  assert.deepEqual(rebalance(portfolio, 100, 'JUP'),
    [['SOL', 4933], ['USDC', 2467], ['SKR', 100], ['JUP', 2500]]);
  assert.deepEqual(rebalance(portfolio.slice(0,2), 100), [['SOL', 6667], ['USDC', 3333]]);
});

test('save rehearses Token-2022 withdrawal before committing a portfolio', {
  skip: !require('node:fs').existsSync(require('node:path').join(__dirname,'../artifacts/jupiter/whirlpool.so'))
}, () => {
  let now = 1800000000;
  const room = new Room({clock:()=>now, bots:false});
  const handle = (action,body) => room.handle('a', action, body);
  const coin = {symbol:'TEST22', token2022:true, extensions:[], route:{base:'USDC'}};
  room.catalog.coins = [...room.catalog.coins, coin];
  handle('join');
  bid(room,'a',0,35);
  now = room.close;
  const before = handle('practice').mine[0];
  const plan = {id:0,revision:0,allocations:[['SOL',4000],['USDC',3000],['TEST22',3000]]};
  const market = require('./market.cjs');
  const release = market.verifyRelease;
  try {
    market.verifyRelease = () => {throw Error('blocked withdrawal')};
    assert.throws(() => handle('portfolio',plan), /withdrawal/);
    assert.deepEqual(handle('state').mine[0].allocations,before.allocations);
  } finally {
    market.verifyRelease = release;
  }
  assert.deepEqual(handle('portfolio',plan).mine[0].allocations,plan.allocations);
  now=room.tradingStart;
  assert.equal(handle('state').mine[0].canTrade,true);
});
