// Trusted local rehearsals only. The snapshot includes disposable signers
// and the private reader. Keep it outside the static site and out of Git.
const { serialize, deserialize } = require('node:v8');
const { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync, unlinkSync } = require('node:fs');
const { join } = require('node:path');
const local = require('node:module').createRequire(join(__dirname, '../tests/vault/package.json'));
const { LiteSVM } = local('litesvm');
const { Keypair, PublicKey } = local('@solana/web3.js');
const { Pool } = require('./chain.cjs');
const { Rivals } = require('./rivals.cjs');
const { Identity } = require('./identity.cjs');

function snapshot(room) {
  const { pool, clock, identity, ...state } = room;
  const { vm, season, ...escrow } = pool;
  // V8 preserves shared references, including wallet referrals, pending
  // raises and the reference from a winning seat to the original order.
  const signers = new Set([pool.host, pool.developer, ...room.players.values()]);
  for (const bid of room.orders.values()) signers.add(bid.player);
  const keys = [...signers].map(player => [player, player.secretKey, player.target?.toBytes(), player.external && player.publicKey?.toBytes()]);
  const data = deserialize(serialize({ state, escrow, keys, bound: identity.bound }));
  for (const [player] of data.keys) {
    if (player.external) delete player.publicKey;
    delete player._keypair;
    delete player.target;
    delete player.xState;
    delete player.order;
  }
  return serialize({ version: 1, ...data, season: season.toBytes(), vm: vm.toBytes() });
}

function restore(bytes, Room, clock) {
  const { version, state, escrow, keys, bound, season, vm } = deserialize(bytes);
  if (version !== 1) throw Error('Incompatible rehearsal snapshot');
  for (const [player, secret, target, address] of keys) {
    if (player.external) {
      if (address) player.publicKey = new PublicKey(address);
    } else {
      Object.setPrototypeOf(player, Keypair.prototype);
      Object.assign(player, Keypair.fromSecretKey(secret));
    }
    if (target) player.target = new PublicKey(target);
  }
  const pool = Object.assign(Object.create(Pool.prototype), escrow, {
    season: new PublicKey(season),
    vm: LiteSVM.fromBytes(vm),
  });
  if (state.rivals) Object.setPrototypeOf(state.rivals, Rivals.prototype);
  // Rooms from before the selection phase contain the prior program binaries.
  if (state.catalog && state.catalog.limit === undefined) state.catalog.limit = 100;
  if (state.tradingStart === undefined) {
    state.tradingStart = state.close;
    state.end = state.close + 30 * state.daySeconds;
    state.started = true;
  }
  const identity = new Identity();
  identity.bound = bound;
  return Object.assign(Object.create(Room.prototype), state, { pool, clock, identity });
}

function rehearsalStore(directory, Room, clock) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = id => join(directory, id + '.room');
  const rooms = new Map();
  for (const file of readdirSync(directory)) {
    if (!/^[a-f0-9]{32}\.room$/.test(file)) continue;
    const room = restore(readFileSync(join(directory, file)), Room, clock);
    if (file !== room.id + '.room') throw Error('Mismatched rehearsal file');
    rooms.set(room.id, room);
  }
  return {
    rooms,
    reload(id) {
      const prior = restore(readFileSync(path(id)),Room,clock);
      if (prior.id !== id) throw Error('Mismatched rehearsal file');
      rooms.set(id,prior);
    },
    save(room) {
      const file = path(room.id);
      writeFileSync(file + '.tmp', snapshot(room), { mode: 0o600, flush: true });
      renameSync(file + '.tmp', file);
    },
    remove(id) {
      unlinkSync(path(id));
      rooms.delete(id);
    },
  };
}
module.exports = { rehearsalStore };
