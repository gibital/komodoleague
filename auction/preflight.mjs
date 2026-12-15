import { createSolanaRpc } from '@solana/kit';
import { payer, program, operator } from './config.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const binary = readFileSync(
  new URL('../programs/komodo-auction/target/deploy/komodo_auction.so', import.meta.url),
);
const rpc = createSolanaRpc('https://api.devnet.solana.com');
if ((await rpc.getGenesisHash().send()) !== 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG')
  throw Error('Devnet required');
const {
  context,
  value: [account, existing],
} = await rpc
  .getMultipleAccounts([payer, program], {
    commitment: 'confirmed',
    encoding: 'base64',
    dataSlice: { offset: 0, length: 0 },
  })
  .send();
if (existing) throw Error('Program address occupied. Verify deployment before continuing.');
if (
  account &&
  (account.owner !== '11111111111111111111111111111111' || account.space !== 0n || account.executable)
)
  throw Error('Expected a standard system wallet');
const [buffer, data, executable] = await Promise.all(
  [binary.length + 37, binary.length + 45, 36].map((n) =>
    rpc.getMinimumBalanceForRentExemption(BigInt(n)).send(),
  ),
);
// Loader v3 drains the upload buffer to the payer before funding program data.
const rent = (buffer > data ? buffer : data) + executable;
const balance = account?.lamports ?? 0n;
console.log({
  cluster: 'devnet',
  slot: context.slot,
  payer,
  operator,
  program,
  bytes: binary.length,
  sha256: createHash('sha256').update(binary).digest('hex'),
  balance,
  rent,
  remainingBeforeFees: balance - rent,
});
console.log(
  'Lamports. Estimate assumes loader v3, no growth allowance and one payer. Fees excluded. Read only.',
);
