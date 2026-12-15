// Replay one captured Solana devnet pool. Never load arbitrary programs
// into a rehearsal, even when the binary path comes from the environment.
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { PublicKey } = require('node:module').createRequire(
  require('node:path').join(__dirname, '../tests/vault/package.json'),
)('@solana/web3.js');
const seats = require('./seats.cjs');
const fixture = require('../tests/vault/fixtures/raydium-devnet-pool.json');
const [pool, config, poolInput, poolOutput, input, output, observation] = fixture.items.map(
  (x) => new PublicKey(x.address),
);
const program = new PublicKey(fixture.items[0].owner);
const authority = PublicKey.findProgramAddressSync(
  [Buffer.from('vault_and_lp_mint_auth_seed')],
  program,
)[0];
const route = { program, authority, pool, config, poolInput, poolOutput, input, output, observation };
function installMarket(vm, file) {
  const bytes = readFileSync(file);
  if (
    createHash('sha256').update(bytes).digest('hex') !==
    'e8349f705d73c8991c9478c97a6184b2c61c8123913148812c03eb88c0bee3e3'
  )
    throw Error('Unexpected Raydium build');
  vm.addProgram(program.toString(), bytes);
  seats.loadFixture(
    vm,
    fixture.items.filter((_, i) => i !== 4 && i !== 5),
  );
}
module.exports = { installMarket, route, captureTime: fixture.capturedUnixSeconds };

// Quote by simulating the exact program in the isolated VM. The server keeps
// the order until confirmation so the UI cannot substitute a lower minimum.
function quote(pool, bid, side, amount) {
  const seat = seats.inspect(pool, pool.address(bid.player, bid.id));
  const index = side === 'SOL' ? 0 : 1;
  if (amount <= 0n || amount > seat.positions[index].units) throw Error('Invalid amount');
  const path =
    index === 0
      ? route
      : { ...route, input: output, output: input, poolInput: poolOutput, poolOutput: poolInput };
  const destination = index === 0 ? seat.usdc : seat.native;
  const instruction = (minimum) => seats.swap(bid.player.publicKey, seat.seat, path, amount, minimum);
  const post = pool
    .simulate(bid.player, [instruction(1n)])
    .find((account) => account.address === destination.toString());
  const received =
    Buffer.from(post.data).readBigUInt64LE(64) - pool.data(destination).readBigUInt64LE(64);
  const minimum = received - received / 100n;
  return { instruction: instruction(minimum), received, minimum };
}
module.exports.quote = quote;
