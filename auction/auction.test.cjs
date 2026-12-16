const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const catalog = require('./review/catalog.js');
const { Pool, TICK } = require('./chain.cjs');
const { createServer, Room } = require('./server.cjs');
const { bidPresets, parseTicks, seal } = require('./public/seal.mjs');
const { drawEgg } = require('./public/guide.mjs');

test('guided surprises cycle through the whole clutch across replays without repeating at the boundary', () => {
  const eggs = Array.from({length:30}, (_, id) => ({id}));
  let draw;
  for (let round = 0; round < 3; round++) {
    const seen = new Set();
    for (let i = 0; i < eggs.length; i++) {
      const previous = draw?.last;
      // A replay starts with no open egg, but still remembers earlier previews.
      draw = drawEgg(eggs, i ? previous : undefined, draw, () => round % 2 ? .999 : 0);
      assert.notEqual(draw.last, previous);
      seen.add(draw.last);
    }
    assert.deepEqual(seen, new Set(eggs.map(egg => egg.id)));
  }
});

test('guided surprises exclude the open egg and ignore stale choices', () => {
  const eggs = [{id:5}, {id:9}, {id:12}];
  assert.equal(drawEgg(eggs, 5, {remaining:[5, 92]}, () => 0).last, 9);
  assert.equal(drawEgg(eggs, 9, null, () => .999).last, 12);
  assert.equal(drawEgg([{id:5}], 5), null);
  assert.equal(drawEgg([], undefined), null);
});

test('first bid shortcuts use format defaults until this bidder has a readable receipt', () => {
  for (const format of ['sprint','beta']) {
    assert.deepEqual(bidPresets({format,mine:[]},0,44),[10,20,30]);
  }
  assert.deepEqual(bidPresets({mine:[]},0,24999),[10,50,100]);
  assert.deepEqual(bidPresets({guided:true,mine:[]},0,24999),[10,100,500]);
  assert.deepEqual(bidPresets({guided:true,mine:[{}]},0,499,()=>null),[10,100]);
});

test('new eggs use the highest personal bid in the season, ignoring boosts and missing receipts', () => {
  const mine = [{digest:'a'}, {digest:'b',credits:200}, {digest:'missing'}];
  const read = ({digest}) => ({a:{ticks:20}, b:{ticks:10}})[digest];
  assert.deepEqual(bidPresets({mine},0,30,read),[5,10,20]);
  assert.deepEqual(bidPresets({mine},0,12,read),[3,6,12]);
  assert.deepEqual(bidPresets({mine},0,1,read),[1]);
  assert.deepEqual(bidPresets({mine:[]},0,30,read),[10]);
});

test('raises add 25%, 50% or 100%, rounding up and omitting duplicates and unaffordable bids', () => {
  assert.deepEqual(bidPresets({},20,40),[25,30,40]);
  assert.deepEqual(bidPresets({},30,43),[38]);
  assert.deepEqual(bidPresets({},30,32),[]);
  assert.deepEqual(bidPresets({},30,30),[]);
  assert.deepEqual(bidPresets({},1,40),[2]);
  assert.deepEqual(bidPresets({},7,40),[9,11,14]);
  assert.deepEqual(bidPresets({},500,24998),[625,750,1000]);
});

test('both production names serve the demo and enforce their own HTTPS origin', async (t) => {
  const railway = 'komodo-league-production.up.railway.app';
  const custom = 'komodoleague.com';
  const server = createServer({ domain: railway, x: {} });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  function visit(host, origin) {
    return new Promise((resolve, reject) => {
      const req = require('node:http').request({
        hostname: '127.0.0.1', port: server.address().port,
        path: origin ? '/create' : '/', method: origin ? 'POST' : 'GET',
        headers: { host, ...(origin && { origin, 'content-type': 'application/json' }) },
      }, res => {
        res.setEncoding('utf8');
        res.body = '';
        res.on('data', chunk => { res.body += chunk; });
        res.on('end', () => resolve(res));
      });
      req.on('error', reject);
      req.end(origin ? '{}' : undefined);
    });
  }
  for (const host of [custom, railway]) {
    const page = await visit(host);
    assert.equal(page.statusCode, 200);
    assert.equal(page.headers.location, undefined);
    assert.match(page.body, /id="launch"/);
    const session = await visit(host, 'https://' + host);
    assert.equal(session.statusCode, 200);
    assert.equal(JSON.parse(session.body).guided, true);
    assert.match(session.headers['set-cookie'][0], /; Secure/);
  }
  assert.equal((await visit(custom + '.example.org')).statusCode, 400);
  assert.equal((await visit(custom, 'https://' + railway)).statusCode, 400);
  assert.equal((await visit(custom, 'http://' + custom)).statusCode, 400);
});

