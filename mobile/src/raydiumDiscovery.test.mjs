import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { PublicKey } from '@solana/web3.js';
import { discoverRaydiumPools } from './raydiumDiscovery.ts';
import { RAYDIUM_CPMM_DEVNET, RAYDIUM_CPMM_CURRENT_DEVNET } from './devnetTokens.ts';
const key=n=>new PublicKey(new Uint8Array(32).fill(n));
test('finds, deduplicates and sorts direct pool candidates in both directions',async()=>{
 const a=key(1),b=key(2),p=key(3),q=key(4),calls=[];
 const rpc={getGenesisHash:async()=> 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',getProgramAccounts:async(program,config)=>{
  assert.ok(program.equals(RAYDIUM_CPMM_DEVNET)); assert.equal(config.withContext,true); assert.deepEqual(config.dataSlice,{offset:0,length:0});
  const filters=config.filters; assert.deepEqual(filters[0],{dataSize:637}); assert.equal(filters[1].memcmp.offset,168); assert.equal(filters[2].memcmp.offset,200); calls.push([filters[1].memcmp.bytes,filters[2].memcmp.bytes]);
  const item=pubkey=>({pubkey,account:{owner:RAYDIUM_CPMM_DEVNET,executable:false,data:Buffer.alloc(0)}});
  return {context:{slot:55+calls.length},value:calls.length===1?[item(p),item(q)]:[item(p)]};
 }};
 const result=await discoverRaydiumPools(rpc,a,b);
 assert.deepEqual(calls,[[a.toBase58(),b.toBase58()],[b.toBase58(),a.toBase58()]]);
 assert.equal(result.pools.length,2); assert.ok(result.pools.some(x=>x.equals(p))); assert.ok(result.pools.some(x=>x.equals(q))); assert.deepEqual(result.slots,[56,57]);
});
test('fails closed on wrong network, malformed response or invalid pair',async()=>{
 const a=key(1),b=key(2),item={pubkey:key(3),account:{owner:RAYDIUM_CPMM_DEVNET,executable:false,data:Buffer.alloc(0)}};
 const rpc={getGenesisHash:async()=> 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',getProgramAccounts:async()=>({context:{slot:5},value:[item]})};
 await assert.rejects(discoverRaydiumPools(rpc,a,a),/distinct/);
 rpc.getGenesisHash=async()=> 'wrong'; await assert.rejects(discoverRaydiumPools(rpc,a,b),/not Solana devnet/);
 rpc.getGenesisHash=async()=> 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG'; item.account.owner=key(4); await assert.rejects(discoverRaydiumPools(rpc,a,b),/Invalid pool candidate/);
 item.account.owner=RAYDIUM_CPMM_DEVNET; rpc.getProgramAccounts=async()=>({context:{slot:5},value:Array(101).fill(item)}); await assert.rejects(discoverRaydiumPools(rpc,a,b),/Invalid pool discovery/);
 rpc.getProgramAccounts=async()=>{throw Error('offline')}; await assert.rejects(discoverRaydiumPools(rpc,a,b),/offline/);
});
test('discovers only pools owned by the selected current program',async()=>{
 const calls=[], a=key(1), b=key(2), pool=key(3);
 const rpc={getGenesisHash:async()=> 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',getProgramAccounts:async program=>{calls.push(program);return {context:{slot:6},value:[{pubkey:pool,account:{owner:RAYDIUM_CPMM_CURRENT_DEVNET,executable:false,data:Buffer.alloc(0)}}]};}};
 const result=await discoverRaydiumPools(rpc,a,b,RAYDIUM_CPMM_CURRENT_DEVNET);
 assert.equal(result.pools.length,1); assert.ok(calls.every(program=>program.equals(RAYDIUM_CPMM_CURRENT_DEVNET)));
 await assert.rejects(discoverRaydiumPools(rpc,a,b,key(4)),/Unsupported CPMM/);
 await assert.rejects(discoverRaydiumPools(rpc,a,b,RAYDIUM_CPMM_DEVNET),/Invalid pool candidate/);
});
