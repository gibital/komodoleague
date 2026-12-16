const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('./chain.cjs');
const seats = require('./seats.cjs');
const { routes, defaultDirectory, installMarket } = require('./market.cjs');
const directory = defaultDirectory();
const route = routes[0];
const captureTime = 1796198984;
const local = require('node:module').createRequire(
  require('node:path').join(__dirname, '../tests/vault/package.json'),
);
const { SystemProgram, Keypair } = local('@solana/web3.js');
const { AccountLayout, TOKEN_PROGRAM_ID } = local('@solana/spl-token');
function fixture() {
  const p = new Pool(captureTime, captureTime + 3600, captureTime - 30);
  const owner = p.player(),
    rival = p.player();
  p.fund(owner, 180);
  p.fund(rival, 80);
  const wins = [p.bid(owner, 0, 100), p.bid(owner, 1, 60)];
  const losses = [p.bid(rival, 0, 60), p.bid(rival, 1, 10)];
  p.time(captureTime);
  for (const b of [...wins, ...losses]) p.open(b);
  for (const b of [...wins, ...losses]) p.settle(b);
  const state = (id) => seats.inspect(p, p.address(owner, id));
  return { p, owner, rival, wins, losses, state };
}
test('a delayed activation protects the winning balance and never grants ownership to the payer', () => {
  const p = new Pool(captureTime, captureTime + 3600, captureTime - 30);
  const owner = p.player();
  const payer = p.player();
  p.fund(owner, 50);
  const win = p.bid(owner, 0, 35);
  p.time(captureTime);
  p.open(win);
  assert.throws(() => p.send(p.host, [p.settlement(win), p.activation(win), p.activation(win)]));
  p.send(p.host, [p.settlement(win)]);
  assert.throws(() => p.exit(win));
  p.time(captureTime + 3600);
  const bid = p.address(owner, 0);
  p.send(payer, [seats.activate(payer.publicKey, p.season, bid, p.settlement(win).programId)]);
  const seat = seats.inspect(p, bid);
  assert.ok(seat.owner.equals(owner.publicKey));
  assert.equal(seat.initial, 3400000000n);
  assert.equal(seat.end, captureTime + 33 * 86400);
  assert.throws(() => p.send(p.host, [p.activation(win)]));
});
test('two seats lock exact balances independently, ignore donations and return only to the owner', () => {
  const { p, owner, rival, wins, losses, state } = fixture();
  const a = state(0),
    b = state(1);
  assert.equal(a.initial, 3900000000n);
  assert.equal(b.initial, 4900000000n);
  assert.notEqual(a.seat.toString(), b.seat.toString());
  assert.ok(a.owner.equals(owner.publicKey) && b.owner.equals(owner.publicKey));
  assert.equal(a.end, captureTime + 33 * 86400);
  for (const bid of [...wins, ...losses]) assert.throws(() => p.send(rival, [p.activation(bid)]));
  assert.equal(p.vm.getAccount(seats.addresses(p.address(rival, 0)).seat.toString()).exists, false);
  p.exit(wins[0]); // only receipt rent is returned
  assert.equal(state(0).positions[0].units, a.initial);
  const balance = (key) => p.vm.getBalance(key.toString());
  const locked = balance(a.native);
  p.send(rival, [
    SystemProgram.transfer({ fromPubkey: rival.publicKey, toPubkey: a.native, lamports: 50000 }),
  ]);
  assert.equal(state(0).positions[0].units, a.initial);
  const release = (signer, s) =>
    p.send(signer, [seats.release(signer.publicKey, s.seat, seats.NATIVE_MINT)]);
  p.time(a.end - 1);
  assert.throws(() => release(owner, a));
  p.time(a.end);
  assert.throws(() => release(rival, a));
  const before = balance(owner.publicKey);
  release(owner, a);
  assert.equal(balance(owner.publicKey) - before, locked + 50000n - 5000n);
  assert.throws(() => release(owner, a));
  assert.equal(balance(b.native), locked + 1000000000n);
  assert.equal(state(0).positions[0].units, a.initial);
  release(owner, b);
});
test('only a winning wallet can grant, replace and revoke a bounded schedule on its seat', () => {
  const { p, owner, rival, state } = fixture(),
    a = state(0);
  const grant = (who, trades) =>
    p.send(who, [
      seats.authorize(who.publicKey, a.seat, route, rival.publicKey, {
        amount: 1000000n,
        minimum: 1n,
        trades,
        interval: 60,
        expiry: a.end,
      }),
    ]);
  assert.throws(() => grant(owner, 2));
  p.time(a.start);
  assert.throws(() => grant(rival, 2));
  assert.throws(() => grant(owner, 0));
  grant(owner, 2);
  assert.ok(state(0).active);
  assert.ok(!state(1).active);
  grant(owner, 1);
  assert.equal(state(0).generation, 2n);
  assert.throws(() => p.send(rival, [seats.revoke(rival.publicKey, a.seat)]));
  p.send(owner, [seats.revoke(owner.publicKey, a.seat)]);
  assert.ok(!state(0).active);
  p.time(a.end);
  assert.throws(() => grant(owner, 2));
});
test(
  'Jupiter via Orca trades only the selected seat, with owner and delegated fills',
  { skip: !directory },
  () => {
    const { p, owner, rival, state } = fixture(),
      a = state(0),
      b = state(1);
    installMarket(p.vm, directory);
    const swap = (who, generation = 0n, amount = 1000000n, minimum = 1n) =>
      seats.swap(who.publicKey, a.seat, route, amount, minimum, generation);
    assert.throws(() => p.send(owner, [swap(owner)]));
    p.time(a.start);
    assert.throws(() => p.send(rival, [swap(rival)]));
    assert.throws(() => p.send(owner, [swap(owner, 0n, 1n + a.initial)]));
    assert.throws(() => p.send(owner, [swap(owner, 0n, 1000000n, 100000000000000n)]));
    const wrong = swap(owner);
    wrong.keys[5].pubkey = b.usdc;
    assert.throws(() => p.send(owner, [wrong]));
    for (const [index, key] of [
      [6, route.venue],
      [7, route.pool],
      [8, seats.JUPITER],
      [12, a.usdc],
    ]) {
      const changed = swap(owner);
      changed.keys[index].pubkey = key;
      assert.throws(() => p.send(owner, [changed]));
    }
    const unsupported = swap(owner);
    unsupported.data[unsupported.data.length - 2] = 255;
    assert.throws(() => p.send(owner, [unsupported]));
    assert.deepEqual(state(0), a);
    p.send(owner, [swap(owner)]);
    const after = state(0);
    assert.equal(after.positions[0].units, AccountLayout.decode(p.data(a.native)).amount);
    const spent = a.initial - after.positions[0].units;
    assert.ok(spent <= 1000000n && spent >= 999990n);
    assert.ok(after.positions[1].units > 0n);
    const policy = { amount: 1000000n, minimum: 1n, trades: 2, interval: 60, expiry: a.end };
    const grant = () =>
      p.send(owner, [seats.authorize(owner.publicKey, a.seat, route, rival.publicKey, policy)]);
    grant();
    const otherPool = seats.swap(rival.publicKey, a.seat, routes[1], policy.amount, policy.minimum, 1n);
    assert.throws(() => p.send(rival, [otherPool]));
    assert.throws(() => p.send(rival, [swap(rival, 1n, 2n)]));
    p.send(rival, [swap(rival, 1n)]);
    assert.throws(() => p.send(rival, [swap(rival, 1n)]));
    p.time(a.start + 60);
    p.send(rival, [swap(rival, 1n)]);
    assert.equal(state(0).active, false);
    assert.deepEqual(state(1), b);
    grant();
    assert.throws(() => p.send(rival, [swap(rival, 1n)]));
    p.send(owner, [seats.revoke(owner.publicKey, a.seat)]);
    assert.throws(() => p.send(rival, [swap(rival, 2n)]));
    p.time(a.end);
    assert.throws(() => p.send(owner, [swap(owner)]));
    const dest = Keypair.generate().publicKey;
    function initialize(user) {
      const data = Buffer.from(p.data(b.usdc));
      user.publicKey.toBuffer().copy(data, 32);
      p.vm.setAccount({
        address: dest.toString(),
        programAddress: TOKEN_PROGRAM_ID.toString(),
        lamports: p.vm.minimumBalanceForRentExemption(165n),
        data,
        space: 165n,
        executable: false,
      });
    }
    const release = () => p.send(owner, [seats.release(owner.publicKey, a.seat, seats.USDC, dest)]);
    initialize(rival);
    assert.throws(release);
    initialize(owner);
    release();
    assert.equal(AccountLayout.decode(p.data(dest)).amount, state(0).positions[1].units);
  },
);