test('link previews work without JavaScript, cookies or a season', async t => {
  const server = createServer({ x: {} });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const path of ['/', '/demo', '/clearing?season=private-season&ref=private-ref']) {
    const page = await fetch(base + path);
    assert.equal(page.status, 200);
    assert.equal(page.headers.has('set-cookie'), false);
    const head = (await page.text()).split('</head>')[0];
    const tags = Object.fromEntries([...head.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]+)"/g)]
      .map(([, key, value]) => [key, value]));
    assert.equal(tags['og:url'], 'https://komodoleague.com/');
    assert.doesNotMatch(head, /private-season|private-ref/);
    assert.equal(tags['twitter:card'], 'summary_large_image');
    for (const key of ['title', 'description', 'image', 'image:alt']) {
      assert.ok(tags['og:' + key]);
      assert.equal(tags['twitter:' + key], tags['og:' + key]);
    }
    const image = new URL(tags['og:image']);
    assert.equal(image.origin, 'https://komodoleague.com');
    const probe = await fetch(base + image.pathname, { method: 'HEAD' });
    assert.equal(probe.status, 200);
    assert.equal(probe.headers.get('content-type'), 'image/jpeg');
    const response = await fetch(base + image.pathname);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.readUInt16BE(0), 0xffd8);
    assert.equal(Number(probe.headers.get('content-length')), bytes.length);
    assert.ok(bytes.length < 600000);
  }
});

