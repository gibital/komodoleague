import { Buffer } from 'buffer';
import { PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY, Transaction, TransactionInstruction } from '@solana/web3.js';

// Experimental devnet program only. It is not deployed or connected to paper entries.
export const VAULT_PROGRAM = new PublicKey('8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS');
export const DEVNET_USDC = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
const TOKEN_PROGRAM = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const discriminators = { draft: 'a3146010b0264e5f', append: 'a552c07c4efccb3a', cancel: 'eac15c4f1dcebcaf', deposit: 'f223c68952e1f2b6', withdraw: 'b712469c946da122' } as const;
type Allocation = { mint: PublicKey; basisPoints: number };
const meta = (pubkey: PublicKey, isSigner: boolean, isWritable: boolean) => ({ pubkey, isSigner, isWritable });
function tournamentBytes(id: bigint) {
  if (typeof id !== 'bigint' || id < 0n || id > 0xffffffffffffffffn) throw new Error('Invalid tournament ID');
  const bytes = Buffer.alloc(8);
  for (let i = 0; i < 8; i++) bytes[i] = Number((id >> BigInt(i * 8)) & 255n);
  return bytes;
}
export function vaultAddresses(owner: PublicKey, id: bigint) {
  const idBytes = tournamentBytes(id);
  const [tournament] = PublicKey.findProgramAddressSync([Buffer.from('tournament'), idBytes], VAULT_PROGRAM);
  const [entry] = PublicKey.findProgramAddressSync([Buffer.from('entry'), owner.toBuffer(), idBytes], VAULT_PROGRAM);
  const [vault] = PublicKey.findProgramAddressSync([Buffer.from('vault'), entry.toBuffer()], VAULT_PROGRAM);
  return { tournament, entry, vault };
}
export function prepareVaultAllocations(bracketUsdc: number, allocations: Allocation[]): Allocation[][] {
  if (![50, 100, 250, 500, 1000, 2500, 5000, 10000].includes(bracketUsdc) || !Array.isArray(allocations) || allocations.length < 1 || allocations.length > 100) throw new Error('Invalid allocation');
  const sorted = [...allocations].sort((a, b) => Buffer.compare(a.mint.toBuffer(), b.mint.toBuffer()));
  let total = 0;
  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    if (item.mint.equals(PublicKey.default) || (i > 0 && sorted[i - 1].mint.equals(item.mint)) || !Number.isSafeInteger(item.basisPoints) || item.basisPoints < 1 || item.basisPoints > 10000 || bracketUsdc * item.basisPoints < Math.max(100, bracketUsdc) * 100) throw new Error('Invalid allocation');
    total += item.basisPoints;
  }
  if (total !== 10000 || !sorted.some(item => item.mint.equals(DEVNET_USDC))) throw new Error('Allocation must include devnet USDC and total 100%');
  return Array.from({ length: Math.ceil(sorted.length / 20) }, (_, index) => sorted.slice(index * 20, index * 20 + 20));
}
export function createDraftInstruction(owner: PublicKey, id: bigint) {
  const { tournament, entry } = vaultAddresses(owner, id);
  return new TransactionInstruction({ programId: VAULT_PROGRAM, keys: [meta(owner, true, true), meta(tournament, false, false), meta(entry, false, true), meta(SystemProgram.programId, false, false)], data: Buffer.concat([Buffer.from(discriminators.draft, 'hex'), tournamentBytes(id)]) });
}
export function appendAllocationsInstruction(owner: PublicKey, id: bigint, chunk: Allocation[]) {
  if (!Array.isArray(chunk) || chunk.length < 1 || chunk.length > 20) throw new Error('Allocation chunk must contain 1–20 tokens');
  const data = Buffer.alloc(4 + chunk.length * 34); data.writeUInt32LE(chunk.length, 0);
  chunk.forEach((item, index) => {
    if (!Number.isInteger(item.basisPoints) || item.basisPoints < 1 || item.basisPoints > 10000 || (index > 0 && Buffer.compare(chunk[index - 1].mint.toBuffer(), item.mint.toBuffer()) >= 0)) throw new Error('Invalid allocation chunk');
    item.mint.toBuffer().copy(data, 4 + index * 34); data.writeUInt16LE(item.basisPoints, 36 + index * 34);
  });
  return new TransactionInstruction({ programId: VAULT_PROGRAM, keys: [meta(owner, true, false), meta(vaultAddresses(owner, id).entry, false, true)], data: Buffer.concat([Buffer.from(discriminators.append, 'hex'), data]) });
}
export function cancelDraftInstruction(owner: PublicKey, id: bigint) {
  return new TransactionInstruction({ programId: VAULT_PROGRAM, keys: [meta(owner, true, true), meta(vaultAddresses(owner, id).entry, false, true)], data: Buffer.from(discriminators.cancel, 'hex') });
}
export function depositInstruction(owner: PublicKey, id: bigint, source: PublicKey) {
  const { entry, vault } = vaultAddresses(owner, id);
  return new TransactionInstruction({ programId: VAULT_PROGRAM, keys: [meta(owner, true, true), meta(DEVNET_USDC, false, false), meta(source, false, true), meta(entry, false, true), meta(vault, false, true), meta(TOKEN_PROGRAM, false, false), meta(SystemProgram.programId, false, false), meta(SYSVAR_RENT_PUBKEY, false, false)], data: Buffer.from(discriminators.deposit, 'hex') });
}
export function withdrawInstruction(owner: PublicKey, id: bigint, destination: PublicKey) {
  const { entry, vault } = vaultAddresses(owner, id);
  return new TransactionInstruction({ programId: VAULT_PROGRAM, keys: [meta(owner, true, true), meta(DEVNET_USDC, false, false), meta(entry, false, true), meta(vault, false, true), meta(destination, false, true), meta(TOKEN_PROGRAM, false, false)], data: Buffer.from(discriminators.withdraw, 'hex') });
}
export function unsignedVaultTransaction(owner: PublicKey, recentBlockhash: string, instruction: TransactionInstruction): Uint8Array {
  const transaction = new Transaction({ feePayer: owner, recentBlockhash }).add(instruction);
  return transaction.serialize({ requireAllSignatures: false, verifySignatures: false });
}
