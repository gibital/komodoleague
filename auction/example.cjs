// This local-only example advances a separate rehearsal clock and supplies
// invented standings. No HTTP request can submit a podium or move real funds.
const { Room, createServer } = require('./server.cjs');
const { seal } = require('./public/seal.mjs');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
async function example() {
  let now = 0;
  const wasm = new WebAssembly.Module(
    readFileSync(join(__dirname, 'prover/target/wasm32-wasip1/release/komodo-proof.wasm')),
  );
  const room = new Room({ bots: false, clock: () => now });
  const stores = new Map();
  function enter(user, ref) {
    stores.set(user, new Map());
    room.handle(user, 'join', { ref });
  }
  async function bid(user, id, ticks) {
    const store = stores.get(user);
    const state = room.handle(user, 'state');
    const { record, request } = await seal(state, id, ticks, (b) => store.get(b.digest), wasm);
    store.set(record.digest, record);
    return room.handle(user, 'bid', request).mine.find((x) => x.id === id);
  }
  enter('early');
  await bid('early', 0, 9);
  enter('inviter');
  const link = await bid('inviter', 0, 8);
  enter('friend', link.invite);
  await bid('friend', 1, 5);
  await bid('inviter', 0, 9);
  await bid('friend', 1, 6);
  await bid('friend', 2, 1);
  const losing = await bid('early', 3, 10);
  enter('other', losing.invite);
  await bid('other', 3, 32);
  now = room.close;
  room.sync();
  const standings = ['friend', 'other', 'inviter'].map((u, i) => ({
    rank: i + 1,
    owner: room.players.get(u).publicKey.toBase58(),
  }));
  room.award(standings, room.pool.close + 30 * 86400);
  room.exampleNote =
    'Three referral credits lifted the winning Pumice bid from 0.9 to 0.975 SOL. A losing credit added another 0.025 SOL to the pool.';
  return room;
}
if (require.main === module)
  example().then((sample) => {
    const port = Number(process.env.KOMODO_AUCTION_PORT || 4207);
    createServer({ sample }).listen(port, '127.0.0.1', () =>
      console.log('Komodo League · http://127.0.0.1:' + port + '/?room=' + sample.id),
    );
  });
module.exports = { example };
