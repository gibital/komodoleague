import { Buffer } from 'buffer';
import { PublicKey, SYSVAR_CLOCK_PUBKEY } from '@solana/web3.js';
import { VAULT_PROGRAM, vaultAddresses } from './vault.ts';
import { decodeVaultEntry, nextVaultStep } from './vaultRecovery.ts';

export const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const SYSVAR_OWNER = new PublicKey('Sysvar1111111111111111111111111111111111111');
const TOURNAMENT_DISCRIMINATOR = Buffer.from('af8b77f273c2395c', 'hex');
type Account = { owner: PublicKey; executable: boolean; data: Uint8Array };
type Reader = { getGenesisHash(): Promise<string>; getMultipleAccountsInfoAndContext(keys: PublicKey[], commitment: 'confirmed'): Promise<{ context: { slot: number }; value: (Account | null)[] }> };
type Allocation = { mint: PublicKey; basisPoints: number };
function u64(data: Uint8Array, offset: number) { let n = 0n; for (let i = 7; i >= 0; i--) n = (n << 8n) | BigInt(data[offset + i]); return n; }
function i64(data: Uint8Array, offset: number) { const n = u64(data, offset); return n >= (1n << 63n) ? n - (1n << 64n) : n; }
export function decodeVaultTournament(account: Account | null, address: PublicKey, owner: PublicKey, id: bigint) {
  const expected = vaultAddresses(owner, id).tournament;
  if (!address.equals(expected)) throw new Error('Unexpected tournament address');
  if (!account) return null;
  if (!account.owner.equals(VAULT_PROGRAM) || account.executable || account.data.length !== 41 || !Buffer.from(account.data.subarray(0, 8)).equals(TOURNAMENT_DISCRIMINATOR)) throw new Error('Invalid tournament account');
  const storedId = u64(account.data, 8), startsAt = i64(account.data, 16), endsAt = i64(account.data, 24), bracket = u64(account.data, 32);
  const idBytes = Buffer.from(Array.from({ length: 8 }, (_, i) => Number((id >> BigInt(8 * i)) & 255n)));
  const bump = PublicKey.findProgramAddressSync([Buffer.from('tournament'), idBytes], VAULT_PROGRAM)[1];
  if (storedId !== id || account.data[40] !== bump || startsAt < 0n || endsAt - startsAt < 28n * 86400n || endsAt - startsAt > 31n * 86400n || ![50n, 100n, 250n, 500n, 1000n, 2500n, 5000n, 10000n].includes(bracket)) throw new Error('Invalid tournament data');
  return { id: storedId, startsAt, endsAt, bracketUsdc: Number(bracket) };
}

// This verifies the advertised cluster and uses one confirmed-bank read; it does
// not make an untrusted RPC honest or replace confirmation after wallet signing.
export async function readVaultInspection(rpc: Reader, owner: PublicKey, id: bigint) {
  if (await rpc.getGenesisHash() !== DEVNET_GENESIS) throw new Error('RPC is not Solana devnet');
  const addresses = vaultAddresses(owner, id);
  const result = await rpc.getMultipleAccountsInfoAndContext([VAULT_PROGRAM, addresses.tournament, addresses.entry, SYSVAR_CLOCK_PUBKEY], 'confirmed');
  if (!Number.isSafeInteger(result.context.slot) || result.context.slot < 0 || result.value.length !== 4) throw new Error('Invalid RPC response');
  const [program, tournamentAccount, entryAccount, clock] = result.value;
  if (!program?.executable) throw new Error('Vault program is not deployed');
  const tournament = decodeVaultTournament(tournamentAccount, addresses.tournament, owner, id);
  if (!tournament) throw new Error('Tournament is not configured');
  if (!clock || !clock.owner.equals(SYSVAR_OWNER) || clock.executable || clock.data.length !== 40) throw new Error('Invalid chain clock');
  const chainTime = i64(clock.data, 32);
  if (chainTime < 0n) throw new Error('Invalid chain clock');
  const entry = decodeVaultEntry(entryAccount, addresses.entry, owner, id);
  if (entry && (entry.startsAt !== tournament.startsAt || entry.endsAt !== tournament.endsAt || entry.bracketUsdc !== tournament.bracketUsdc)) throw new Error('Entry and tournament differ');
  const status = entry?.funded ? (chainTime < tournament.startsAt || chainTime >= tournament.endsAt ? 'withdraw-available' : 'locked') : chainTime >= tournament.startsAt ? (entry ? 'cancel-draft' : 'registration-closed') : entry ? 'draft' : 'not-entered';
  return { slot: result.context.slot, chainTime, tournament, entry, status };
}
export async function readVaultContext(rpc: Reader, owner: PublicKey, id: bigint, bracketUsdc: number, selection: Allocation[]) {
  const inspection = await readVaultInspection(rpc, owner, id);
  if (inspection.tournament.bracketUsdc !== bracketUsdc) throw new Error('Tournament bracket mismatch');
  const recovery = nextVaultStep(owner, id, bracketUsdc, selection, inspection.entry);
  const step = inspection.status === 'not-entered' || inspection.status === 'draft' ? recovery.kind : inspection.status;
  return { ...inspection, recovery, step };
}
