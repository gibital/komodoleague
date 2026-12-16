// Build a fixed-fee Whirlpool with one active liquidity range in LiteSVM.
// Market prices and reserves are synthetic. SwapV2, token transfers, Jupiter
// routing, and the vault's balance checks run in their actual SBF programs.
const { createHash } = require('node:crypto');
const local = require('node:module').createRequire(
  require('node:path').join(__dirname, '../tests/vault/package.json'),
);
const { PublicKey } = local('@solana/web3.js');
const { WHIRLPOOL } = require('./seats.cjs');
const memo = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const spacing = 64,
  span = 88 * spacing;
const pda = (...seeds) => PublicKey.findProgramAddressSync(seeds, WHIRLPOOL);
function account(name, size) {
  const data = Buffer.alloc(size);
  createHash('sha256')
    .update('account:' + name)
    .digest()
    .copy(data, 0, 0, 8);
  return data;
}
function uint128(data, offset, value) {
  data.writeBigUInt64LE(BigInt.asUintN(64, value), offset);
  data.writeBigUInt64LE(value >> 64n, offset + 8);
}
function whirlpool(route, forward, put, reserve) {
  const a = route.input.toBuffer(),
    b = route.output.toBuffer();
  const config = route.pool.toBuffer();
  const tier = Buffer.from([spacing, 0]);
  const [pool, bump] = pda(Buffer.from('whirlpool'), config, a, b, tier);
  const [, vaultA, vaultB] = route.extra;
  const price = Number(route.outUnits) / Number(route.inUnits);
  const tick = Math.floor(Math.log(price) / Math.log(1.0001));
  const first = Math.floor(tick / span) * span;
  const ticks = [0, 1, 2].map((n) => first + (forward ? -n : n) * span);
  const arrays = ticks.map(
    (index) => pda(Buffer.from('tick_array'), pool.toBuffer(), Buffer.from(String(index)))[0],
  );
  const [oracle] = pda(Buffer.from('oracle'), pool.toBuffer());
  if (put) {
    const data = account('Whirlpool', 653);
    data.set(config, 8);
    data[40] = bump;
    data.set(tier, 41);
    data.set(tier, 43);
    data.writeUInt16LE(Number(route.fee) * 100, 45);
    uint128(data, 49, BigInt(Math.floor(Math.sqrt(Number(route.inUnits * route.outUnits)))));
    uint128(data, 65, BigInt(Math.floor(Math.sqrt(price) * 2 ** 64)));
    data.writeInt32LE(tick, 81);
    data.set(a, 101);
    data.set(vaultA.toBuffer(), 133);
    data.set(b, 181);
    data.set(vaultB.toBuffer(), 213);
    put(pool, data, WHIRLPOOL);
    reserve(vaultA, route.input, route.inUnits, pool);
    reserve(vaultB, route.output, route.outUnits, pool);
    // Both directions share this hour's pool, including the first tick array.
    for (let i = -2; i <= 2; i++) {
      const index = first + i * span;
      const buf = account('TickArray', 9988);
      buf.writeInt32LE(index, 8);
      buf.set(pool.toBuffer(), 9956);
      put(pda(Buffer.from('tick_array'), pool.toBuffer(), Buffer.from(String(index)))[0], buf, WHIRLPOOL);
    }
  }
  return {
    ...route,
    pool,
    kind: 47,
    venue: WHIRLPOOL,
    token2022: true,
    aToB: forward,
    extra: [vaultA, vaultB, ...arrays, oracle, memo],
  };
}
module.exports = { whirlpool };
