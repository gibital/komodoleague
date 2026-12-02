import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { PublicKey } from '@solana/web3.js';
import { DEVNET_USDC, VAULT_PROGRAM, vaultAddresses } from './vault.ts';
import { decodeVaultEntry, nextVaultStep } from './vaultRecovery.ts';

const owner = new PublicKey(new Uint8Array(32).fill(7)), id = 19n;
const address = vaultAddresses(owner, id).entry;
const other = new PublicKey(new Uint8Array(32).fill(8));
const selection = [{ mint: DEVNET_USDC, basisPoints: 5000 }, { mint: other, basisPoints: 5000 }].sort((a, b) => Buffer.compare(a.mint.toBuffer(), b.mint.toBuffer()));
function account(count, funded = false) {
 const data = Buffer.alloc(3478);
 Buffer.from('3f129871d7f6ddfa', 'hex').copy(data); owner.toBuffer().copy(data, 8);
 data.writeBigUInt64LE(id, 40); data.writeBigInt64LE(1000n, 48); data.writeBigInt64LE(2000n, 56); data.writeBigUInt64LE(100n, 64);
 const idBuffer = Buffer.alloc(8); idBuffer.writeBigUInt64LE(id);
 data[72] = PublicKey.findProgramAddressSync([Buffer.from('entry'), owner.toBuffer(), idBuffer], VAULT_PROGRAM)[1];
 data[73] = funded ? 1 : 0; data.writeUInt32LE(count, 74);
 selection.slice(0, count).forEach((item, i) => { item.mint.toBuffer().copy(data, 78 + i * 34); data.writeUInt16LE(item.basisPoints, 110 + i * 34); });
 return { owner: VAULT_PROGRAM, executable: false, data };
}
test('recovers an exact draft prefix and refuses to resume a different selection', () => {
 assert.equal(nextVaultStep(owner, id, 100, selection, null).kind, 'create-draft');
 const partial = decodeVaultEntry(account(1), address, owner, id);
 const next = nextVaultStep(owner, id, 100, selection, partial);
 assert.equal(next.kind, 'append'); assert.equal(next.allocations.length, 1); assert.equal(next.allocations[0].mint.toBase58(), selection[1].mint.toBase58());
 assert.throws(() => nextVaultStep(owner, id, 100, [{ ...selection[0], basisPoints: 6000 }, { ...selection[1], basisPoints: 4000 }], partial), /does not match/);
 const complete = decodeVaultEntry(account(2), address, owner, id);
 assert.equal(nextVaultStep(owner, id, 100, selection, complete).kind, 'ready-to-deposit');
 const funded = decodeVaultEntry(account(2, true), address, owner, id);
 assert.equal(nextVaultStep(owner, id, 100, selection, funded).kind, 'funded');
});
test('rejects wrong account ownership, discriminator, address and malformed data', () => {
 assert.equal(decodeVaultEntry(null, address, owner, id), null);
 assert.throws(() => decodeVaultEntry(account(1), other, owner, id));
 assert.throws(() => decodeVaultEntry({ ...account(1), owner: other }, address, owner, id));
 const wrong = account(1); wrong.data[0] ^= 1; assert.throws(() => decodeVaultEntry(wrong, address, owner, id));
 const invalid = account(1, true); assert.throws(() => decodeVaultEntry(invalid, address, owner, id));
 const oversized = account(0); oversized.data.writeUInt32LE(101, 74); assert.throws(() => decodeVaultEntry(oversized, address, owner, id));
});
