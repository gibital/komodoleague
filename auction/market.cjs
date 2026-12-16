// Local quotes use the Jupiter v6 program with synthetic SPL Token Swap pools.
// All mints, liquidity and balances stay in the room's isolated LiteSVM.
const { createHash } = require('node:crypto');
const local = require('node:module').createRequire(
  require('node:path').join(__dirname, '../tests/vault/package.json'),
);
const { PublicKey } = local('@solana/web3.js');
const { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, AccountLayout, MintLayout, getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction } = local('@solana/spl-token');
const seats = require('./seats.cjs');
const { JUPITER, ORCA, USDC, NATIVE_MINT } = seats;
const { raw, scale, precision } = require('./prices.cjs');
const mintFor = (symbol) => symbol === 'SOL' ? NATIVE_MINT : symbol === 'USDC' ? USDC :
  new PublicKey(createHash('sha256').update('Komodo practice mint ' + symbol).digest());
function tokenProgram(vm,mint) {
  const address = vm.getAccount(mint.toString()).programAddress;
  if (address === TOKEN_2022_PROGRAM_ID.toString()) return TOKEN_2022_PROGRAM_ID;
  if (address === TOKEN_PROGRAM_ID.toString()) return TOKEN_PROGRAM_ID;
  throw Error('Unknown token program');
}
function register(vm, symbol, extended = false) {
  const mint = mintFor(symbol);
  const program = extended ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  if (vm.getAccount(mint.toString()).exists) {
    if(!tokenProgram(vm,mint).equals(program))throw Error('Conflicting practice mint');
    return mint;
  }
  const data = Buffer.alloc(MintLayout.span);
  MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 0n,
    decimals: 7, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, data);
  vm.setAccount({ address: mint.toString(), programAddress: program.toString(),
    lamports: vm.minimumBalanceForRentExemption(BigInt(data.length)), executable: false,
    space: BigInt(data.length), data });
  return mint;
}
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
function seed(vm, route, forward) {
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
  function reserve(address, mint, amount, owner = authority) {
    const native = mint.equals(NATIVE_MINT);
    const data = Buffer.alloc(AccountLayout.span);
    AccountLayout.encode(
      {
        mint,
        owner,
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
    put(address, data, route.token2022 ? tokenProgram(vm,mint) : TOKEN_PROGRAM_ID, native ? amount : 0n);
  }
  if(route.token2022)return require('./whirlpool.cjs').whirlpool(route,forward,put,reserve);
  reserve(sol, route.input, route.inUnits ?? route.sol * 1000000000n);
  reserve(usd, route.output, route.outUnits ?? route.dollars * 1000000n);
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
  [TOKEN_PROGRAM_ID, sol, usd, lp, route.input, route.output, fees].forEach((k, i) =>
    data.set(k.toBuffer(), 3 + 32 * i),
  );
  data.writeBigUInt64LE(fee, 227);
  data.writeBigUInt64LE(10000n, 235);
  put(pool, data, ORCA);
}
function installMarket(vm, dir) {
  vm.addProgram(JUPITER.toString(), load(dir, 'jupiter_v6.so'));
  vm.addProgram(ORCA.toString(), load(dir, 'orca_v2.so'));
  if (require('node:fs').existsSync(require('node:path').join(dir,'whirlpool.so')))
    vm.addProgram(seats.WHIRLPOOL.toString(), load(dir,'whirlpool.so'));
  for (const route of routes) seed(vm, route);
}
// One direct market per selected pair. Openings get the same liquidity
// for every seat. During play the synthetic market reprices each hour.
function practiceRoute(pool, side, to, hour, opening) {
  const [left, right] = [side, to].sort();
  const route = makePool((opening ? 'Opening ' : 'League ') + left + '/' + right, 0n, 0n, opening ? 0n : 20n);
  route.input = mintFor(left);
  route.output = mintFor(right);
  // Match both reserves by value while leaving headroom in u64 token accounts.
  const maxReserve = 1n << 63n;
  let liquidity = 500000000n * 1000000n * precision;
  for (const symbol of [left, right]) {
    const cap = maxReserve * raw(hour, symbol, pool.replay) / scale(symbol);
    if (cap < liquidity) liquidity = cap;
  }
  route.inUnits = liquidity * scale(left) / raw(hour, left, pool.replay);
  route.outUnits = liquidity * scale(right) / raw(hour, right, pool.replay);
  pool.priceHours ??= new Map();
  route.token2022 = [route.input,route.output].some(m=>tokenProgram(pool.vm,m).equals(TOKEN_2022_PROGRAM_ID));
  if (opening || pool.priceHours.get(route.label) !== hour) {
    const mixed = seed(pool.vm, route,side===left);
    if (!opening) pool.priceHours.set(route.label, hour);
    if (mixed) return mixed;
  }else if(route.token2022) return require('./whirlpool.cjs').whirlpool(route,side===left);
  return route;
}
// SPL Token Swap rounds down the debit if a fraction of the requested
// input cannot buy another output atom. Quote that executable amount so
// even very different token denominations satisfy the vault's dust check.
function executableInput(request, x, y, fee) {
  const product = x * y;
  const ceil = (n, d) => (n + d - 1n) / d;
  let amount = request;
  for (let i = 0; i < 4; i++) {
    const charge = fee ? amount * fee / 10000n || 1n : 0n;
    if (charge >= amount) return 0n;
    const after = ceil(product, x + amount - charge);
    const spent = ceil(product, after) - x + charge;
    if (amount === spent) return amount;
    amount = spent;
  }
  return 0n;
}

function quote(pool, bid, side, amount, to = side === 'SOL' ? 'USDC' : 'SOL', hour, opening = false) {
  const seat = seats.inspect(pool, pool.address(bid.player, bid.id));
  const input = mintFor(side), output = mintFor(to);
  const src = seat.positions.find(p => p.mint.equals(input));
  if (side === to || !src || amount <= 0n || amount > src.units ||
      !seat.positions.some(p => p.mint.equals(output))) throw Error('Invalid amount or pair');
  const dest = seats.asset(seat.seat, output);
  const before = pool.data(dest).readBigUInt64LE(64);
  let best;
  const paths = hour === undefined ? routes : [practiceRoute(pool, side, to, hour, opening)];
  for (const route of paths) {
    const [auth, sol, usd, lp, fees] = route.extra;
    const path = route.input.equals(input) ? route :
      route.token2022 ? {...route,input,output} : { ...route, input, output, extra: [auth, usd, sol, lp, fees] };
    const reserveIn = pool.data(path.extra[path.token2022 ? (path.aToB?0:1) : 1]).readBigUInt64LE(64);
    const reserveOut = pool.data(path.extra[path.token2022 ? (path.aToB?1:0) : 2]).readBigUInt64LE(64);
    if (!reserveIn || !reserveOut) continue;
    const inputAmount = pool.replay && !path.token2022
      ? executableInput(amount, reserveIn, reserveOut, route.fee) : amount;
    if (!inputAmount) continue; // Impact below is checked against the full request.
    const instruction = (minimum) => seats.swap(bid.player.publicKey, seat.seat, path, inputAmount, minimum);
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
    if (received * reserveIn * 100n < amount * reserveOut * 98n) continue;
    const minimum = received - received / 100n;
    if (received > 0n && (!best || received > best.received))
      best = { instruction: instruction(minimum), received, minimum, label: route.label };
  }
  if (!best) throw Error('No executable route');
  return best;
}
// Use a disposable fork of the funded seat to exercise a real owner withdrawal.
// This must leave the original balances and season clock untouched for the sell test.
function verifyRelease(pool, bid, seat, positions, end) {
  const extended = positions.filter(p => tokenProgram(pool.vm, p.mint).equals(TOKEN_2022_PROGRAM_ID));
  if (!extended.length) return;
  pool.preview(() => {
    pool.time(end);
    const owner = bid.player.publicKey;
    for (const {mint, units} of extended) {
      const program = TOKEN_2022_PROGRAM_ID;
      const dest = getAssociatedTokenAddressSync(mint, owner, false, program);
      const balance = () => pool.vm.getAccount(String(dest)).exists
        ? AccountLayout.decode(pool.data(dest)).amount : 0n;
      const before = balance();
      pool.send(bid.player, [
        createAssociatedTokenAccountIdempotentInstruction(owner, dest, owner, mint, program),
        seats.release(owner, seat, mint, dest, program),
      ]);
      if (!units || balance() !== before + units) throw Error('Unexpected release amount');
    }
  });
}
module.exports = { verifyRelease, tokenProgram, mintFor, register, defaultDirectory, installMarket, routes, practiceRoute, quote };
