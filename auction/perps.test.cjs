const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Room } = require('./server.cjs');
const perps = require('./perps.cjs');
const { mark } = require('./prices.cjs');
const enabled = { skip: !require('./market.cjs').defaultDirectory() };
const terms = {
  id: 0,
  revision: 0,
  market: 'BTC',
  side: 'short',
  leverage: 3,
  collateral: '10000000',
  stop: 0,
  take: 0,
};
const pool = {
  shortAvailableLiquidity: '10000.00',
  shortBorrowRatePercent: '0.0005',
  openFeePercent: '0.06',
};
const quote = {
  collateralLessThanFees: false,
  side: 'short',
  entryPriceUsd: '50000.00',
  liquidationPriceUsd: '66500.00',
  sizeUsdDeltaRaw: '29900000',
  openFeeUsd: '0.0180',
  priceImpactFeeUsd: '0.0030',
  positionCollateralSizeUsd: '9.97',
};
const transport = async (url, opts) => {
  assert.equal(opts.redirect, 'error');
  assert.match(url, /^https:\/\/perps-api\.jup\.ag\/v1\//);
  if (url.includes('pool-info?')) return Response.json(pool);
  assert.equal(url, 'https://perps-api.jup.ag/v1/positions/increase');
  const order = JSON.parse(opts.body);
  assert.equal(order.marketMint, '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh');
  assert.equal(order.inputMint, order.collateralMint);
  assert.equal(order.collateralTokenDelta, terms.collateral);
  assert.equal(order.side, 'short');
  assert.equal(order.leverage, '3');
  return Response.json({ quote, serializedTxBase64: 'never expose this', positionPubkey: 'private' });
};
function demo() {
  let now = 1800000000;
  const room = new Room({ clock: () => now, bots: false });
  const handle = (action, body) => room.handle('a', action, body, undefined, transport);
  handle('join');
  const p = room.players.get('a');
  p.latest = 'submitted';
  room.orders.set('a:0', room.pool.bid(p, 0, 35));
  now = room.close;
  const allocations = handle('practice').mine[0].allocations;
  const plan = { id: 0, revision: 0, allocations, perpMarkets: ['BTC'] };
  return {
    handle,
    room,
    plan,
    advance: (t) => {
      now += t;
    },
    hatch: () => {
      now = room.tradingStart;
    },
  };
}
test('market lock, quote binding, hourly P&L, private execution, and close', enabled, async () => {
  const { handle, room, plan, hatch } = demo();
  assert.throws(() => handle('perp-quote', terms), /starts/);
  assert.throws(() => handle('portfolio', { ...plan, perpMarkets: ['ETH', 'ETH'] }), /markets/);
  assert.throws(() => handle('portfolio', { ...plan, perpMarkets: ['FAKE'] }), /markets/);
  assert.deepEqual(handle('portfolio', plan).mine[0].perpMarkets, ['BTC']);
  hatch();
  assert.throws(() => handle('portfolio', plan), /closed/);
  assert.throws(() => room.handle('stranger', 'perp-quote', terms), /Connect/);
  await assert.rejects(handle('perp-quote', { ...terms, market: 'SOL' }), /locked/);
  await assert.rejects(handle('perp-quote', { ...terms, leverage: 51 }), /cap/);
  const response = await handle('perp-quote', terms);
  assert.doesNotMatch(JSON.stringify(response), /serialized|positionPubkey|private|never expose/);
  assert.equal(response.quote.entry, '50000000000');
  const order = { ...terms, command: 'open', quoteKey: response.quoteKey };
  assert.throws(() => handle('trade', { ...order, collateral: '12000000' }), /expired or changed/);
  assert.throws(() => handle('trade', { ...order, quoteKey: undefined }), /Request/);
  const opened = handle('trade', order).mine[0].desk;
  assert.equal(opened.position.size, '29900000');
  assert.equal(opened.position.net, '-47940');
  assert.throws(() => handle('trade', order), /changed/);
  const day = handle('forward', { hours: 24 });
  const price = (50000000000n * mark(24, 'BTC')) / mark(0, 'BTC');
  const net = (29900000n * (50000000000n - price)) / 50000000000n - 47940n - 3588n;
  assert.equal(day.mine[0].desk.position.net, String(net));
  assert.deepEqual(room.handle('visitor', 'state').mine, []);
  assert.equal(handle('trade', { command: 'close', revision: 1, id: 0 }).mine[0].desk.realized, String(net));
});
test('stale previews expire on time jumps, relogin and elapsed wall time', enabled, async () => {
  const { handle, plan, hatch, advance } = demo();
  handle('portfolio', plan);
  hatch();
  for (const change of [
    () => advance(31),
    () => handle('forward', { hours: 1 }),
    () => {
      handle('disconnect');
      handle('practice');
    },
  ]) {
    const { quoteKey } = await handle('perp-quote', terms);
    change();
    assert.throws(() => handle('trade', { ...terms, command: 'open', quoteKey }), /expired or changed/);
    advance(2);
  }
});
test('invalid quotes never fall back to synthetic pricing', async () => {
  for (const bad of [
    { side: 'long' },
    { entryPriceUsd: 'NaN' },
    { sizeUsdDeltaRaw: '40000000' },
    { collateralLessThanFees: true },
    { liquidationPriceUsd: '0' },
  ])
    await assert.rejects(
      perps.preview(terms, async (url) =>
        Response.json(url.includes('pool-info') ? pool : { quote: { ...quote, ...bad } }),
      ),
      /No usable/,
    );
  await assert.rejects(
    perps.preview(terms, async () => new Response('', { status: 429 })),
    /No usable/,
  );
});

test(
  'HTTP previews require the winning session and never return the Jupiter transaction',
  enabled,
  async (t) => {
    const { createServer } = require('./server.cjs');
    const { seal } = require('./public/seal.mjs');
    const wasm = new WebAssembly.Module(
      require('node:fs').readFileSync(
        require('node:path').join(__dirname, 'prover/target/wasm32-wasip1/release/komodo-proof.wasm'),
      ),
    );
    let time = 1800000000;
    const server = createServer({ seconds: 900, clock: () => time, quoteTransport: transport, x: {} });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const origin = 'http://127.0.0.1:' + server.address().port;
    let cookie = '',
      room;
    async function request(action, input = {}, guest = false) {
      const response = await fetch(origin + '/' + action, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', cookie: guest ? '' : cookie },
        body: JSON.stringify({ room, ...input }),
      });
      const body = await response.json();
      assert.equal(response.status, guest ? 400 : 200, action + ' ' + (body.error ?? ''));
      if (!guest) cookie = response.headers.get('set-cookie').split(';')[0];
      return body;
    }
    const initial = await request('create', { bots: false });
    room = initial.room;
    const order = await seal(initial, 0, 35, () => undefined, wasm);
    await request('bid', order.request);
    time = initial.close;
    const { allocations } = (await request('practice')).mine[0];
    await request('portfolio', { id: 0, revision: 0, allocations, perpMarkets: ['BTC'] });
    time += 180;
    await request('perp-quote', terms, true);
    const preview = await request('perp-quote', terms);
    assert.deepEqual(Object.keys(preview).sort(), ['quote', 'quoteKey', 'validSeconds']);
    assert.doesNotMatch(JSON.stringify(preview), /serialized|positionPubkey|private|never expose/);
    const opened = await request('trade', { ...terms, command: 'open', quoteKey: preview.quoteKey });
    assert.equal(opened.mine[0].desk.position.jupiter.market, 'BTC');
  },
);