test(
  'web rehearsal quotes both directions and blocks cross-seat, foreign, stale and duplicate confirmations',
  { skip: !directory },
  async () => {
    const { Room } = require('./server.cjs');
    const { seal } = require('./public/seal.mjs');
    const wasm = new WebAssembly.Module(
      require('node:fs').readFileSync(
        require('node:path').join(__dirname, 'prover/target/wasm32-wasip1/release/komodo-proof.wasm'),
      ),
    );
    let time = captureTime - 900;
    const room = new Room({ bots: false, clock: () => time, marketDir: directory });
    let state = room.handle('alice', 'join');
    room.handle('bob', 'join');
    const records = new Map();
    for (const id of [0, 1]) {
      const { record, request } = await seal(state, id, 50, (b) => records.get(b.digest), wasm);
      records.set(record.digest, record);
      state = room.handle('alice', 'bid', request);
    }
    const request = { id: 0, side: 'SOL', amount: '1000000' };
    assert.throws(() => room.handle('alice', 'quote', request));
    time = captureTime;
    assert.throws(() => room.handle('alice', 'quote', request));
    room.handle('alice', 'practice');
    assert.throws(() => room.handle('alice', 'quote', request));
    time = room.tradingStart;
    const first = room.handle('alice', 'quote', request);
    const key = first.preview.key;
    assert.throws(() => room.handle('bob', 'swap', { id: 0, key }));
    assert.throws(() => room.handle('alice', 'swap', { id: 1, key }));
    const filled = room.handle('alice', 'swap', { id: 0, key });
    assert.equal(BigInt(filled.mine[0].holdings.USDC) - BigInt(first.mine[0].holdings.USDC), BigInt(first.preview.received));
    assert.deepEqual(filled.mine[1].holdings, first.mine[1].holdings);
    assert.throws(() => room.handle('alice', 'swap', { id: 0, key }));
    const sell = { id: 0, side: 'USDC', amount: first.preview.received };
    const expired = room.handle('alice', 'quote', sell).preview;
    time += 31;
    assert.throws(() => room.handle('alice', 'swap', expired));
    const latest = room.handle('alice', 'quote', sell).preview;
    assert.equal(room.handle('alice', 'swap', latest).mine[0].holdings.USDC, first.mine[0].holdings.USDC);
    time += 1800;
    assert.throws(() => room.handle('alice', 'quote', request));
  },
);

