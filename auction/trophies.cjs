// The rehearsal uses the actual Core program in the same isolated VM as the
// auction. No network client sends transactions or signs for a linked wallet.
const { createHash } = require('node:crypto');
const { readFileSync, mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { createRequire } = require('node:module');
const { profiles } = require('./public/egg-profiles.mjs');
const program = 'CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d';
const file = join(__dirname, '../artifacts/mpl-core.so');
const digest = '7e033fd24ce189d9e7dc2600152c6c88ce80d662deeeb7ecc64f0c8437867cf7';
function verified(bytes) {
  if (createHash('sha256').update(bytes).digest('hex') !== digest)
    throw Error('Unexpected Core program. Review the new Devnet binary before updating the pin.');
  return bytes;
}
if (require.main === module) {
  const { execFileSync } = require('node:child_process');
  const { mkdtempSync, rmSync } = require('node:fs');
  const folder = mkdtempSync(join(require('node:os').tmpdir(), 'komodo-core-'));
  try {
    const temp = join(folder, 'core.so');
    execFileSync('solana', ['program', 'dump', '--url', 'devnet', program, temp],
      { env: { ...process.env, NO_DNA: '1' }, timeout: 60000 });
    mkdirSync(join(__dirname, '../artifacts'), { recursive: true });
    writeFileSync(file, verified(readFileSync(temp)));
    console.log('Verified Metaplex Core for LiteSVM');
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

// The board is already ordered by the exact return ratio, then egg number.
// Never sort rounded display percentages or award multiple seats to one wallet.
function qualifiers(room, board) {
  const wallets = new Set(), rows = [];
  for (const entry of board) {
    const owner = room.winners.get(entry.id).player.publicKey.toBase58();
    if (wallets.has(owner)) continue;
    wallets.add(owner);
    rows.push({ ...entry, seatRank: entry.rank, owner, rank: rows.length + 1 });
  }
  return rows;
}

function mintPodium(room) {
  const { pool } = room;
  const local = createRequire(join(__dirname, '../tests/vault/package.json'));
  const { Keypair, PublicKey, TransactionInstruction } = local('@solana/web3.js');
  const render = createRequire(join(__dirname, '../tools/winner-render/package.json'));
  const { createUmi } = render('@metaplex-foundation/umi-bundle-defaults');
  const { createNoopSigner, publicKey } = render('@metaplex-foundation/umi');
  const core = render('@metaplex-foundation/mpl-core');
  const umi = createUmi('http://127.0.0.1:8899').use(core.mplCore());
  const payer = createNoopSigner(publicKey(pool.host.publicKey));
  const bytes = verified(readFileSync(file));
  return pool.atomic(() => {
    pool.vm.addProgram(program, bytes);
    return room.podium.map(row => {
      const asset = Keypair.generate(), address = asset.publicKey.toBase58();
      const uri = '/awards/' + room.id + '/' + row.rank + '.json';
      const name = row.name + ' · Komodo League #' + row.rank;
      const [ix] = core.create(umi, {
        asset: createNoopSigner(publicKey(asset.publicKey)), payer, owner: publicKey(row.owner), name, uri,
      }).getInstructions();
      const signature = pool.send(pool.host, [new TransactionInstruction({
        programId: new PublicKey(ix.programId), data: Buffer.from(ix.data),
        keys: ix.keys.map(k => ({ ...k, pubkey: new PublicKey(k.pubkey) })),
      })], asset);
      const account = pool.vm.getAccount(address);
      if (account.programAddress !== program) throw Error('Incorrect asset program');
      const data = core.deserializeAssetV1({ publicKey: address, owner: program, data: account.data });
      if (data.owner !== row.owner || data.uri !== uri || data.name !== name)
        throw Error('Trophy verification failed');
      return { ...row, nft: { address, uri, signature, name, program } };
    });
  });
}
function metadata(season, row) {
  return {
    name: row.nft.name, symbol: 'KOMODO',
    description: 'Komodo League · Final form after 720 simulated trading hours. Local rehearsal collectible.',
    image: '/awards/' + season + '/' + row.rank + '.png',
    attributes: Object.entries({
      Season: season, Komodo: row.name, Sex: profiles[row.name][0], Place: row.rank,
      'Return (%)': row.returnPpm / 10000, 'Growth (%)': row.growth,
      'Prize (simulated SOL)': row.lamports / 1e9,
    }).map(([trait_type, value]) => ({ trait_type, value })),
    receipt: { network: 'LiteSVM', recipient: row.owner, bidder: row.bidder,
      payout: row.payout, asset: row.nft.address, transaction: row.nft.signature, program },
  };
}
module.exports = { qualifiers, mintPodium, metadata, program };
