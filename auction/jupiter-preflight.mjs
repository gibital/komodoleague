// Read-only devnet diagnostic. A valid HTTP quote alone cannot establish that a
// program is deployed or that its accounts exist on this cluster.
import { address, createSolanaRpc } from '@solana/kit';
import seats from './seats.cjs';
import { buildSwap } from './jupiter.cjs';
import { randomBytes } from 'node:crypto';
const rpc = createSolanaRpc('https://api.devnet.solana.com');
if ((await rpc.getGenesisHash().send()) !== 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG')
  throw Error('Devnet required');
const { context, value } = await rpc
  .getAccountInfo(address(String(seats.JUPITER)), {
    commitment: 'confirmed',
    encoding: 'base64',
    dataSlice: { offset: 0, length: 0 },
  })
  .send();
const executable =
  value?.executable === true && value.owner === 'BPFLoaderUpgradeab1e11111111111111111111111';
console.log('Devnet slot', String(context.slot), '· Jupiter v6 executable under loader v3', executable);
const seed = randomBytes(32);
const { seat } = seats.addresses({ toBuffer: () => seed });
let supported = false;
try {
  await buildSwap(
    { signer: seat, seat, input: seats.NATIVE_MINT, output: seats.USDC, amount: 10000000n },
    { transport: fetch, apiKey: process.env.JUPITER_API_KEY },
  );
  supported = true;
} catch (error) {
  console.log('Devnet USDC quote:', error.message);
}
console.log(
  executable && supported
    ? 'Candidate only. Verify the route and simulate on devnet before use.'
    : 'Public execution unavailable. Use the local rehearsal.',
);
if (!executable || !supported) process.exitCode = 1;
