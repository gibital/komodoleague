import { address, createSolanaRpc } from '@solana/kit';
import { payer, program, operator } from './config.mjs';
import seats from './seats.cjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const programs = [
  { name: 'auction', id: program },
  { name: 'vault', id: address(String(seats.VAULT)) },
];
const rpc = createSolanaRpc('https://api.devnet.solana.com');
if ((await rpc.getGenesisHash().send()) !== 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG')
  throw Error('Devnet required');
const {
  context,
  value: [wallet, simulationWallet, ...existing],
} = await rpc
  .getMultipleAccounts([operator, payer, ...programs.map(p => p.id)], {
    commitment: 'confirmed',
    encoding: 'base64',
    dataSlice: { offset: 0, length: 0 },
  })
  .send();
for (const [i, account] of existing.entries()) {
  if (account) throw Error(programs[i].name + ' address occupied. Verify deployment before continuing.');
}
for (const account of [wallet, simulationWallet]) {
  if (account &&
      (account.owner !== '11111111111111111111111111111111' || account.space !== 0n || account.executable))
    throw Error('Expected a standard system wallet');
}
const reserve = n => rpc.getMinimumBalanceForRentExemption(BigInt(n)).send();
const executable = await reserve(36);
let total = 0n;
for (const { name, id } of programs) {
  const binary = readFileSync(
    new URL(`../programs/komodo-${name}/target/deploy/komodo_${name}.so`, import.meta.url),
  );
  // Loader v3 drains the smaller upload buffer before funding program data.
  const rent = executable + await reserve(binary.length + 45);
  total += rent;
  console.log({
    name, id, bytes: binary.length,
    sha256: createHash('sha256').update(binary).digest('hex'),
    rent,
  });
}
const balance = wallet?.lamports ?? 0n;
console.log({
  cluster: 'devnet',
  slot: context.slot,
  operator,
  balance,
  simulationPayer: payer,
  simulationBalance: simulationWallet?.lamports ?? 0n,
  total,
  remainingBeforeFees: balance - total,
});
console.log(
  'Lamports. Assumes loader v3, no growth allowance and operator funding. Fees excluded. Read only.',
);
