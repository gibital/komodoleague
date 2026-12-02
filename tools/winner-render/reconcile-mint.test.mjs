import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { getAssetV1AccountDataSerializer } from '@metaplex-foundation/mpl-core/dist/src/generated/types/assetV1AccountData.js';
import { none, publicKey, sol } from '@metaplex-foundation/umi';
import { inspectReservedAsset } from './reconcile-mint.mjs';

const devnet = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const core = 'CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d';
const reservation = { status: 'prepared', mode: 'paper', assetAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', recipient: 'So11111111111111111111111111111111111111112', rank: 1, metadataUri: 'https://example.com/winner.json' };
function account(changes = {}) {
 const data = getAssetV1AccountDataSerializer().serialize({ key: 1, owner: publicKey(changes.recipient || reservation.recipient), updateAuthority: { __kind: 'None' }, name: changes.name || 'Komodo #1', uri: changes.uri || reservation.metadataUri, seq: none() });
 return { exists: true, publicKey: publicKey(reservation.assetAddress), owner: publicKey(core), executable: false, lamports: sol(1), data, ...changes.account };
}
function client(value, genesis = devnet) {
 return { rpc: { getGenesisHash: async () => genesis, getAccount: async (address, options) => { assert.equal(address, reservation.assetAddress); assert.equal(options.commitment, 'finalized'); return value; } } };
}
test('checks a finalized Core account against the reserved owner, name and URI', async () => {
 assert.equal((await inspectReservedAsset(client(account()), reservation)).status, 'matched');
 assert.equal((await inspectReservedAsset(client(account({ uri: 'https://example.com/other.json' })), reservation)).status, 'mismatch');
 assert.equal((await inspectReservedAsset(client(account({ recipient: reservation.assetAddress })), reservation)).status, 'mismatch');
 assert.equal((await inspectReservedAsset(client({ exists: false, publicKey: reservation.assetAddress }), reservation)).status, 'not-found');
});
test('rejects a wrong network or an account owned by a different program', async () => {
 await assert.rejects(inspectReservedAsset(client(account(), 'wrong'), reservation), /not Solana devnet/);
 await assert.rejects(inspectReservedAsset(client(account({ account: { owner: publicKey(reservation.recipient) } })), reservation), /Unexpected asset account/);
});