test('decimal inputs use exact ticks', () => {
  for (const [input, n] of [
    ['0.1', 1],
    ['3.5', 35],
    ['30.1', 301],
    ['3,5', 35],
    ['100.1', 1001],
  ])
    assert.equal(parseTicks(input, 25000), n);
  for (const input of ['', '0', 'NaN', '-3', '4.03', '1e2', '0.01', '2500.1'])
    assert.equal(parseTicks(input, 25000), null);
});
test('same wallet can win 30 independently funded seats, with tie priority by final seal', () => {
  const p = new Pool(10, 20),
    a = p.player(),
    b = p.player(),
    c = p.player();
  const cases = [
    // An identical maximum buys more trading capital on a less contested egg.
    [100, 60, 61, 39],
    [100, 20, 21, 79],
    [35, 10, 11, 24],
    [11, 10, 1, 10],
    [35, 34, 25, 10],
    [9, 8, 0, 9],
    [10, 10, 0, 10],
    [1, 0, 0, 1],
    [301, 0, 1, 300],
    [1000, 1000, 990, 10],
  ];

  for (const user of [a, b, c]) p.fund(user, 10000);
  const bids = Array.from({ length: 30 }, (_, id) => {
    const [high, second, fee, trading] = cases[id % cases.length];
    const top = p.bid(a, id, high);
    const others = second ? [p.bid(b, id, second), p.bid(c, id, 1)] : [];
    return { top, others, fee, trading };
  });
  const amount = () => p.vm.getBalance(p.wallet(a).toString());
  const before = amount();
  assert.equal(before, 9970n * TICK + p.vm.minimumBalanceForRentExemption(154n));
  p.time(10);
  for (const { top, others } of bids) for (const bid of [...others, top]) p.open(bid);
  const host = () => p.vm.getBalance(p.host.publicKey.toString());
  let networkFee;
  for (const { top, others, fee, trading } of bids)
    for (const bid of [...others, top]) {
      const hostBefore = host(),
        prizeBefore = p.economics().prizeUnits;
      p.settle(bid);
      const r = p.result(bid);
      assert.equal(r.outcome, bid === top ? 'won' : 'lost');
      assert.equal(r.price, bid === top ? fee : 0);
      assert.equal(r.trading, bid === top ? trading : 0);
      assert.equal(r.price + r.trading + r.returned, bid.ticks);
      // The host pays the same network fee for every settlement.
      if (bid !== top) networkFee ??= hostBefore - host();
      const rent = r.vault ? p.seatRent(bid) : 0n;
      assert.equal(host() - hostBefore + networkFee + rent, (BigInt(r.price) * TICK) / 2n);
      assert.equal(p.economics().prizeUnits - prizeBefore, 2 + r.price * 2);
    }
  assert.equal(before - amount(), BigInt(9970 - a.free) * TICK);
  for (const u of [a, b, c]) p.withdraw(u);
  p.exit(bids[0].top);
});
test('proof binding, replay, overdrafts, settlement clock and recipient', () => {
  const pool = new Pool(10, 20),
    p = pool.player(),
    q = pool.player();
  pool.fund(p, 43);
  pool.fund(q, 63);
  const valid = pool.prepare(p, 35);
  const same = pool.player();
  pool.fund(same, 43);
  assert.throws(() => pool.lock(same, 0, valid));
  assert.throws(() => pool.lock(p, 1, valid));
  assert.throws(() => pool.lock(p, 0, { ...valid, validity: pool.prepare(p, 15).validity }));
  assert.throws(() => pool.lock(q, 0, valid));
  const forged = {
    ...valid,
    range: valid.range.slice(0, -2) + (valid.range.endsWith('00') ? '01' : '00'),
  };
  assert.throws(() => pool.lock(p, 0, forged));
  const bid = pool.bid(p, 0, 35);
  assert.throws(() => pool.lock(p, 1, valid));
  assert.throws(() => pool.bid(p, 0, 34, bid));
  assert.throws(() => pool.bid(p, 1, 7));
  const rival = pool.bid(q, 0, 41);
  const raised = pool.bid(p, 0, 41, bid);
  assert.throws(() => pool.open(raised));
  assert.throws(() => pool.withdraw(p));
  pool.time(10);
  assert.throws(() => pool.bid(q, 1, 5));
  assert.throws(() => pool.open(raised, pool.opening(rival)));
  assert.throws(() => pool.open(raised, pool.opening(raised), 40));
  pool.open(raised);
  assert.throws(() => pool.open(raised));
  assert.throws(() => pool.settle(raised));
  pool.open(rival);
  assert.throws(() => pool.settle(rival, p.publicKey));
  pool.settle(rival);
  pool.settle(raised);
  assert.equal(pool.result(rival).outcome, 'won');
  assert.equal(pool.result(raised).returned, 41);
  assert.throws(() => pool.settle(rival));
  pool.withdraw(p);
  pool.withdraw(q);
});
test('withheld opening cancels all seats on timeout, including revealed highs', () => {
  const pool = new Pool(10, 20),
    p = pool.player();
  pool.fund(p, 42);
  const x = pool.bid(p, 0, 30),
    y = pool.bid(p, 1, 10);
  pool.time(10);
  pool.open(x);
  assert.throws(() => pool.settle(x));
  pool.time(20);
  assert.throws(() => pool.open(y));
  for (const b of [x, y]) {
    pool.settle(b);
    assert.equal(pool.result(b).outcome, 'canceled');
  }
  assert.equal(
    pool.vm.getBalance(pool.wallet(p).toString()),
    42n * TICK + pool.vm.minimumBalanceForRentExemption(154n),
  );
  pool.withdraw(p);
});
test('exact daily escrow requires three wallets and a valid aggregate proof', () => {
  const p = new Pool(86400 * 5, 86400 * 5 + 30);
  const [a, b, c] = Array.from({ length: 3 }, () => {
    const u = p.player();
    p.fund(u, 96);
    return u;
  });
  const x = p.bid(a, 0, 17);
  p.bid(a, 1, 11);
  const y = p.bid(b, 0, 20);
  assert.throws(() => p.open(null));
  p.time(86400);
  assert.equal(p.snapshot(), null);
  const z = p.bid(c, 0, 2);
  assert.throws(() => p.open(null, p.opening(null), 51));
  assert.equal(p.snapshot(), 50);
  p.bid(a, 0, 30, x);
  p.bid(b, 0, 33, y);
  p.bid(c, 0, 4, z);
  assert.throws(() => p.snapshot());
  p.time(172800);
  assert.equal(p.snapshot(), 78);
});
const wasm = new WebAssembly.Module(
  require('node:fs').readFileSync(
    require('node:path').join(__dirname, 'prover/target/wasm32-wasip1/release/komodo-proof.wasm'),
  ),
);
async function prepare(state, id, ticks, store) {
  const { request, record } = await seal(state, id, ticks, (b) => store.get(b.digest), wasm);
  store.set(record.digest, record);
  return request;
}
test('two browsers submit proofs and sealed shares, replay safely and receive private receipts', async (t) => {
  let t0 = 0;
  const server = createServer({ seconds: 900, clock: () => t0, x: {} });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const client = () => {
    let cookie, room;
    return async (action, body = {}, status = 200) => {
      const response = await fetch(origin + '/' + action, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: JSON.stringify({ room, ...body }),
      });
      assert.equal(response.status, status, action);
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      const state = await response.json();
      room = state.room || room;
      return state;
    };
  };
  const a = client(),
    b = client();
  for (const action of ['join', 'state', 'bid']) {
    const missing = await a(action, { room: 'missing' }, 404);
    assert.equal(missing.code, 'SEASON_UNAVAILABLE');
  }
  const A = await a('create', { bots: false }),
    B = await b('join', { room: A.room });
  assert.equal(A.eggs.length, 30);
  assert.equal(new Set(A.eggs.map((e) => e.image)).size, 30);
  for (const egg of A.eggs) {
    assert.deepEqual(Object.keys(egg).sort(), ['id', 'image', 'name']);
    assert.equal(egg.image.slice(10), egg.name.toLowerCase() + '.webp');
  }
  for (const file of [
    '/portraits/pumice-adult.webp?room=' + A.room,
    '/models/pumice.js?room=' + A.room,
    '/models/pumice.glb?room=' + A.room,
    '/models/league.mjs?room=' + A.room,
    '/review/',
    '/review/catalog.js',
    '/stages/pumice-adult.webp',
    '/review/stages/pumice-hatchling.webp',
  ]) {
    assert.equal((await fetch(origin + file)).status, 404);
  }
  for (const path of [
    '/',
    '/?room=' + A.room,
    '/?season=' + A.room,
    '/?room=' + A.room + '&ref=example',
    '/clearing?season=' + A.room,
    '/clearing.css',
    '/clearing/horizon.webp',
    '/clearing/understory.webp',
    '/clearing/soil.webp',
    '/style.css',
    '/league.css',
    '/desk.mjs',
    '/app.js',
    '/seal.mjs',
    '/egg-profiles.mjs',
    '/wallet.mjs',
    ...A.eggs.map((e) => e.image),
  ]) {
    const res = await fetch(origin + path);
    assert.equal(res.status, 200);
    await res.arrayBuffer();
  }
  await a('advance', {}, 400);

  const store = new Map();
  const post = await prepare(A, 0, 15, store);
  assert.deepEqual(Object.keys(post).sort(), ['id', 'previous', 'range', 'shares', 'validity']);
  assert.equal(A.parties.length, 3);
  assert.ok(A.parties.every(k => /^[0-9a-f]{64}$/.test(k)));
  const different = await prepare(A, 0, 21, new Map());
  await a('bid', { ...post, shares: different.shares }, 400);
  await a('bid', { ...post, shares: undefined }, 400);
  await a('bid', { ...post, shares: { ...post.shares, boxes: [...post.shares.boxes].reverse() } }, 400);
  await a('bid', { ...post, ticks: 15 }, 400);
  const sealed = await a('bid', post);
  assert.deepEqual((await a('bid', post)).mine, sealed.mine);
  assert.equal(sealed.xEnabled, false);
  await a('x-connect', {}, 400);
  assert.deepEqual(Object.keys(sealed.mine[0]), ['id', 'digest', 'order', 'submissions', 'invite', 'credits']);
  await b('bid', await prepare(B, 0, 10, new Map()));
  const higher = await prepare(sealed, 0, 35, store);
  await a('bid', higher);
  await a('bid', post, 400);
  const C = client(),
    viewer = await C('join', { room: A.room });
  assert.deepEqual(viewer.mine, []);
  assert.equal(viewer.results, undefined);
  assert.deepEqual(viewer.summary, {});
  await C('bid', await prepare(viewer, 1, 7, new Map()));
  t0 = 60;
  const snapshot = (await a('state')).summary;
  assert.deepEqual(snapshot, { prizeAsOf: 60, prizeUnits: 30 });
  assert.equal(snapshot.prizeUnits, 30); // Four submissions plus half the 1.1 SOL fee.
  t0 = 900;
  const finish = await a('state'),
    lost = await b('state');
  assert.equal((await fetch(origin + '/models/mosaic.js?room=' + A.room)).status, 404);
  assert.equal(finish.models, false);
  const { sealVote } = require('./public/ballot.mjs');
  const ballot = await sealVote(A.room, finish.league.vote.key, 0, 0, 50);
  await a('practice');
  const voted = await a('vote', ballot);
  assert.equal(voted.mine[0].vote.choice, 50);
  assert.deepEqual((await b('state')).league.vote, finish.league.vote);
  await b('vote', ballot, 400);
  t0 += 120;
  assert.equal((await b('state')).league.vote.cap, 50);
  await a('vote', ballot, 400);
  assert.equal((await fetch(origin + '/models/pumice.js?room=' + A.room)).status, 404);
  assert.equal((await fetch(origin + '/portraits/pumice-hatchling.webp?room=' + A.room)).status, 404);
  t0 += 60;
  if ((await a('state')).models) {
    const herd = await fetch(origin + '/models/pumice.glb?room=' + A.room);
    assert.equal(herd.headers.get('content-type'), 'model/gltf-binary');
    assert.equal(herd.headers.get('vary'), 'Accept-Encoding');
    const bytes = Buffer.from(await herd.arrayBuffer());
    assert.equal(bytes.subarray(0,4).toString(), 'glTF');
    const plain = await fetch(origin + '/models/pumice.glb?room=' + A.room, {
      headers: { 'Accept-Encoding': 'gzip;q=0, identity' },
    });
    assert.equal(plain.headers.get('content-encoding'), null);
    assert.deepEqual(Buffer.from(await plain.arrayBuffer()), bytes);
    assert.equal((await fetch(origin + '/models/mosaic.glb?room=' + A.room)).status, 404);
    for (const file of ['league.mjs', 'pumice.js']) {
      const response = await fetch(origin + '/models/' + file + '?room=' + A.room);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /javascript/);
      await response.body.cancel();
    }
  }
  for (const egg of A.eggs) {
    const entry = catalog.find(({ name }) => name === egg.name);
    for (const [index, stage] of ['hatchling', 'juvenile', 'adult'].entries()) {
      const response = await fetch(
        origin + '/portraits/' + egg.name.toLowerCase() + '-' + stage + '.webp?room=' + A.room,
      );
      assert.equal(response.status, 200);
      const image = Buffer.from(await response.arrayBuffer());
      assert.equal(image.toString('ascii', 8, 12), 'WEBP');
      const filename = egg.name.toLowerCase() + '-' + stage + '.webp';
      assert.equal(entry.sources[index + 1], '../review/stages/' + filename);
      const expected = join(__dirname, 'review/stages', filename);
      assert.ok(image.equals(readFileSync(expected)), expected);
    }
  }
  assert.equal(finish.summary, undefined);
  assert.equal(finish.economics.prizeUnits, snapshot.prizeUnits);
  const wallet = (key) => require('@solana/kit').getAddressDecoder().decode(Buffer.from(key, 'hex'));
  assert.deepEqual(finish.results[0], {
    awarded: true,
    bidders: 2,
    winner: wallet(A.owner),
    trading: 24,
  });
  assert.deepEqual(finish.results[1], {
    awarded: true,
    bidders: 1,
    winner: wallet(viewer.owner),
    trading: 7,
  });
  assert.deepEqual(finish.results[2], { awarded: false, bidders: 0 });
  assert.deepEqual(finish.results, lost.results);
  const spectator = await client()('join', { room: A.room });
  assert.deepEqual(finish.results, spectator.results);
  assert.equal(spectator.summary, undefined);
  assert.equal(finish.mine[0].price, 11);
  assert.equal(finish.mine[0].trading, 24);
  assert.equal(finish.mine[0].runnerUp, 10);
  assert.equal(lost.mine[0].returned, 10);
  assert.equal(lost.mine[0].runnerUp, undefined);
  await a('bid', higher, 400);
});
test('a single bidder gets daily prize updates without opening the bid or publishing escrow', async () => {
  let t = 0;
  const room = new Room({ clock: () => t, bots: false });
  const store = new Map();
  const state = room.handle('a', 'join');
  const open = room.pool.opening;
  room.pool.opening = () => { throw Error('No bid or escrow opening expected'); };
  t = 60;
  assert.deepEqual(room.handle('a', 'state').summary, {
    prizeAsOf: 60, prizeUnits: 0,
  });
  const bid = room.handle('a', 'bid', await prepare(state, 0, 9, store));
  assert.equal(bid.summary.prizeUnits, 0);
  t = 120;
  const day = room.handle('a', 'state');
  assert.equal(day.summary.prizeUnits, 2);
  const raise = room.handle('a', 'bid', await prepare(day, 0, 50, store));
  assert.equal(raise.summary.prizeUnits, 2);
  t = 180;
  const raised = room.handle('a', 'state').summary;
  assert.deepEqual(raised, {
    prizeAsOf: 180, prizeUnits: 6,
  });
  t = 240;
  assert.deepEqual(room.handle('a', 'state').summary, { ...raised, prizeAsOf: 240 });
  room.pool.opening = open;
  assert.equal(room.handle('a', 'advance').economics.prizeUnits, 6);
});

