import { deserializeAssetV1 } from '@metaplex-foundation/mpl-core';
import { publicKey } from '@metaplex-foundation/umi';

const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const CORE_PROGRAM = 'CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d';

// A finalized read is evidence of current account state, not proof that an
// absent account was never minted. Never use 'not-found' as permission to remint.
export async function inspectReservedAsset(umi, reservation) {
  if (!reservation || reservation.status !== 'prepared' || reservation.mode !== 'paper') throw new Error('Invalid mint reservation');
  if (await umi.rpc.getGenesisHash() !== DEVNET_GENESIS) throw new Error('RPC is not Solana devnet');
  const address = publicKey(reservation.assetAddress);
  const account = await umi.rpc.getAccount(address, { commitment: 'finalized' });
  if (!account.exists) return { status: 'not-found', assetAddress: reservation.assetAddress };
  if (account.publicKey !== address || account.owner !== CORE_PROGRAM || account.executable || !account.data || account.data.length > 100000) throw new Error('Unexpected asset account');
  let asset;
  try { asset = deserializeAssetV1(account); } catch { throw new Error('Invalid Core asset'); }
  if (asset.owner !== reservation.recipient || asset.name !== `Komodo #${reservation.rank}` || asset.uri !== reservation.metadataUri) return { status: 'mismatch', assetAddress: reservation.assetAddress };
  return { status: 'matched', assetAddress: reservation.assetAddress, recipient: asset.owner, name: asset.name, metadataUri: asset.uri };
}
