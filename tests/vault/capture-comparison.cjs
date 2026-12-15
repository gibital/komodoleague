// Read-only capture of public devnet data for the unsigned local simulation.
const { Connection, PublicKey, clusterApiUrl, SYSVAR_CLOCK_PUBKEY } = require('@solana/web3.js');
const { mkdirSync, writeFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const program = new PublicKey('DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb');
const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const [directory, poolText] = process.argv.slice(2);
if (process.argv.length !== 4) throw Error('Usage: node tests/vault/capture-comparison.cjs NEW_DIRECTORY POOL_ADDRESS');
const pool = new PublicKey(poolText);
if (pool.toBase58() !== poolText) throw Error('Invalid pool');
const rpc = new Connection(process.env.KOMODO_DEVNET_RPC_URL || clusterApiUrl('devnet'), 'confirmed');
const key = (data, offset) => new PublicKey(data.subarray(offset, offset + 32));
const encode = (address, account) => ({ address: address.toBase58(), owner: account.owner.toBase58(), lamports: account.lamports, executable: account.executable, data: account.data.toString('base64') });
async function main() {
 if (await rpc.getGenesisHash() !== 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG') throw Error('Not devnet');
 const first = await rpc.getMultipleAccountsInfoAndContext([program, pool], 'confirmed');
 const [programAccount, poolAccount] = first.value;
 if (!programAccount?.executable || !programAccount.owner.equals(loader) || programAccount.data.length !== 36 || programAccount.data.readUInt32LE(0) !== 2 || !poolAccount || !poolAccount.owner.equals(program) || poolAccount.executable || poolAccount.data.length !== 637 || poolAccount.data.subarray(0,8).toString('hex') !== 'f7ede3f5d7c3de46') throw Error('Unexpected program or pool');
 const d = poolAccount.data, programData = key(programAccount.data, 4);
 const keys = [pool, key(d,8), key(d,72), key(d,104), key(d,168), key(d,200), key(d,296), SYSVAR_CLOCK_PUBKEY, programData];
 const second = await rpc.getMultipleAccountsInfoAndContext(keys, { commitment: 'confirmed', minContextSlot: first.context.slot });
 if (!Number.isSafeInteger(second.context.slot) || second.context.slot < first.context.slot || second.value.length !== keys.length || second.value.some(value => !value) || !second.value[0].data.equals(d)) throw Error('Pool changed or accounts unavailable; retry');
 const codeAccount = second.value[8];
 if (codeAccount.executable || !codeAccount.owner.equals(loader) || codeAccount.data.length <= 45 || codeAccount.data.readUInt32LE(0) !== 3) throw Error('Invalid program data');
 const code = codeAccount.data.subarray(45), hash = createHash('sha256').update(code).digest('hex');
 const clock = second.value[7];
 if (clock.executable || !clock.owner.equals(new PublicKey('Sysvar1111111111111111111111111111111111111')) || clock.data.length !== 40 || second.value.slice(0,7).some(account => !Number.isSafeInteger(account.lamports) || account.lamports < 0)) throw Error('Invalid clock or account balance');
 const fixture = { slot: second.context.slot, capturedUnixSeconds: Number(clock.data.readBigInt64LE(32)), program: program.toBase58(), programSha256: hash, items: keys.slice(0,7).map((address, i) => encode(address, second.value[i])) };
 mkdirSync(directory, { mode: 0o700 });
 writeFileSync(join(directory,'program.so'), code, { flag: 'wx', mode: 0o600 });
 writeFileSync(join(directory,'pool.json'), JSON.stringify(fixture, null, 2), { flag: 'wx', mode: 0o600 });
 console.log(JSON.stringify({ slot: fixture.slot, programSha256: hash, pool: pool.toBase58(), directory }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
