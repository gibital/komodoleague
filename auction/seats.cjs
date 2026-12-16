// LiteSVM adapter. A seat is uniquely bound to the settled bid for one egg.
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const local = require('node:module').createRequire(join(__dirname, '../tests/vault/package.json'));
const { PublicKey, SystemProgram, TransactionInstruction } = local('@solana/web3.js');
const { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, NATIVE_MINT, AccountLayout } = local('@solana/spl-token');
const { vaultProgramFile } = require('../tests/vault/program-file.cjs');
const fixture = require('../tests/vault/fixtures/devnet-mints.json');
const VAULT = new PublicKey('8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS');
const USDC = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
const meta = (pubkey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
const pda = (kind, ...keys) =>
  PublicKey.findProgramAddressSync([Buffer.from(kind), ...keys.map((k) => k.toBuffer())], VAULT)[0];
const disc = (name) => createHash('sha256').update(name).digest().subarray(0, 8);
const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
function ix(name, keys, ...fields) {
  return new TransactionInstruction({
    programId: VAULT,
    keys,
    data: Buffer.concat([disc('global:' + name), ...fields]),
  });
}
function loadFixture(vm, items) {
  for (const item of items) {
    const data = Buffer.from(item.data, 'base64');
    vm.setAccount({
      address: item.address,
      programAddress: item.owner,
      lamports: BigInt(item.lamports),
      executable: false,
      space: BigInt(data.length),
      data,
    });
  }
}
function install(vm) {
  vm.addProgramFromFile(VAULT.toString(), vaultProgramFile().file);
  // No live RPC. Provide only the two public mint records at startup.
  loadFixture(vm, fixture);
}
const asset = (seat, mint) => pda('asset', seat, mint);
function addresses(bid) {
  const seat = pda('seat', bid);
  return { seat, native: asset(seat, NATIVE_MINT), usdc: asset(seat, USDC) };
}
function activate(payer, season, bid, auction) {
  const { seat, native, usdc } = addresses(bid);
  return ix('activate', [
    meta(payer, true, true),
    meta(season),
    meta(bid, true),
    meta(seat, true),
    meta(NATIVE_MINT),
    meta(USDC),
    meta(native, true),
    meta(usdc, true),
    meta(auction),
    meta(TOKEN_PROGRAM_ID),
    meta(SystemProgram.programId),
  ]);
}
// Paper positions are indexes into one immutable ordered catalog. An index
// is meaningful only for that season and never resolves to a token account.
function catalogHash({ coins }) {
  if (coins.length < 3 || coins.length > 255 ||
      !['SOL','USDC','SKR'].every((s,i) => coins[i].symbol === s) ||
      new Set(coins.map(c => c.symbol)).size !== coins.length ||
      new Set(coins.map(c => c.mint)).size !== coins.length)
    throw Error('Invalid paper catalog');
  for (const c of coins) new PublicKey(c.mint);
  return createHash('sha256').update('komodo-paper-v1').update(
    JSON.stringify(coins.map(c => [c.symbol, c.mint]))).digest();
}
function activatePaper(payer, season, bid, auction) {
  const { seat, native } = addresses(bid);
  return ix('activate_paper', [
    meta(payer,true,true), meta(season), meta(bid,true), meta(seat,true),
    meta(NATIVE_MINT), meta(native,true), meta(auction), meta(TOKEN_PROGRAM_ID), meta(SystemProgram.programId),
  ]);
}
function allocatePaper(owner, seat, catalog, entries) {
  const buf = Buffer.alloc(4 + 3 * entries.length);
  buf.writeUInt32LE(entries.length);
  entries.forEach(([symbol, weight], i) => {
    const index = catalog.coins.findIndex(c => c.symbol === symbol);
    if (index < 0 || !Number.isInteger(weight)) throw Error('Invalid paper allocation');
    buf.writeUInt8(index, 4 + 3*i);
    buf.writeUInt16LE(weight, 5 + 3*i);
  });
  return ix('allocate_paper', [meta(owner,false,true), meta(seat,true)], catalogHash(catalog), buf);
}
function releasePaper(owner, seat) {
  return ix('release_paper', [meta(owner,true,true), meta(seat,true),
    meta(asset(seat,NATIVE_MINT),true), meta(TOKEN_PROGRAM_ID)]);
}
function verifyPaper(pool, bid, player, id, expected) {
  const { seat, native } = addresses(bid);
  const record = pool.vm.getAccount(seat.toString());
  const data = Buffer.from(record.data);
  const reserve = pool.vm.getAccount(native.toString());
  const token = AccountLayout.decode(Buffer.from(reserve.data));
  const initial = data.readBigUInt64LE(130);
  const close = Number(data.readBigInt64LE(106));
  const start = Number(data.readBigInt64LE(114)), end = Number(data.readBigInt64LE(122));
  const count = data.readUInt32LE(171);
  if (record.programAddress !== VAULT.toString() || data.length !== 265 ||
      !data.subarray(0,8).equals(disc('account:PaperSeat')) ||
      !data.subarray(8,40).equals(player.publicKey.toBuffer()) || !data.subarray(40,72).equals(bid.toBuffer()) ||
      !data.subarray(72,104).equals(pool.season.toBuffer()) || data[104] !== id ||
      !data.subarray(138,170).equals(pool.catalogHash) || count < 2 || count > 30 ||
      initial !== expected || close !== pool.close || start !== close + pool.selection || end !== start + pool.trading ||
      reserve.programAddress !== TOKEN_PROGRAM_ID.toString() || !token.owner.equals(seat) ||
      !token.mint.equals(NATIVE_MINT) || token.amount < initial) throw Error('Wrong paper seat');
  const allocation = Array.from({length: count}, (_,i) => [data[175 + 3*i], data.readUInt16LE(176 + 3*i)]);
  return { seat, native, start, end, initial, allocation };
}
function inspect(pool, bid) {
  const { seat, native, usdc } = addresses(bid);
  const record = pool.vm.getAccount(seat.toString());
  const data = Buffer.from(record.data);
  const key = (offset) => new PublicKey(data.subarray(offset, offset + 32));
  const n = data.readUInt32LE(131);
  if (
    record.programAddress !== VAULT.toString() ||
    !data.subarray(0, 8).equals(disc('account:Seat')) ||
    !key(40).equals(bid) ||
    !key(72).equals(pool.season) ||
    n < 2 ||
    n > 100
  )
    throw Error('Unexpected seat');
  const positions = Array.from({ length: n }, (_, i) => ({
    mint: key(135 + 40 * i),
    units: data.readBigUInt64LE(167 + 40 * i),
  }));
  const weightsAt = 152 + n * 40 + (data[151 + n * 40] ? 194 : 0);
  const count = data.length >= weightsAt + 4 ? data.readUInt32LE(weightsAt) : 0;
  if (count && count !== n) throw Error('Invalid allocation');
  return {
    weights: Array.from({ length: count }, (_, i) => data.readUInt16LE(weightsAt + 4 + 2 * i)),
    seat,
    native,
    usdc,
    owner: key(8),
    lot: data[104],
    start: Number(data.readBigInt64LE(106)),
    end: Number(data.readBigInt64LE(114)),
    initial: data.readBigUInt64LE(122),
    locked: Boolean(data[130]),
    positions,
    generation: data.readBigUInt64LE(135 + n * 40),
    active: Boolean(data[151 + n * 40]),
  };
}
function verify(pool, bid, player, id, expected) {
  const state = inspect(pool, bid);
  if (
    !state.owner.equals(player.publicKey) ||
    state.lot !== id ||
    state.initial !== expected ||
    state.start !== pool.close + (pool.selection ?? (pool.selectionDays ?? 0) * 86400) ||
    state.end !== state.start + (pool.trading ?? 30 * 86400)
  )
    throw Error('Wrong trading seat');
  for (const [i, key] of [state.native, state.usdc].entries()) {
    const account = pool.vm.getAccount(key.toString());
    const token = AccountLayout.decode(Buffer.from(account.data));
    const mint = i === 0 ? NATIVE_MINT : USDC;
    if (
      account.programAddress !== TOKEN_PROGRAM_ID.toString() ||
      !token.mint.equals(mint) ||
      !token.owner.equals(state.seat) ||
      !state.positions[i].mint.equals(mint) ||
      token.amount < state.positions[i].units
    )
      throw Error('Invalid seat custody');
  }
  return state;
}
function select(owner, seat, mint, program = TOKEN_PROGRAM_ID) {
  return ix('select_asset', [meta(owner, true, true), meta(seat, true), meta(mint),
    meta(asset(seat, mint), true), meta(program), meta(SystemProgram.programId)]);
}
function remove(owner, seat, mint, program) {
  return ix('remove_asset', select(owner, seat, mint, program).keys);
}
function weights(owner, seat, values) {
  const buf = Buffer.alloc(4 + values.length * 2);
  buf.writeUInt32LE(values.length);
  values.forEach((n, i) => buf.writeUInt16LE(n, 4 + i * 2));
  return ix('set_weights', [meta(owner, false, true), meta(seat, true)], buf);
}
function release(owner, seat, mint, destination, program = TOKEN_PROGRAM_ID) {
  return ix('release', [
    meta(owner, true, true),
    meta(seat),
    meta(mint),
    meta(asset(seat, mint), true),
    meta(program),
    destination ? meta(destination, true) : meta(VAULT),
  ]);
}
const JUPITER = new PublicKey('JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4');
const EVENT = PublicKey.findProgramAddressSync([Buffer.from('__event_authority')], JUPITER)[0];
const ORCA = new PublicKey('9W959DqEETiGZocYWCQPaJ6sBmUzgfxXfqGeTEdp3aQP');
const WHIRLPOOL = new PublicKey('whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc');
function swap(signer, seat, route, amount, minimum, generation = 0n) {
  const { input, output, venue, pool, extra, kind, aToB, v2 } = route;
  return ix(
    'swap',
    [
      meta(signer, false, true),
      meta(seat, true),
      meta(input),
      meta(output),
      meta(asset(seat, input), true),
      meta(asset(seat, output), true),
      meta(JUPITER),
      meta(EVENT),
      meta(venue),
      meta(pool, kind !== 3),
      meta(TOKEN_PROGRAM_ID),
      ...extra.map((k, i) => meta(k, kind === 3 ? i > 0 : i < 5 || (kind === 47 && i === 5))),
      ...(route.token2022 ? [meta(TOKEN_2022_PROGRAM_ID)] : []),
    ],
    u64(amount),
    u64(minimum),
    u64(generation),
    Buffer.of(+v2, kind, +aToB),
  );
}
function authorize(owner, seat, route, executor, policy) {
  const { venue, pool, input, output } = route;
  const count = Buffer.alloc(2);
  count.writeUInt16LE(policy.trades);
  return ix(
    'authorize',
    [meta(owner, false, true), meta(seat, true)],
    ...[executor, venue, pool, input, output].map((k) => k.toBuffer()),
    u64(policy.amount),
    u64(policy.minimum),
    count,
    u64(policy.interval),
    u64(policy.expiry),
  );
}
const revoke = (owner, seat) => ix('revoke', [meta(owner, false, true), meta(seat, true)]);
module.exports = {
  install,
  catalogHash, activatePaper, allocatePaper, releasePaper, verifyPaper,
  select, remove, weights,
  verify,
  addresses,
  activate,
  inspect,
  asset,
  release,
  swap,
  authorize,
  revoke,
  JUPITER,
  EVENT,
  ORCA,
  WHIRLPOOL,
  USDC,
  NATIVE_MINT,
  VAULT,
};