test('prize updates include raises without exposing escrow, even for legacy seasons', async () => {
  let t = 0;
  const room = new Room({ clock: () => t, bots: false, seconds: 86400 * 5 });
  const states = ['a', 'b', 'c'].map((x) => room.handle(x, 'join'));
  const store = new Map();
  for (const [i, x] of ['a', 'b', 'c'].entries())
    room.handle(x, 'bid', await prepare(states[i], 0, 12 + i, store));
  t = 86399;
  Object.assign(room.snapshot, { collateral: 39, asOf: 100, boostUnits: 4 });
  room.pool.snapshot = () => assert.fail('The web auction must not publish an escrow snapshot');
  assert.deepEqual(room.handle('a', 'state').summary, {});
  t = 86400;
  const a = room.handle('a', 'state');
  assert.deepEqual(a.summary, {prizeAsOf: t, prizeUnits: 14});
  room.handle('a', 'bid', await prepare(a, 0, 19, store));
  t = 172800;
  assert.deepEqual(room.handle('b', 'state').summary, {
    ...a.summary, prizeAsOf: t, prizeUnits: 26,
  });
  t = 86400 * 5;
  const settled = room.handle('c', 'state');
  assert.equal(settled.summary, undefined);
  assert.equal(settled.economics.prizeUnits, 26);
});

