import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { inspectRaydiumPool, RAYDIUM_CPMM, RAYDIUM_CPMM_CURRENT } from './raydium-pool.mjs';
const require = createRequire(new URL('../../mobile/package.json', import.meta.url));
const { PublicKey } = require('@solana/web3.js');
const key = n => new PublicKey(new Uint8Array(32).fill(n));
const token = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const sysvar = new PublicKey('Sysvar1111111111111111111111111111111111111');
function fixture(program=RAYDIUM_CPMM) {
 const authority = PublicKey.findProgramAddressSync([Buffer.from('vault_and_lp_mint_auth_seed')], program)[0];
 const poolAddress = key(1), vaults = [key(2), key(3)], mints = [key(4), key(5)], config = key(6), observation = key(7);
 const data = Buffer.alloc(637);
 createHash('sha256').update('account:PoolState').digest().copy(data, 0, 0, 8);
 for (const [address, offset] of [[config,8],[vaults[0],72],[vaults[1],104],[mints[0],168],[mints[1],200],[token,232],[token,264],[observation,296]]) address.toBuffer().copy(data, offset);
 data[331] = 6; data[332] = 9; data.writeBigUInt64LE(100n, 373);
 const pool = { owner: program, executable: false, data };
 const vault = (mint, amount) => { const d = Buffer.alloc(165); mint.toBuffer().copy(d); authority.toBuffer().copy(d,32); d.writeBigUInt64LE(amount,64); d[108]=1; return { owner:token, executable:false, data:d }; };
 const mint = decimals => { const d=Buffer.alloc(82); d[44]=decimals; d[45]=1; return { owner:token, executable:false, data:d }; };
 const clock = Buffer.alloc(40); clock.writeBigInt64LE(200n,32);
 const accounts = [pool, vault(mints[0],1000000n), vault(mints[1],2000000000n), mint(6), mint(9), {owner:program, executable:false, data:Buffer.alloc(8)}, {owner:program, executable:false, data:Buffer.alloc(8)}, {owner:sysvar, executable:false, data:clock}];
 const rpc = { getGenesisHash:async()=> 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', getMultipleAccountsInfoAndContext:async (keys, config) => {
  if (keys.length===2) { assert.ok(keys[0].equals(program)); return { context:{slot:10}, value:[{owner:loader, executable:true}, pool] }; }
  assert.deepEqual(config,{commitment:'confirmed',minContextSlot:10});
  return { context:{slot:11}, value:accounts };
 } };
 return {rpc,poolAddress,pool,accounts};
}
test('inspects a devnet CPMM pool at a consistent confirmed slot', async () => {
 const f=fixture(), result=await inspectRaydiumPool(f.rpc,f.poolAddress);
 assert.equal(result.slot,11); assert.equal(result.swapStatusEnabled,true);
 assert.deepEqual(result.assets.map(item=>item.rawVaultUnits),['1000000','2000000000']);
 f.pool.data[329]=4;
 assert.equal((await inspectRaydiumPool(f.rpc,f.poolAddress)).swapStatusEnabled,false);
});
test('inspects the current program with its own authority and rejects mismatches', async () => {
 const f=fixture(RAYDIUM_CPMM_CURRENT),result=await inspectRaydiumPool(f.rpc,f.poolAddress,RAYDIUM_CPMM_CURRENT);
 assert.equal(result.program,RAYDIUM_CPMM_CURRENT.toBase58());
 f.accounts[1].data[32]^=1;await assert.rejects(inspectRaydiumPool(f.rpc,f.poolAddress,RAYDIUM_CPMM_CURRENT),/vault state/);
 await assert.rejects(inspectRaydiumPool(f.rpc,f.poolAddress,key(42)),/Unsupported CPMM program/);
});
test('rejects wrong networks, forged vaults, missing mints and pool changes', async () => {
 let f=fixture(); f.rpc.getGenesisHash=async()=> 'mainnet'; await assert.rejects(inspectRaydiumPool(f.rpc,f.poolAddress),/not Solana devnet/);
 f=fixture(); f.accounts[1].data[32]^=1; await assert.rejects(inspectRaydiumPool(f.rpc,f.poolAddress),/vault state/);
 f=fixture(); f.accounts[3]=null; await assert.rejects(inspectRaydiumPool(f.rpc,f.poolAddress),/mint or vault/);
 f=fixture(); const changed={...f.pool,data:Buffer.from(f.pool.data)}; changed.data[329]=4; f.accounts[0]=changed; await assert.rejects(inspectRaydiumPool(f.rpc,f.poolAddress),/changed/);
});
