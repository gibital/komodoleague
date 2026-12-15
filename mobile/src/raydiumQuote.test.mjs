import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { PublicKey } from '@solana/web3.js';
import { quoteRaydiumSnapshot, readRaydiumQuote, readComparisonQuote, RAYDIUM_CPMM_COMPARISON } from './raydiumQuote.ts';
import { RAYDIUM_CPMM_DEVNET } from './devnetTokens.ts';
const file = JSON.parse(readFileSync(new URL('../../tests/vault/fixtures/raydium-devnet-pool.json', import.meta.url)));
const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const sysvar = new PublicKey('Sysvar1111111111111111111111111111111111111');
function fixture() {
 const [pool, configAddress, v0, v1, m0, m1] = file.items.map(item => new PublicKey(item.address));
 const accounts = file.items.map(item => ({ owner:new PublicKey(item.owner), executable:item.executable, data:Buffer.from(item.data,'base64') }));
 const snapshot = { pool, poolAccount:accounts[0], configAddress, config:accounts[1], vaultAddresses:[v0,v1], vaults:[accounts[2],accounts[3]], mintAddresses:[m0,m1], mints:[accounts[4],accounts[5]], chainTime:BigInt(file.capturedUnixSeconds), slot:file.slot };
 const clock = Buffer.alloc(40); clock.writeBigInt64LE(snapshot.chainTime,32);
 const rpc = { getGenesisHash:async ()=>'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', getMultipleAccountsInfoAndContext:async (keys, config) => {
  if (config === 'confirmed') { assert.ok(keys[0].equals(RAYDIUM_CPMM_DEVNET)); return {context:{slot:10},value:[{owner:loader,executable:true,data:Buffer.alloc(0)}, snapshot.poolAccount]}; }
  assert.deepEqual(config,{commitment:'confirmed',minContextSlot:10});
  assert.deepEqual(keys.slice(0,6).map(k=>k.toBase58()), [pool, configAddress, v0, v1, m0, m1].map(k=>k.toBase58()));
  return {context:{slot:11},value:[snapshot.poolAccount,snapshot.config,...snapshot.vaults,...snapshot.mints,{owner:sysvar,executable:false,data:clock}]};
 } };
 return {snapshot,rpc};
}
test('quotes a captured pool at one confirmed slot and bounds minimum output', async () => {
 const f=fixture(), input=f.snapshot.mintAddresses[1];
 const expected=quoteRaydiumSnapshot(f.snapshot,input,1000n,100);
 const actual=await readRaydiumQuote(f.rpc,f.snapshot.pool,input,1000n,100);
 assert.equal(actual.slot,11); assert.equal(actual.estimatedOut,expected.estimatedOut);
 assert.equal(actual.minimumOut,actual.estimatedOut*99n/100n);
 const decimal=await readRaydiumQuote(f.rpc,f.snapshot.pool,input,'0.001',100);
 assert.equal(decimal.amountIn,1000n); assert.equal(decimal.inputDecimals,6); assert.equal(decimal.outputDecimals,9); assert.equal(decimal.estimatedOut,actual.estimatedOut);
 const large=await readRaydiumQuote(f.rpc,f.snapshot.pool,input,'10',100);
 assert.ok(large.priceImpactBps > decimal.priceImpactBps); assert.ok(large.priceImpactBps <= 10000);
 await assert.rejects(readRaydiumQuote(f.rpc,f.snapshot.pool,input,'0.0000001',100),/decimal places/);
 assert.ok(actual.outputMint.equals(f.snapshot.mintAddresses[0]));
});
test('rejects wrong networks, invalid addresses, bad accounts and unsafe trade amounts', async () => {
 let f=fixture(), input=f.snapshot.mintAddresses[1];
 f.rpc.getGenesisHash=async()=>'mainnet'; await assert.rejects(readRaydiumQuote(f.rpc,f.snapshot.pool,input,1000n,100),/not Solana devnet/);
 f=fixture(); { const read=f.rpc.getMultipleAccountsInfoAndContext; f.rpc.getMultipleAccountsInfoAndContext=async (...args)=>{ const result=await read(...args); if (args[1] !== 'confirmed') { result.value[0]={ ...result.value[0], data:Buffer.from(result.value[0].data) }; result.value[0].data[329]^=4; } return result; }; await assert.rejects(readRaydiumQuote(f.rpc,f.snapshot.pool,input,1000n,100),/Pool changed/); }
 f=fixture(); f.snapshot.configAddress=PublicKey.default; assert.throws(()=>quoteRaydiumSnapshot(f.snapshot,input,1000n,100),/config address/);
 f=fixture(); f.snapshot.vaultAddresses[0]=PublicKey.default; assert.throws(()=>quoteRaydiumSnapshot(f.snapshot,input,1000n,100),/account address/);
 f=fixture(); f.snapshot.vaults[0].data[32]^=1; assert.throws(()=>quoteRaydiumSnapshot(f.snapshot,input,1000n,100),/token account/);
 f=fixture(); f.snapshot.poolAccount.data[329]=4; assert.throws(()=>quoteRaydiumSnapshot(f.snapshot,input,1000n,100),/not open/);
 f=fixture(); assert.throws(()=>quoteRaydiumSnapshot(f.snapshot,input,0n,100),/quote request/); assert.throws(()=>quoteRaydiumSnapshot(f.snapshot,input,1000n,5001),/quote request/);
});
test('rejects creator fee states until deployed behavior is verified', () => {
 const f=fixture(), s=f.snapshot; s.poolAccount.data[390]=1; s.config.data.writeBigUInt64LE(10000n,108);
 assert.throws(()=>quoteRaydiumSnapshot(s,s.mintAddresses[1],10000n,0),/Unsupported creator fee/);
 s.poolAccount.data[390]=0; s.poolAccount.data.writeBigUInt64LE(1n,397);
 assert.throws(()=>quoteRaydiumSnapshot(s,s.mintAddresses[1],10000n,0),/Unsupported creator fee/);
});
test('newer program quotes use a separate program identity', async () => {
 const f = fixture(), s = f.snapshot;
 s.poolAccount = { ...s.poolAccount, owner: RAYDIUM_CPMM_COMPARISON };
 s.config = { ...s.config, owner: RAYDIUM_CPMM_COMPARISON };
 const authority = PublicKey.findProgramAddressSync([Buffer.from('vault_and_lp_mint_auth_seed')], RAYDIUM_CPMM_COMPARISON)[0];
 s.vaults = s.vaults.map(vault => { const data = Buffer.from(vault.data); authority.toBuffer().copy(data, 32); return { ...vault, data }; });
 const clock = Buffer.alloc(40); clock.writeBigInt64LE(s.chainTime, 32);
 const rpc = { getGenesisHash: async () => 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', getMultipleAccountsInfoAndContext: async (_keys, config) => config === 'confirmed' ? { context: { slot: 10 }, value: [{ owner: loader, executable: true, data: Buffer.alloc(0) }, s.poolAccount] } : { context: { slot: 11 }, value: [s.poolAccount, s.config, ...s.vaults, ...s.mints, { owner: sysvar, executable: false, data: clock }] } };
 await assert.rejects(readRaydiumQuote(rpc, s.pool, s.mintAddresses[1], 1000n, 100), /Invalid pool account/);
 const result = await readComparisonQuote(rpc, s.pool, s.mintAddresses[1], 1000n, 100);
 assert.equal(result.pool.toBase58(), s.pool.toBase58()); assert.equal(result.slot, 11);
});