test('vault selection closes exactly three days after settlement, even without a first trade', () => {
  const { p, owner, rival, state } = fixture();
  const { seat, start, end } = state(0);
  assert.equal(start, captureTime + 3 * 86400);
  assert.equal(end - start, 30 * 86400);
  const mint = require('./market.cjs').register(p.vm, 'JUP');
  const add = seats.select(owner.publicKey, seat, mint);
  const remove = seats.remove(owner.publicKey, seat, mint);
  const save = w => seats.weights(owner.publicKey, seat, w);
  assert.throws(() => p.send(rival, [seats.select(rival.publicKey, seat, mint)]));
  assert.throws(() => p.send(owner, [seats.remove(owner.publicKey, seat, seats.USDC)]));
  p.send(owner, [add]);
  for (const bad of [[5000,5000], [5000,4901,99], [5000,4900,101]])
    assert.throws(() => p.send(owner, [save(bad)]));
  p.send(owner, [save([5000,4900,100])]);
  assert.deepEqual(state(0).weights, [5000,4900,100]);
  p.time(start - 1);
  p.send(owner, [remove]);
  assert.deepEqual(state(0).weights, []);
  p.send(owner, [add, save([5000,4000,1000])]);
  p.time(start);
  assert.throws(() => p.send(owner, [remove]));
  assert.throws(() => p.send(owner, [save([5000,3900,1100])]));
  assert.throws(() => p.send(owner, [seats.select(owner.publicKey, state(1).seat, mint)]));
  assert.deepEqual(state(0).weights, [5000,4000,1000]);
});

