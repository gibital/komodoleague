// Exercise both instructions on the deployed program in a single unsigned
// simulation. The ephemeral reader cannot be used for a persistent season.
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { address } from '@solana/kit';
import { payer, program, operator } from './config.mjs';
import { devnetRpc } from './devnet-rpc.mjs';
import { SeasonInstructions } from './chain.cjs';
import { prove } from './proof.cjs';
import { catalog } from './coins.cjs';
import { reconcile } from './settlement.cjs';

const { PublicKey, Transaction } = createRequire(new URL('../tests/vault/package.json', import.meta.url))('@solana/web3.js');
const rpc = devnetRpc();
const commitment = 'confirmed';
assert.equal(await rpc.getGenesisHash().send(), 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG');
const { context, value } = await rpc.getLatestBlockhash({commitment}).send();
const now = await rpc.getBlockTime(context.slot).send();
assert(now && Math.abs(Number(now)-Date.now()/1000)<90, 'Bad cluster time');
const host = new PublicKey(operator), bidder = { publicKey: new PublicKey(payer) };
assert.notEqual(operator,payer);
const commands = new SeasonInstructions();
const close = Number(now)+900;
const rules = { id:randomBytes(16).toString('hex'), close, end:close+60, tick:1000000n,
  selection:300, trading:2400, snapshot:300, catalog:catalog() };
const { reader } = prove({op:'key'});
const create = commands.createInstruction(host,host,reader,rules);
const ticks = 45n;
const fund = commands.funding(bidder,ticks);
const tx = new Transaction({feePayer:host,recentBlockhash:value.blockhash}).add(create,fund);
const addresses = [commands.season,commands.wallet(bidder)].map(key=>address(String(key)));
const encoded = tx.serialize({requireAllSignatures:false,verifySignatures:false}).toString('base64');
const { value: result } = await rpc.simulateTransaction(encoded,{
  sigVerify:false, encoding:'base64', commitment, minContextSlot:context.slot,
  accounts:{encoding:'base64',addresses},
}).send();
assert.equal(result.err,null,result.logs?.slice(-8).join('\n'));
const [season,wallet] = result.accounts.map((a,i)=>{
  assert.equal(a.owner,program);
  assert.equal(a.executable,false);
  return {address:addresses[i],programAddress:a.owner,executable:a.executable,data:Buffer.from(a.data[0],'base64')};
});
const plan = reconcile(season,[],operator,Number(now));
assert.equal(plan.phase,'bidding');
assert.equal(plan.close,close);
assert.equal(plan.deadline,rules.end);
assert.equal(season.data.readBigUInt64LE(176),ticks);
assert.equal(season.data.readBigUInt64LE(2065),rules.tick);
assert.deepEqual(season.data.subarray(2097,2129),commands.catalogHash);
assert.equal(season.data[2129],rules.catalog.coins.length);
assert.deepEqual(wallet.data.subarray(8,40),commands.season.toBuffer());
assert.deepEqual(wallet.data.subarray(40,72),bidder.publicKey.toBuffer());
assert.equal(wallet.data.readBigUInt64LE(72),ticks);
const rent = await rpc.getMinimumBalanceForRentExemption(BigInt(wallet.data.length)).send();
assert.equal(result.accounts[1].lamports,rent+ticks*rules.tick);
console.log('Unsigned devnet simulation passed · season, catalog, bidder and escrow verified.',
  String(ticks*rules.tick),'simulated lamports. No accounts created or funds sent.');
