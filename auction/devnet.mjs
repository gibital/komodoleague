// Read-only. Never signs or submits, even if an operator key exists locally.
import {
  address,
  createSolanaRpc,
  createTransactionMessage,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstruction,
  compileTransaction,
  getBase64EncodedWireTransaction,
} from '@solana/kit';
import { prove, verifier, blank } from './proof.cjs';
import { readFileSync } from 'node:fs';
import { proveLock } from './public/seal.mjs';
import { payer } from './config.mjs';
import { Pool } from './chain.cjs';
const rpc = createSolanaRpc('https://api.devnet.solana.com');
if ((await rpc.getGenesisHash().send()) !== 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG')
  throw Error('Devnet required');

const { value: block } = await rpc.getLatestBlockhash().send();
const { value: balance } = await rpc.getBalance(payer).send();
console.log('Devnet · simulation fee payer', payer, Number(balance) / 1e9, 'test SOL');
const { reader, secret } = prove({ op: 'key' });
const wasm = new WebAssembly.Module(
  readFileSync(new URL('./prover/target/wasm32-wasip1/release/komodo-proof.wasm', import.meta.url)),
);
const { range, validity, cipher } = await proveLock(
  { op: 'lock', season: blank, owner: reader, id: 0, order: 0, reader, free: 45, delta: 35, mask: blank },
  wasm,
);
// Only synthetic, disposable inputs. Simulate the actual aggregate statement
// produced from the compiled auction's ciphertext as well as a single lock.
const pool = new Pool(172800, 172860);
for (const n of [35, 10, 7]) {
  const u = pool.player();
  pool.fund(u, 73);
  pool.bid(u, 0, n);
}
pool.time(86400);
const aggregate = pool.opening(null);
if (aggregate.ticks !== 52 || pool.snapshot() !== 52) throw Error('Local aggregate mismatch');
const { proof } = prove({ op: 'open', secret, cipher, ticks: 35 });
for (const [name, kind, hex] of [
  ['range', 6, range],
  ['encrypted lock', 9, validity],
  ['opening', 1, proof],
  ['aggregate of three locks', 1, aggregate.proof],
  ['corrupted proof', 6, range],
]) {
  const data = Buffer.concat([Buffer.of(kind), Buffer.from(hex, 'hex')]);
  if (name === 'corrupted proof') data[data.length - 1] ^= 1;
  const tx = compileTransaction(
    pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayer(payer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(block, m),
      (m) => appendTransactionMessageInstruction({ programAddress: address(verifier), data }, m),
    ),
  );
  const { context, value } = await rpc
    .simulateTransaction(getBase64EncodedWireTransaction(tx), {
      encoding: 'base64',
      sigVerify: false,
      commitment: 'confirmed',
      replaceRecentBlockhash: true,
    })
    .send();
  const rejected = value.err !== null;
  console.log(name, context.slot, rejected ? 'rejected' : 'accepted', value.unitsConsumed);
  if (
    rejected !== (name === 'corrupted proof') ||
    (rejected && !value.logs.some((x) => x.includes(verifier)))
  ) {
    console.log(value.err, value.logs);
    process.exitCode = 1;
  }
}
