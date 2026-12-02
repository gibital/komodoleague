import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { PublicKey, Transaction } from '@solana/web3.js';
import { DEVNET_USDC, VAULT_PROGRAM, prepareVaultAllocations, vaultAddresses, createDraftInstruction, appendAllocationsInstruction, depositInstruction, withdrawInstruction, cancelDraftInstruction, unsignedVaultTransaction } from './vault.ts';

test('prepares a sorted 100-token portfolio in bounded chunks and rejects invalid allocations', () => {
 const mints = Array.from({ length: 99 }, (_, index) => new PublicKey(Uint8Array.from({ length: 32 }, (_, i) => i === 31 ? index + 1 : 0)));
 const chunks = prepareVaultAllocations(10000, [DEVNET_USDC, ...mints].reverse().map(mint => ({ mint, basisPoints: 100 })));
 assert.deepEqual(chunks.map(chunk => chunk.length), [20, 20, 20, 20, 20]);
 const flattened = chunks.flat();
 assert.ok(flattened.every((item, i) => i === 0 || Buffer.compare(flattened[i - 1].mint.toBuffer(), item.mint.toBuffer()) < 0));
 assert.throws(() => prepareVaultAllocations(50, [{ mint: DEVNET_USDC, basisPoints: 9900 }, { mint: DEVNET_USDC, basisPoints: 100 }]));
 assert.throws(() => prepareVaultAllocations(50, [{ mint: mints[0], basisPoints: 10000 }]));
 assert.throws(() => prepareVaultAllocations(50, [{ mint: DEVNET_USDC, basisPoints: 9900 }, { mint: mints[0], basisPoints: 100 }]));
 assert.throws(() => appendAllocationsInstruction(mints[0], 1n, flattened.slice(0, 21)));
});
test('builds devnet vault instructions and an unsigned owner-paid transaction', () => {
 const owner = new PublicKey(Uint8Array.from({ length: 32 }, () => 8));
 const account = new PublicKey(Uint8Array.from({ length: 32 }, () => 9));
 const addresses = vaultAddresses(owner, 7n), draft = createDraftInstruction(owner, 7n);
 assert.equal(draft.programId.toBase58(), VAULT_PROGRAM.toBase58());
 assert.equal(draft.keys[2].pubkey.toBase58(), addresses.entry.toBase58());
 assert.equal(depositInstruction(owner, 7n, account).keys[4].pubkey.toBase58(), addresses.vault.toBase58());
 assert.equal(withdrawInstruction(owner, 7n, account).keys[4].pubkey.toBase58(), account.toBase58());
 assert.equal(cancelDraftInstruction(owner, 7n).keys[1].pubkey.toBase58(), addresses.entry.toBase58());
 const tx = Transaction.from(unsignedVaultTransaction(owner, new PublicKey(Uint8Array.from({ length: 32 }, () => 3)).toBase58(), draft));
 assert.equal(tx.feePayer.toBase58(), owner.toBase58());
 assert.equal(tx.signatures[0].signature, null);
 assert.throws(() => vaultAddresses(owner, -1n));
 assert.throws(() => vaultAddresses(owner, 2n ** 64n));
});
