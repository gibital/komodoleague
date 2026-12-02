import { Buffer } from 'buffer';
import { PublicKey } from '@solana/web3.js';
import { DEVNET_USDC, VAULT_PROGRAM, prepareVaultAllocations, vaultAddresses } from './vault.ts';

type Allocation = { mint: PublicKey; basisPoints: number };
export type VaultEntry = { owner: PublicKey; tournamentId: bigint; startsAt: bigint; endsAt: bigint; bracketUsdc: number; funded: boolean; allocations: Allocation[] };
type Account = { owner: PublicKey; executable: boolean; data: Uint8Array };
const ENTRY_SIZE = 3478;
const ENTRY_DISCRIMINATOR = Buffer.from('3f129871d7f6ddfa', 'hex');
const BRACKETS = [50, 100, 250, 500, 1000, 2500, 5000, 10000];
function u64(data: Buffer, offset: number) {
  let result = 0n;
  for (let i = 7; i >= 0; i--) result = (result << 8n) | BigInt(data[offset + i]);
  return result;
}
function i64(data: Buffer, offset: number) {
  const value = u64(data, offset);
  return value >= (1n << 63n) ? value - (1n << 64n) : value;
}
// Caller must fetch this exact PDA from its chosen devnet RPC and wait for confirmation.
export function decodeVaultEntry(account: Account | null, address: PublicKey, owner: PublicKey, tournamentId: bigint): VaultEntry | null {
  const expected = vaultAddresses(owner, tournamentId);
  if (!address.equals(expected.entry)) throw new Error('Unexpected entry address');
  if (account === null) return null;
  if (!account.owner.equals(VAULT_PROGRAM) || account.executable || account.data.length !== ENTRY_SIZE) throw new Error('Invalid entry account');
  const data = Buffer.from(account.data);
  if (!Buffer.from(data.subarray(0, 8)).equals(ENTRY_DISCRIMINATOR)) throw new Error('Invalid entry discriminator');
  const storedOwner = new PublicKey(data.subarray(8, 40));
  const storedId = u64(data, 40), startsAt = i64(data, 48), endsAt = i64(data, 56), bracket = u64(data, 64);
  const [, expectedBump] = PublicKey.findProgramAddressSync([Buffer.from('entry'), owner.toBuffer(), Buffer.from(Array.from({ length: 8 }, (_, i) => Number((tournamentId >> BigInt(i * 8)) & 255n)) )], VAULT_PROGRAM);
  const flag = data[73], count = data.readUInt32LE(74);
  if (!storedOwner.equals(owner) || storedId !== tournamentId || data[72] !== expectedBump || (flag !== 0 && flag !== 1) || count > 100 || startsAt < 0n || endsAt <= startsAt || !BRACKETS.includes(Number(bracket))) throw new Error('Invalid entry data');
  const bracketUsdc = Number(bracket), allocations: Allocation[] = [];
  let total = 0;
  for (let index = 0; index < count; index++) {
    const offset = 78 + index * 34, mint = new PublicKey(data.subarray(offset, offset + 32)), basisPoints = data.readUInt16LE(offset + 32);
    if (mint.equals(PublicKey.default) || (index > 0 && Buffer.compare(allocations[index - 1].mint.toBuffer(), mint.toBuffer()) >= 0) || basisPoints < 1 || basisPoints > 10000 || bracketUsdc * basisPoints < Math.max(100, bracketUsdc) * 100) throw new Error('Invalid stored allocation');
    total += basisPoints;
    if (total > 10000) throw new Error('Invalid stored allocation');
    allocations.push({ mint, basisPoints });
  }
  if (flag === 1 && (total !== 10000 || !allocations.some(item => item.mint.equals(DEVNET_USDC)))) throw new Error('Invalid funded entry');
  return { owner: storedOwner, tournamentId: storedId, startsAt, endsAt, bracketUsdc, funded: flag === 1, allocations };
}

// Always compare the on-chain prefix to the user's full selection before resuming.
export function nextVaultStep(owner: PublicKey, tournamentId: bigint, bracketUsdc: number, selection: Allocation[], entry: VaultEntry | null) {
  const sorted = prepareVaultAllocations(bracketUsdc, selection).flat();
  if (!entry) return { kind: 'create-draft' as const };
  if (!entry.owner.equals(owner) || entry.tournamentId !== tournamentId || entry.bracketUsdc !== bracketUsdc || entry.allocations.length > sorted.length || entry.allocations.some((item, index) => !item.mint.equals(sorted[index].mint) || item.basisPoints !== sorted[index].basisPoints)) throw new Error('Existing draft does not match selection');
  if (entry.funded) {
    if (entry.allocations.length !== sorted.length) throw new Error('Funded entry does not match selection');
    return { kind: 'funded' as const };
  }
  if (entry.allocations.length === sorted.length) return { kind: 'ready-to-deposit' as const };
  return { kind: 'append' as const, allocations: sorted.slice(entry.allocations.length, entry.allocations.length + 20) };
}
