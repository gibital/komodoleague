import { createHash, createHmac } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { create } from '@metaplex-foundation/mpl-core';
import { createSignerFromKeypair, publicKey } from '@metaplex-foundation/umi';
import { makeMetadata } from './metadata.mjs';

// Builds and reserves an instruction; it does not upload, sign or submit it.
// Keep the 32-byte master secret stable, private and backed up across retries.
export function prepareCoreMint({ umi, reservations, tournamentId, entryId, render, png, metadataBytes, metadataUri, masterSecret, nowMs }) {
  if (!Buffer.isBuffer(masterSecret) || masterSecret.length !== 32 || !Buffer.isBuffer(metadataBytes) || metadataBytes.length > 100000) throw new Error('Invalid mint preparation inputs');
  const artifact = reservations.winnerArtifacts.get(tournamentId)?.artifacts.find(item => item.entryId === entryId);
  if (!artifact) throw new Error('Frozen winner not found');
  let metadata;
  try { metadata = JSON.parse(metadataBytes.toString('utf8')); } catch { throw new Error('Invalid metadata JSON'); }
  const expected = makeMetadata(artifact, render, png, metadata.image);
  if (!isDeepStrictEqual(metadata, expected)) throw new Error('Metadata does not match winner and render');
  const seed = createHmac('sha256', masterSecret).update(JSON.stringify(['komodo-devnet-paper-winner-v1', tournamentId, entryId])).digest();
  const asset = createSignerFromKeypair(umi, umi.eddsa.createKeypairFromSeed(seed));
  const instruction = create(umi, { asset, owner: publicKey(artifact.wallet), name: metadata.name, uri: metadataUri });
  const reservation = reservations.reserve({ tournamentId, entryId, assetAddress: asset.publicKey, metadataUri, metadataSha256: createHash('sha256').update(metadataBytes).digest('hex'), imageSha256: render.imageSha256, nowMs });
  return { reservation, instruction };
}