test('X consent is optional, session-bound, revocable and visible only on winning eggs after settlement', async (t) => {
  let time = 0,
    name = 'kLeague',
    calls = [];
  const transport = async (url, options) => {
    calls.push({ url, options });
    return Response.json(
      url.endsWith('/token') ? { access_token: 'stubBearer' } : { data: { id: '112', username: name } },
    );
  };
  const server = createServer({
    clock: () => time,
    x: { clientId: 'testClient', secret: 'stubSecret', transport, clock: () => time * 1000 },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  let room;
  function session() {
    let cookie = '';
    return {
      async post(action, input = {}, status = 200) {
        const response = await fetch(origin + '/' + action, {
          method: 'POST',
          headers: { origin, cookie, 'Content-Type': 'application/json' },
          body: JSON.stringify({ room, ...input }),
        });
        assert.equal(response.status, status, action);
        cookie = response.headers.get('set-cookie').split(';')[0];
        const data = await response.json();
        assert.doesNotMatch(JSON.stringify(data), /stubSecret|stubBearer/);
        return data;
      },
      async callback(url, query = 'code=stubCode', status = 303) {
        const state = new URL(url).searchParams.get('state');
        const response = await fetch(origin + '/auth/x/callback?state=' + state + '&' + query, {
          redirect: 'manual',
          headers: { cookie },
        });
        assert.equal(response.status, status);
        return response.headers.get('location');
      },
    };
  }
  const a = session(),
    b = session(),
    spectator = session();
  const first = await a.post('create', { bots: false });
  room = first.room;
  const second = await b.post('join');
  await spectator.post('join');
  assert.equal(first.xEnabled, true);
  await a.post('x-connect', {}, 400);
  const store = new Map();
  const sealed = await a.post('bid', await prepare(first, 0, 35, store));
  await a.post('bid', await prepare(sealed, 1, 4, store));
  await b.post('bid', await prepare(second, 0, 10, new Map()));
  const begin = async (s) => (await s.post('x-connect')).url;
  const cancelled = await begin(a);
  assert.match(await a.callback(cancelled, 'error=access_denied'), /x=cancelled/);
  assert.equal(calls.length, 0);
  const expired = await begin(a);
  time = 301;
  assert.match(await a.callback(expired), /x=expired/);
  const login = await begin(a),
    params = new URL(login).searchParams;
  assert.equal(new URL(login).origin, 'https://x.com');
  assert.equal(params.get('redirect_uri'), origin + '/auth/x/callback');
  assert.equal(params.get('scope'), 'tweet.read users.read');
  assert.equal(params.get('code_challenge_method'), 'S256');
  await b.callback(login, undefined, 400);
  assert.equal(calls.length, 0);
  assert.equal(await a.callback(login), '/?season=' + room + '&x=connected');
  await a.callback(login, undefined, 400);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://api.x.com/2/oauth2/token');
  assert.equal(
    calls[0].options.headers.Authorization,
    'Basic ' + Buffer.from('testClient:stubSecret').toString('base64'),
  );
  assert.equal(
    params.get('code_challenge'),
    require('node:crypto')
      .createHash('sha256')
      .update(calls[0].options.body.get('code_verifier'))
      .digest('base64url'),
  );
  assert.equal(calls[1].url, 'https://api.x.com/2/users/me');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer stubBearer');
  assert.equal((await a.post('state')).xHandle, name);
  assert.equal((await a.post('x-disconnect')).xHandle, null);
  name = '<script>';
  assert.match(await a.callback(await begin(a)), /x=failed/);
  assert.equal((await a.post('state')).xHandle, null);
  name = 'winner_1';
  await a.callback(await begin(a));
  name = 'private_loser';
  await b.callback(await begin(b));
  const live = await spectator.post('state');
  assert.equal(live.xHandle, null);
  assert.doesNotMatch(JSON.stringify(live), /winner_1|private_loser|trading|winner/);
  assert.doesNotMatch(JSON.stringify(await b.post('state')), /winner_1/);
  time = 900;
  const final = await spectator.post('state');
  assert.equal(final.results[0].xHandle, 'winner_1');
  assert.equal(final.results[1].xHandle, 'winner_1');
  assert.equal(final.results[0].trading, 24);
  assert.equal(final.results[1].trading, 4);
  assert.doesNotMatch(JSON.stringify(final), /private_loser|runnerUp|price|stubBearer/);
  await a.post('x-disconnect', {}, 400);
  await b.post('x-connect', {}, 400);
});

test('one fee per accepted submission, wallet-bound attribution, boosted ranking, payouts and exact conservation', async () => {
  let now = 0;
  const room = new Room({ clock: () => now, bots: false, seconds: 900 });
  const pool = room.pool;
  const bal = (key) => pool.vm.getBalance(key.toString());
  const developer = bal(pool.developer.publicKey),
    reserve = bal(pool.season);
  const stores = new Map();
  function join(user, ref) {
    if (!stores.has(user)) stores.set(user, new Map());
    return room.handle(user, 'join', { ref });
  }
  async function bid(user, id, ticks) {
    const state = room.handle(user, 'state');
    const req = await prepare(state, id, ticks, stores.get(user));
    const next = room.handle(user, 'bid', req);
    assert.deepEqual(room.handle(user, 'bid', req).mine, next.mine);
    return next.mine.find((b) => b.id === id);
  }
  join('early');
  await bid('early', 0, 9);
  join('inviter');
  const invite = await bid('inviter', 0, 8);
  assert.equal(join('inviter', invite.invite).referred, false);
  assert.throws(() => join('bad', 'invalid'));
  assert.equal(join('friend', invite.invite).referred, true);
  await bid('friend', 1, 5);
  const raised = await bid('inviter', 0, 9);
  assert.equal(raised.invite, invite.invite);
  assert.equal(raised.submissions, 2);
  assert.equal(raised.credits, 1);
  assert.equal(raised.max, undefined);
  assert.equal(raised.runnerUp, undefined);
  assert.equal(room.handle('early', 'state').mine[0].credits, 0);
  assert.equal(room.handle('friend', 'state').mine[0].credits, 0);
  await bid('friend', 1, 6);
  await bid('friend', 2, 1);
  const losing = await bid('early', 3, 10);
  join('other', losing.invite);
  await bid('other', 3, 32);
  assert.equal(bal(pool.developer.publicKey), developer);
  assert.equal(bal(pool.season) - reserve, 8n * TICK);
  assert.equal(room.handle('friend', 'state').economics, undefined);
  now = 60;
  const snap = room.handle('friend', 'state').summary;
  assert.equal(snap.prizeUnits, 39.5);
  assert.equal(snap.boostUnits, undefined);
  now = 900;
  const end = room.handle('inviter', 'state');
  const who = (u) => room.players.get(u).publicKey.toString();
  assert.equal(end.results[0].winner, who('inviter'));
  assert.equal(end.results[0].trading, 9.75);
  assert.equal(end.mine[0].credits, 3);
  assert.equal(end.mine[0].runnerUp, 9);
  assert.equal(end.results[3].trading, 20.75);
  assert.equal(room.handle('other', 'state').mine[0].runnerUp, 10.25);
  assert.equal(room.handle('early', 'state').mine[1].returned, 10);
  assert.deepEqual(end.economics, {
    submissions: 8,
    referred: 4,
    developerUnits: 12,
    losingBoostUnits: 1,
    seatPrizeUnits: 22.5,
    prizeUnits: 39.5,
    paid: false,
  });
  assert.equal(bal(pool.developer.publicKey) - developer, 300000000n);
  // Runner-up 1.025 SOL produces a 1.125 SOL fee and two exact 0.5625 SOL shares.
  assert.equal(bal(pool.season) - reserve, 987500000n);
  assert.equal(8n * TICK + 1125000000n, 300000000n + 987500000n + 75000000n + 562500000n);
  const podium = ['friend', 'other', 'inviter'].map(who);
  const rows = podium.map((owner, i) => ({ owner, rank: i + 1 }));
  const finish = pool.close + 33 * 86400;
  assert.throws(() => room.award(rows, finish - 1));
  pool.time(finish);
  assert.throws(() => pool.payout([podium[0], podium[1], who('early')]));
  assert.throws(() => pool.payout([podium[0], podium[1], podium[1]]));
  assert.throws(() => pool.payout(podium, room.players.get('early')));
  const before = podium.map(bal);
  const payouts = room.award(rows, finish);
  assert.deepEqual(
    payouts.map((x) => x.lamports),
    [691250000, 246875000, 49375000],
  );
  assert.deepEqual(room.economics, { ...end.economics, paid: true });
  assert.deepEqual(
    podium.map((u, i) => bal(u) - before[i]),
    payouts.map((x) => BigInt(x.lamports)),
  );
  assert.equal(bal(pool.season), reserve);
  assert.throws(() => pool.payout(podium));
  assert.throws(() => room.award(rows, finish));
});
test('exact funds include a tick for the fee and cancellation refunds referral fees', () => {
  const p = new Pool(10, 20),
    a = p.player(),
    b = p.player();
  const balance = (k) => p.vm.getBalance(k.toString());
  const reserve = balance(p.season),
    developer = balance(p.developer.publicKey);
  p.fund(a, 2);
  assert.throws(() => p.bid(a, 0, 2));
  const x = p.bid(a, 0, 1);
  assert.equal(a.free, 0);
  p.fund(b, 4, x);
  const target = b.target;
  b.target = null;
  assert.throws(() => p.bid(b, 1, 1));
  b.target = target;
  const y = p.bid(b, 1, 1);
  const z = p.bid(b, 1, 2, y);
  assert.equal(b.free, 0);
  assert.equal(p.charges(x).credits, 2);
  assert.equal(balance(p.season) - reserve, 3n * TICK);
  p.time(20);
  p.settle(z);
  p.settle(x);
  assert.equal(balance(p.season), reserve);
  assert.equal(balance(p.developer.publicKey), developer);
  for (const [user, n] of [
    [a, 2n],
    [b, 4n],
  ])
    assert.equal(balance(p.wallet(user)), n * TICK + p.vm.minimumBalanceForRentExemption(154n));
});