test('a seat accepts 30 coins including both required mints and rejects a 31st', () => {
  const { p, owner, state } = fixture();
  const { seat } = state(0);
  const add = symbol => {
    const mint = require('./market.cjs').register(p.vm, symbol);
    p.send(owner, [seats.select(owner.publicKey, seat, mint)]);
  };
  for (let i = 0; i < 28; i++) add('PICK' + i);
  const values = Array.from({ length: 30 }, (_, i) => i < 10 ? 334 : 333);
  p.send(owner, [seats.weights(owner.publicKey, seat, values)]);
  assert.throws(() => add('EXTRA'));
  assert.deepEqual(state(0).weights, values);
  assert.equal(state(0).positions.length, 30);
});

test('metadata-only Token-2022 selection, Whirlpool buys and sells, and owner release', {
  skip: !directory || !require('node:fs').existsSync(require('node:path').join(directory,'whirlpool.so'))
},()=>{
  const {TOKEN_2022_PROGRAM_ID:program,ExtensionType}=local('@solana/spl-token');
  const market=require('./market.cjs');
  const {p,owner,rival,state,wins}=fixture();
  installMarket(p.vm,directory);
  const {seat,start,end}=state(0);
  const symbol='TEST22';
  const mint=market.register(p.vm,symbol,true);
  const asset=seats.asset(seat,mint);
  const select=()=>p.send(owner,[seats.select(owner.publicKey,seat,mint,program)]);
  const extension=(id,len)=>{
    const data=Buffer.alloc(170+len);p.data(mint).copy(data,0,0,82);
    data[165]=1;data.writeUInt16LE(id,166);data.writeUInt16LE(len,168);
    p.vm.setAccount({address:String(mint),programAddress:String(program),data,space:BigInt(data.length),
      lamports:p.vm.minimumBalanceForRentExemption(BigInt(data.length)),executable:false});
  };
  for(const [id,len] of [[ExtensionType.TransferFeeConfig,108],[ExtensionType.PermanentDelegate,32],[ExtensionType.TransferHook,64],[500,1]]){
    extension(id,len);
    assert.throws(select);
    assert.equal(p.vm.getAccount(String(asset)).exists,false);
  }
  extension(ExtensionType.MetadataPointer,64);
  assert.throws(()=>p.send(owner,[seats.select(owner.publicKey,seat,mint,TOKEN_PROGRAM_ID)]));
  select();
  assert.equal(p.vm.getAccount(String(asset)).programAddress,String(program));
  p.send(owner,[seats.remove(owner.publicKey,seat,mint,program)]);
  select();
  p.send(owner,[seats.weights(owner.publicKey,seat,[5000,2500,2500])]);
  p.time(start);
  const buy=market.quote(p,wins[0],'SOL',100000000n,symbol,0);
  assert.ok(buy.instruction.keys.at(-1).pubkey.equals(program));
  assert.throws(()=>p.send(owner,[{...buy.instruction,keys:buy.instruction.keys.slice(0,-1)}]));
  p.send(owner,[buy.instruction]);
  assert.equal(state(0).positions[2].units,buy.received);
  const sell=market.quote(p,wins[0],symbol,buy.received/2n,'SOL',0);
  p.send(owner,[sell.instruction]);
  const remaining=state(0).positions[2].units;
  assert.equal(remaining,buy.received-buy.received/2n);
  const dest=Keypair.generate().publicKey;
  const init=who=>{
    const data=Buffer.from(p.data(asset));who.publicKey.toBuffer().copy(data,32);data.writeBigUInt64LE(0n,64);
    p.vm.setAccount({address:String(dest),programAddress:String(program),data,space:165n,
      lamports:p.vm.minimumBalanceForRentExemption(165n),executable:false});
  };
  const release=()=>p.send(owner,[seats.release(owner.publicKey,seat,mint,dest,program)]);
  init(owner);assert.throws(release);
  p.time(end);
  init(rival);assert.throws(release);
  init(owner);release();
  assert.equal(AccountLayout.decode(p.data(dest)).amount,remaining);
  assert.equal(p.vm.getAccount(String(asset)).exists,false);
});
