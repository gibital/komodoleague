// LiteSVM adapter. A seat is uniquely bound to the settled bid for one egg.
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const local = require('node:module').createRequire(join(__dirname, '../tests/vault/package.json'));
const { PublicKey, SystemProgram, TransactionInstruction } = local('@solana/web3.js');
const { TOKEN_PROGRAM_ID, NATIVE_MINT, AccountLayout } = local('@solana/spl-token');
const { vaultProgramFile } = require('../tests/vault/program-file.cjs');
const fixture = require('../tests/vault/fixtures/raydium-devnet-pool.json');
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
  loadFixture(vm, fixture.items.slice(4, 6));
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
  return {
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
    state.start !== pool.close ||
    state.end !== pool.close + 30 * 86400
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
function release(owner, seat, mint, destination) {
  return ix('release', [
    meta(owner, true, true),
    meta(seat),
    meta(mint),
    meta(asset(seat, mint), true),
    meta(TOKEN_PROGRAM_ID),
    destination ? meta(destination, true) : meta(VAULT),
  ]);
}
function swap(signer, seat, route, amount, minimum, generation = 0n) {
  const { input, output, program, authority, config, pool, poolInput, poolOutput, observation } = route;
  return ix(
    'swap',
    [
      meta(signer, false, true),
      meta(seat, true),
      meta(input),
      meta(output),
      meta(asset(seat, input), true),
      meta(asset(seat, output), true),
      meta(program),
      meta(authority),
      meta(config),
      meta(pool, true),
      meta(poolInput, true),
      meta(poolOutput, true),
      meta(observation, true),
      meta(TOKEN_PROGRAM_ID),
    ],
    u64(amount),
    u64(minimum),
    u64(generation),
  );
}
function authorize(owner, seat, route, executor, policy) {
  const { program, pool, input, output } = route;
  const count = Buffer.alloc(2);
  count.writeUInt16LE(policy.trades);
  return ix(
    'authorize',
    [meta(owner, false, true), meta(seat, true)],
    ...[executor, program, pool, input, output].map((k) => k.toBuffer()),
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
  verify,
  addresses,
  activate,
  inspect,
  asset,
  release,
  swap,
  authorize,
  revoke,
  loadFixture,
  USDC,
  NATIVE_MINT,
  VAULT,
};
