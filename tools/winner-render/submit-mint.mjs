import { prepareCoreMint } from './prepare-mint.mjs';
import { verifyUploadedWinner } from './verify-upload.mjs';
import { inspectReservedAsset } from './reconcile-mint.mjs';

const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
async function requireDevnet(umi) { if (await umi.rpc.getGenesisHash() !== DEVNET_GENESIS) throw new Error('RPC is not Solana devnet'); }
function verifySigned(umi, transaction, reservation) {
  const { message, signatures, serializedMessage } = transaction;
  const required = message.header.numRequiredSignatures;
  if (required < 2 || signatures.length !== required || message.accounts[0] !== umi.payer.publicKey || !message.accounts.slice(0, required).includes(reservation.assetAddress) || message.instructions.length !== 1 || message.accounts[message.instructions[0].programIndex] !== 'CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d') throw new Error('Unexpected signed transaction');
  for (let i = 0; i < required; i++) if (signatures[i].length !== 64 || !umi.eddsa.verify(serializedMessage, signatures[i], message.accounts[i])) throw new Error('Transaction signature is invalid');
}

// Internal operator workflow. Persists a single signed transaction before any
// broadcast; it never replaces an expired or uncertain attempt automatically.
export async function stageSignedMint(args, { allowedOrigins, fetchImpl = fetch }) {
  const { reservation, instruction } = prepareCoreMint(args);
  const prior = args.reservations.getAttempt(reservation.tournamentId, reservation.entryId);
  if (prior) return { reservation, attempt: prior };
  await requireDevnet(args.umi);
  await verifyUploadedWinner({ reservation, allowedOrigins, fetchImpl });
  const existing = await inspectReservedAsset(args.umi, reservation);
  if (existing.status !== 'not-found') throw new Error('Reserved asset already exists or differs');
  const block = await args.umi.rpc.getLatestBlockhash({ commitment: 'finalized' });
  const transaction = await instruction.setBlockhash(block).buildAndSign(args.umi);
  verifySigned(args.umi, transaction, reservation);
  if (transaction.message.blockhash !== block.blockhash) throw new Error('Unexpected transaction blockhash');
  const attempt = args.reservations.recordAttempt({ tournamentId: reservation.tournamentId, entryId: reservation.entryId, signature: Buffer.from(transaction.signatures[0]), transactionBytes: Buffer.from(args.umi.transactions.serialize(transaction)), blockhash: block.blockhash, lastValidBlockHeight: block.lastValidBlockHeight, nowMs: args.nowMs });
  return { reservation, attempt };
}

// Explicitly re-broadcasts only the exact persisted bytes; a thrown RPC error
// leaves the attempt in place and says nothing about whether it landed.
export async function broadcastRecordedMint({ umi, reservations, tournamentId, entryId, allowedOrigins, fetchImpl = fetch }) {
  const reservation = reservations.get(tournamentId, entryId), attempt = reservations.getAttempt(tournamentId, entryId);
  if (!reservation || !attempt) throw new Error('Signed mint attempt missing');
  await requireDevnet(umi);
  await verifyUploadedWinner({ reservation, allowedOrigins, fetchImpl });
  const transaction = umi.transactions.deserialize(attempt.transactionBytes);
  verifySigned(umi, transaction, reservation);
  if (transaction.message.blockhash !== attempt.blockhash || !Buffer.from(transaction.signatures[0]).equals(attempt.signature)) throw new Error('Recorded transaction does not match attempt');
  const signature = await umi.rpc.sendTransaction(transaction, { skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 0 });
  if (!Buffer.from(signature).equals(attempt.signature)) throw new Error('RPC returned an unexpected transaction signature');
  return { status: 'submitted', signature: attempt.signature };
}

export async function inspectRecordedMint({ umi, reservations, tournamentId, entryId }) {
  const reservation = reservations.get(tournamentId, entryId), attempt = reservations.getAttempt(tournamentId, entryId);
  if (!reservation || !attempt) throw new Error('Signed mint attempt missing');
  await requireDevnet(umi);
  const [status] = await umi.rpc.getSignatureStatuses([attempt.signature], { searchTransactionHistory: true });
  if (!status) return { status: 'unknown' };
  if (status.error !== null) return { status: 'failed' };
  if (status.commitment !== 'finalized') return { status: 'pending' };
  const asset = await inspectReservedAsset(umi, reservation);
  return { status: asset.status === 'matched' ? 'finalized' : 'unresolved', asset };
}
