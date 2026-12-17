import { devnetRpc } from './devnet-rpc.mjs';
import { address, getProgramDerivedAddress, getAddressEncoder, getAddressDecoder } from '@solana/kit';
import { payer, program, operator } from './config.mjs';
import seats from './seats.cjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const programs = [
  { name: 'auction', id: program },
  { name: 'vault', id: address(String(seats.VAULT)) },
];
const rpc = devnetRpc();
if ((await rpc.getGenesisHash().send()) !== 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG')
  throw Error('Devnet required');
const {
  context,
  value: [wallet, simulationWallet, ...existing],
} = await rpc
  .getMultipleAccounts([operator, payer, ...programs.map(p => p.id)], {
    commitment: 'confirmed',
    encoding: 'base64',
  })
  .send();
const loader = address('BPFLoaderUpgradeab1e11111111111111111111111');
async function verifyDeployment(id, account, binary) {
  const ptr = Buffer.from(account.data[0], 'base64');
  const [dataAddress] = await getProgramDerivedAddress({
    programAddress: loader, seeds: [getAddressEncoder().encode(id)],
  });
  if (account.owner !== loader || !account.executable || ptr.length !== 36 ||
      ptr.readUInt32LE() !== 2 || getAddressDecoder().decode(ptr.subarray(4)) !== dataAddress)
    throw Error('Unexpected program account ' + id);
  const { value } = await rpc.getAccountInfo(dataAddress, {
    encoding: 'base64', commitment: 'confirmed', minContextSlot: context.slot,
  }).send();
  if (!value || value.owner !== loader || value.executable) throw Error('Invalid program data ' + id);
  const bytes = Buffer.from(value.data[0], 'base64');
  if (bytes.length < 45 || bytes.readUInt32LE() !== 3 || bytes[12] !== 1 ||
      getAddressDecoder().decode(bytes.subarray(13, 45)) !== operator)
    throw Error('Unexpected upgrade authority ' + id);
  if (!bytes.subarray(45, 45 + binary.length).equals(binary) ||
      bytes.subarray(45 + binary.length).some(byte => byte !== 0))
    throw Error('Deployed program differs from local binary ' + id);
}
for (const account of [wallet, simulationWallet]) {
  if (account &&
      (account.owner !== '11111111111111111111111111111111' || account.space !== 0n || account.executable))
    throw Error('Expected a standard system wallet');
}
const reserve = n => rpc.getMinimumBalanceForRentExemption(BigInt(n)).send();
const executable = await reserve(36);
let total = 0n;
for (const [i, { name, id }] of programs.entries()) {
  const binary = readFileSync(
    new URL(`../programs/komodo-${name}/target/deploy/komodo_${name}.so`, import.meta.url),
  );
  // The loader program and the ELF's sBPF instruction set are separate.
  if (binary.length < 64 || binary.readUInt32BE(0) !== 0x7f454c46 ||
      binary[4] !== 2 || binary[5] !== 1 || binary.readUInt32LE(48) !== 3)
    throw Error(name + ' must be an sBPF v3 build. Run npm --prefix auction run build.');
  if (existing[i]) await verifyDeployment(id, existing[i], binary);
  const rent = existing[i] ? 0n : executable + await reserve(binary.length + 45);
  total += rent;
  console.log({
    name, id, sbpf: 'v3', bytes: binary.length,
    sha256: createHash('sha256').update(binary).digest('hex'),
    status: existing[i] ? 'verified binary and upgrade authority' : 'undeployed',
    additionalRent: rent,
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
