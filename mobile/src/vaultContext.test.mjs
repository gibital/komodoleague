import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { PublicKey, SYSVAR_CLOCK_PUBKEY } from '@solana/web3.js';
import { DEVNET_USDC, VAULT_PROGRAM, vaultAddresses } from './vault.ts';
import { DEVNET_GENESIS, readVaultContext, decodeVaultTournament } from './vaultContext.ts';

const owner = new PublicKey(new Uint8Array(32).fill(7)), id = 22n, address = vaultAddresses(owner, id).tournament;
const selection = [{ mint: DEVNET_USDC, basisPoints: 10000 }], start = 1000000n, end = start + 30n * 86400n;
const sysvarOwner = new PublicKey('Sysvar1111111111111111111111111111111111111');
function tournament() {
 const data = Buffer.alloc(41), idBytes = Buffer.alloc(8); idBytes.writeBigUInt64LE(id);
 Buffer.from('af8b77f273c2395c', 'hex').copy(data); idBytes.copy(data, 8);
 data.writeBigInt64LE(start, 16); data.writeBigInt64LE(end, 24); data.writeBigUInt64LE(50n, 32);
 data[40] = PublicKey.findProgramAddressSync([Buffer.from('tournament'), idBytes], VAULT_PROGRAM)[1];
 return { owner: VAULT_PROGRAM, executable: false, data };
}
function clock(time) { const data = Buffer.alloc(40); data.writeBigInt64LE(time, 32); return { owner: sysvarOwner, executable: false, data }; }
function entry(funded) {
 const data = Buffer.alloc(3478), idBytes = Buffer.alloc(8); idBytes.writeBigUInt64LE(id);
 Buffer.from('3f129871d7f6ddfa', 'hex').copy(data); owner.toBuffer().copy(data, 8); idBytes.copy(data, 40);
 data.writeBigInt64LE(start, 48); data.writeBigInt64LE(end, 56); data.writeBigUInt64LE(50n, 64);
 data[72] = PublicKey.findProgramAddressSync([Buffer.from('entry'), owner.toBuffer(), idBytes], VAULT_PROGRAM)[1];
 data[73] = funded ? 1 : 0; data.writeUInt32LE(1, 74); DEVNET_USDC.toBuffer().copy(data, 78); data.writeUInt16LE(10000, 110);
 return { owner: VAULT_PROGRAM, executable: false, data };
}
function rpc(time = start - 1n) {
 return { getGenesisHash: async () => DEVNET_GENESIS, getMultipleAccountsInfoAndContext: async (keys, commitment) => {
  assert.equal(commitment, 'confirmed'); assert.equal(keys[3].toBase58(), SYSVAR_CLOCK_PUBKEY.toBase58());
  return { context: { slot: 77 }, value: [{ executable: true }, tournament(), null, clock(time)] };
 } };
}
test('uses one confirmed read and chain time to select a draft action', async () => {
 const context = await readVaultContext(rpc(), owner, id, 50, selection);
 assert.equal(context.slot, 77); assert.equal(context.chainTime, start - 1n); assert.equal(context.step, 'create-draft');
 assert.equal((await readVaultContext(rpc(start), owner, id, 50, selection)).step, 'registration-closed');
 await assert.rejects(readVaultContext(rpc(), owner, id, 100, selection), /bracket mismatch/);
});
test('uses chain time for cancellation, lock and withdrawal boundaries', async () => {
 const withEntry = (time, funded) => ({ ...rpc(time), getMultipleAccountsInfoAndContext: async () => ({ context: { slot: 77 }, value: [{ executable: true }, tournament(), entry(funded), clock(time)] }) });
 assert.equal((await readVaultContext(withEntry(start, false), owner, id, 50, selection)).step, 'cancel-draft');
 assert.equal((await readVaultContext(withEntry(start - 1n, true), owner, id, 50, selection)).step, 'withdraw-available');
 assert.equal((await readVaultContext(withEntry(start, true), owner, id, 50, selection)).step, 'locked');
 assert.equal((await readVaultContext(withEntry(end - 1n, true), owner, id, 50, selection)).step, 'locked');
 assert.equal((await readVaultContext(withEntry(end, true), owner, id, 50, selection)).step, 'withdraw-available');
});
test('fails closed on wrong network, missing program, or tampered tournament and clock', async () => {
 await assert.rejects(readVaultContext({ ...rpc(), getGenesisHash: async () => 'wrong' }, owner, id, 50, selection), /not Solana devnet/);
 const missing = { ...rpc(), getMultipleAccountsInfoAndContext: async () => ({ context: { slot: 1 }, value: [null, tournament(), null, clock(start)] }) };
 await assert.rejects(readVaultContext(missing, owner, id, 50, selection), /not deployed/);
 const tampered = tournament(); tampered.data[0] ^= 1;
 assert.throws(() => decodeVaultTournament(tampered, address, owner, id), /Invalid tournament/);
 const badClock = { ...rpc(), getMultipleAccountsInfoAndContext: async () => ({ context: { slot: 1 }, value: [{ executable: true }, tournament(), null, { ...clock(start), owner }] }) };
 await assert.rejects(readVaultContext(badClock, owner, id, 50, selection), /chain clock/);
});
