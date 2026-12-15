// Local quotes use the Jupiter v6 program with two synthetic SPL Token Swap pools.
// All mints, liquidity and balances stay in the room's isolated LiteSVM.
const { createHash } = require('node:crypto');
const local = require('node:module').createRequire(
  require('node:path').join(__dirname, '../tests/vault/package.json'),
);
const { PublicKey } = local('@solana/web3.js');
const { TOKEN_PROGRAM_ID, AccountLayout, MintLayout } = local('@solana/spl-token');
const seats = require('./seats.cjs');
const { JUPITER, ORCA, USDC, NATIVE_MINT } = seats;
const { defaultDirectory, load } = require('./jupiter-fixtures.cjs');
function makePool(name, sol, dollars, fee) {
  const key = (tag) =>
    new PublicKey(
      createHash('sha256')
        .update('Komodo local ' + name + ' ' + tag)
        .digest(),
    );
  const pool = key('pool');
  const [authority, bump] = PublicKey.findProgramAddressSync([pool.toBuffer()], ORCA);
  return {
    label: 'Orca · ' + name,
    pool,
    bump,
    sol,
    dollars,
    fee,
    venue: ORCA,
    input: NATIVE_MINT,
    output: USDC,
    kind: 3,
    v2: false,
    aToB: false,
    extra: [authority, key('sol'), key('usdc'), key('lp'), key('fees')],
  };
}
// At equal opening prices the small pool wins on fees for small trades.
// The larger pool provides lower impact on size.
const routes = [makePool('Lagoon', 100n, 15000n, 5n), makePool('Ocean', 10000n, 1500000n, 30n)];
function seed(vm, route) {
  const {
    pool,
    extra: [authority, sol, usd, lp, fees],
    bump,
    fee,
  } = route;
  function put(address, data, owner = TOKEN_PROGRAM_ID, backing = 0n) {
    vm.setAccount({
      address: address.toString(),
      programAddress: owner.toString(),
      lamports: vm.minimumBalanceForRentExemption(BigInt(data.length)) + backing,
      executable: false,
      space: BigInt(data.length),
      data,
    });
  }
  function reserve(address, mint, amount) {
    const native = mint.equals(NATIVE_MINT);
    const data = Buffer.alloc(AccountLayout.span);
    AccountLayout.encode(
      {
        mint,
        owner: authority,
        amount,
        delegateOption: 0,
        delegate: PublicKey.default,
        state: 1,
        isNativeOption: Number(native),
        isNative: native ? vm.minimumBalanceForRentExemption(165n) : 0n,
        delegatedAmount: 0n,
        closeAuthorityOption: 0,
        closeAuthority: PublicKey.default,
      },
      data,
    );
    put(address, data, TOKEN_PROGRAM_ID, native ? amount : 0n);
  }
  reserve(sol, NATIVE_MINT, route.sol * 1000000000n);
  reserve(usd, USDC, route.dollars * 1000000n);
  reserve(fees, lp, 0n);
  const mint = Buffer.alloc(MintLayout.span);
  MintLayout.encode(
    {
      mintAuthorityOption: 1,
      mintAuthority: authority,
      supply: 1000000000n,
      decimals: 6,
      isInitialized: true,
      freezeAuthorityOption: 0,
      freezeAuthority: PublicKey.default,
    },
    mint,
  );
  put(lp, mint);
  // SPL Token Swap v1 state, constant product, trading fee in basis points.
  const data = Buffer.alloc(324);
  data.set([1, 1, bump]);
  [TOKEN_PROGRAM_ID, sol, usd, lp, NATIVE_MINT, USDC, fees].forEach((k, i) =>
    data.set(k.toBuffer(), 3 + 32 * i),
  );
  data.writeBigUInt64LE(fee, 227);
  data.writeBigUInt64LE(10000n, 235);
  put(pool, data, ORCA);
}
function installMarket(vm, dir) {
  vm.addProgram(JUPITER.toString(), load(dir, 'jupiter_v6.so'));
  vm.addProgram(ORCA.toString(), load(dir, 'orca_v2.so'));
  for (const route of routes) seed(vm, route);
}
function quote(pool, bid, side, amount) {
  const seat = seats.inspect(pool, pool.address(bid.player, bid.id));
  const sell = side === 'USDC';
  if ((!sell && side !== 'SOL') || amount <= 0n || amount > seat.positions[+sell].units)
    throw Error('Invalid amount');
  const dest = sell ? seat.native : seat.usdc;
  const before = pool.data(dest).readBigUInt64LE(64);
  let best;
  for (const route of routes) {
    const [auth, sol, usd, lp, fees] = route.extra;
    const path = sell
      ? { ...route, input: USDC, output: NATIVE_MINT, extra: [auth, usd, sol, lp, fees] }
      : route;
    const instruction = (minimum) => seats.swap(bid.player.publicKey, seat.seat, path, amount, minimum);
    let post;
    try {
      post = pool.simulate(bid.player, [instruction(1n)]).find((a) => a.address === dest.toString());
    } catch {
      // One illiquid or unavailable route must not hide an executable alternative.
      continue;
    }
    const received = Buffer.from(post.data).readBigUInt64LE(64) - before;
    // Price impact (including fees) is measured against this pool's pre-swap
    // reserve ratio, independently of slippage after preview.
    const reserveIn = pool.data(path.extra[1]).readBigUInt64LE(64);
    const reserveOut = pool.data(path.extra[2]).readBigUInt64LE(64);
    if (!reserveIn || !reserveOut || received * reserveIn * 100n < amount * reserveOut * 98n) continue;
    const minimum = received - received / 100n;
    if (received > 0n && (!best || received > best.received))
      best = { instruction: instruction(minimum), received, minimum, label: route.label };
  }
  if (!best) throw Error('No executable route');
  return best;
}
module.exports = { defaultDirectory, installMarket, routes, quote };
