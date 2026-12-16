const { test } = require('node:test');
const assert = require('node:assert/strict');
const local = require('node:module').createRequire(
  require('node:path').join(__dirname, '../tests/vault/package.json'),
);
const { Keypair, PublicKey } = local('@solana/web3.js');
const { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } = local('@solana/spl-token');
const { buildSwap } = require('./jupiter.cjs');
const { Pool } = require('./chain.cjs');
const { routes, quote, defaultDirectory, installMarket } = require('./market.cjs');
const seats = require('./seats.cjs');
const { NATIVE_MINT: input, USDC: output, EVENT, JUPITER, ORCA } = seats;
const random = () => Keypair.generate().publicKey;
const directory = defaultDirectory();
function sample(seat = random(), signer = random(), v2 = false) {
  const request = { seat, signer, input, output, amount: 1000000n };
  const source = getAssociatedTokenAddressSync(input, seat, true),
    dest = seats.asset(seat, output);
  const {
    pool,
    extra: [auth, sol, usd, lp, fee],
  } = routes[0];
  const prefix = v2
    ? [seat, source, dest, input, output, TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, JUPITER, EVENT, JUPITER]
    : [TOKEN_PROGRAM_ID, seat, source, dest, JUPITER, output, JUPITER, EVENT, JUPITER];
  const accounts = [
    ...prefix,
    ORCA,
    TOKEN_PROGRAM_ID,
    pool,
    auth,
    seat,
    source,
    sol,
    usd,
    dest,
    lp,
    fee,
  ].map((k, i) => ({
    pubkey: k.toString(),
    isSigner: i === (v2 ? 0 : 1),
    isWritable: [source, dest, sol, usd, lp, fee].includes(k),
  }));
  const terms = Buffer.alloc(v2 ? 22 : 19);
  terms.writeBigUInt64LE(request.amount);
  terms.writeBigUInt64LE(149923n, 8);
  terms.writeUInt16LE(100, 16);
  const data = Buffer.concat(
    v2
      ? [Buffer.from('bb64facc31c4af14', 'hex'), terms, Buffer.from([1, 0, 0, 0, 3, 16, 39, 0, 1])]
      : [Buffer.from('e517cb977ae3ad2a', 'hex'), Buffer.from([1, 0, 0, 0, 3, 100, 0, 1]), terms],
  ).toString('base64');
  const info = {
    inputMint: String(input),
    outputMint: String(output),
    inAmount: '1000000',
    outAmount: '149923',
  };
  const body = {
    ...info,
    swapMode: 'ExactIn',
    slippageBps: 100,
    priceImpactPct: '0.00051',
    otherAmountThreshold: '148423',
    routePlan: [{ percent: 100, swapInfo: { ...info, ammKey: String(pool) } }],
    swapInstruction: { programId: String(JUPITER), accounts, data },
  };
  const transport = async (url, opts) => {
    assert.equal(url.origin + url.pathname, 'https://api.jup.ag/swap/v2/build');
    assert.equal(url.searchParams.get('taker'), String(seat));
    assert.equal(url.searchParams.get('destinationTokenAccount'), String(dest));
    assert.equal(url.searchParams.get('wrapAndUnwrapSol'), 'false');
    assert.equal(url.searchParams.get('dynamicSwap'), 'false');
    assert.equal(opts.redirect, 'error');
    return Response.json(body);
  };
  return { request, body, transport };
}
test('Swap v2 /build direct route maps the source ATA to the seat and never forwards setup or cleanup', async () => {
  for (const v2 of [false, true]) {
    const { request, body, transport } = sample(random(), random(), v2);
    body.setupInstructions = [{ programId: String(random()) }];
    body.cleanupInstruction = { programId: String(random()) };
    const q = await buildSwap(request, { transport });
    assert.equal(q.minimum, 148424n);
    assert.deepEqual(
      q.instruction,
      seats.swap(request.signer, request.seat, { ...routes[0], v2 }, request.amount, q.minimum),
    );
  }
});
test('direct Whirlpool layouts preserve direction, mint order and tick accounts', async () => {
  for (const v2 of [false, true])
    for (const kind of [17, 47])
      for (const token2022 of kind === 47 ? [false, true] : [false])
      for (const aToB of [true, false]) {
        const { request, body, transport } = sample(random(), random(), v2);
        const ix = body.swapInstruction;
        const raw = Buffer.from(ix.data, 'base64');
        const offset = v2 ? 34 : 12;
        ix.data = Buffer.concat([
          raw.subarray(0, offset),
          Buffer.from(kind === 17 ? [kind, +aToB] : [kind, +aToB, 0]),
          raw.subarray(offset + 1),
        ]).toString('base64');
        const pool = random();
        body.routePlan[0].swapInfo.ammKey = pool.toString();
        const prefix = ix.accounts.slice(0, v2 ? 10 : 9);
        const outProgram = token2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
        if (token2022) {
          request.outputProgram = outProgram;
          prefix[6].pubkey = String(outProgram);
        }
        const src = getAssociatedTokenAddressSync(input, request.seat, true);
        const dst = seats.asset(request.seat, output);
        const [left, right, mintA, mintB] = aToB ? [src, dst, input, output] : [dst, src, output, input];
        const extra = Array.from({ length: 6 }, random);
        const memo = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
        const tail = [
          seats.WHIRLPOOL,
          aToB ? TOKEN_PROGRAM_ID : outProgram,
          ...(kind === 47 ? [aToB ? outProgram : TOKEN_PROGRAM_ID, memo] : []),
          request.seat,
          pool,
          ...(kind === 47 ? [mintA, mintB] : []),
          left,
          extra[0],
          right,
          ...extra.slice(1),
        ];
        ix.accounts = prefix.concat(
          tail.map((k) => ({
            pubkey: k.toString(),
            isSigner: false,
            isWritable: extra.includes(k) || [pool, left, right].includes(k),
          })),
        );
        if (kind === 47) extra.push(memo);
        const q = await buildSwap(request, { transport });
        const expected = seats.swap(
          request.signer,
          request.seat,
          { input, output, kind, v2, token2022, aToB, venue: seats.WHIRLPOOL, pool, extra },
          request.amount,
          q.minimum,
        );
        assert.deepEqual(q.instruction, expected);
        if (token2022)
          await assert.rejects(buildSwap({...request, outputProgram: TOKEN_PROGRAM_ID}, {transport}), /Unsupported Jupiter route/);
        ix.accounts[prefix.length + (kind === 47 ? 8 : 4)].pubkey = String(random());
        await assert.rejects(buildSwap(request, { transport }), /Unsupported Jupiter route/);
      }
});
test('reject foreign Jupiter accounts, extra legs, unexpected signers, wrong terms, fee changes and bad prices', async () => {
  const bad = String(random());
  for (const mutate of [
    (b) => (b.swapInstruction.programId = bad),
    (b) => (b.swapInstruction.accounts[2].pubkey = bad),
    (b) => (b.swapInstruction.accounts[3].pubkey = bad),
    (b) => (b.swapInstruction.accounts[4].pubkey = bad),
    (b) => (b.swapInstruction.accounts[9].pubkey = bad),
    (b) => (b.swapInstruction.accounts[12].isSigner = true),
    (b) => (b.swapInstruction.accounts[15].pubkey = b.swapInstruction.accounts[3].pubkey),
    (b) => b.swapInstruction.accounts.push(b.swapInstruction.accounts[0]),
    (b) => (b.outputMint = bad),
    (b) => (b.inAmount = '1'),
    (b) => (b.otherAmountThreshold = '1'),
    (b) => (b.priceImpactPct = '0.021'),
    (b) => b.routePlan.push(b.routePlan[0]),
    (b) => (b.routePlan[0].swapInfo.ammKey = bad),
    ...[0, 8, 12, 13, 14, 15, 16, 24, 32, 34].map((i) => (b) => {
      const data = Buffer.from(b.swapInstruction.data, 'base64');
      data[i] ^= 1;
      b.swapInstruction.data = data.toString('base64');
    }),
  ]) {
    const { request, body, transport } = sample();
    mutate(body);
    await assert.rejects(buildSwap(request, { transport }), /Unsupported Jupiter route/);
  }
});
function market() {
  const p = new Pool(1000, 4600, 900);
  installMarket(p.vm, directory);
  const owner = p.player();
  p.fund(owner, 5000);
  const bid = p.bid(owner, 0, 4000);
  p.time(1000);
  p.open(bid);
  p.settle(bid);
  p.time(p.close + 3 * 86400);
  const state = () => seats.inspect(p, p.address(owner, 0));
  return { p, owner, bid, state };
}
test(
  'Jupiter route from the fixture API response executes in the vault',
  { skip: !directory },
  async () => {
    const { p, owner, state } = market();
    const { request, transport } = sample(state().seat, owner.publicKey);
    const { instruction, received } = await buildSwap(request, { transport });
    p.send(owner, [instruction]);
    assert.equal(state().positions[1].units, received);
  },
);
test(
  'compare simulated outputs by size, handle a missing pool, reject excessive impact and stale minimums',
  { skip: !directory },
  () => {
    const { p, owner, bid, state } = market();
    const small = quote(p, bid, 'SOL', 10000000n),
      large = quote(p, bid, 'SOL', 1000000000n);
    assert.equal(small.label, routes[0].label);
    assert.equal(large.label, routes[1].label);
    assert.throws(() => quote(p, bid, 'SOL', 300000000000n), /No executable/);
    assert.equal(state().positions[1].units, 0n);
    p.send(owner, [quote(p, bid, 'SOL', 100000000000n).instruction]);
    const before = state();
    assert.throws(() => p.send(owner, [large.instruction]));
    assert.deepEqual(state(), before);
    const missing = p.vm.getAccount(routes[0].pool.toString());
    p.vm.setAccount({
      ...missing,
      address: routes[0].pool.toString(),
      programAddress: PublicKey.default.toString(),
      data: Buffer.alloc(0),
      space: 0n,
      lamports: 0n,
      executable: false,
    });
    assert.equal(quote(p, bid, 'SOL', 10000000n).label, routes[1].label);
  },
);

test('discovery applies tighter impact and round-trip limits and requires a usable sell', async () => {
  const { roundTrip } = require('./check-coins.cjs');
  const { request, body, transport } = sample(random(),random(),true);
  body.priceImpactPct = '-0.011';
  await assert.rejects(buildSwap(request,{transport,impactLimit:0.01}), /impact/);
  const base = {symbol:'SOL'}, coin = {symbol:'JUP'};
  function builder(output) {
    return async (a,b,amount) => {
      assert.equal(b, a === base ? coin : base);
      assert.equal(amount, a === base ? 100n : 467n);
      if (a === coin && !output) throw Error('No routes found');
      return {received:a === base ? 467n : output,venue:'orca',pool:'pool'};
    };
  }
  await assert.rejects(roundTrip(base,coin,100n,builder(null)), /No routes/);
  await assert.rejects(roundTrip(base,coin,100n,builder(97n)), /loss/);
  assert.equal((await roundTrip(base,coin,100n,builder(98n))).base,'SOL');
});
