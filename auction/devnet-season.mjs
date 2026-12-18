// Exercise the browser prover and the deployed auction in a single unsigned
// simulation. The ephemeral reader cannot be used for a persistent season.
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { address, getBase64EncodedWireTransaction, getTransactionSize } from '@solana/kit';
import { readFileSync } from 'node:fs';
import { checkBidSimulation } from './devnet-submit.mjs';
import { seal } from './public/seal.mjs';
import { estimateDevnetLimits, compileDevnetTransaction, contextRents, devnetBidInstructions } from './devnet-bid.mjs';
import { payer, program, operator } from './config.mjs';
import { devnetRpc } from './devnet-rpc.mjs';
import { SeasonInstructions } from './chain.cjs';
import { prove } from './proof.cjs';
import { catalog } from './coins.cjs';
import { reconcile } from './settlement.cjs';

const { PublicKey } = createRequire(new URL('../tests/vault/package.json', import.meta.url))('@solana/web3.js');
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
const { reader, secret } = prove({op:'key'});
const create = commands.createInstruction(host,host,reader,rules);
const ticks = 45n;
const wasm = new WebAssembly.Module(readFileSync(
  new URL('./prover/target/wasm32-wasip1/release/komodo-proof.wasm',import.meta.url)));
const state = {
  cluster:'devnet', signed:true, format:'sprint', host:operator, room:rules.id, reader,
  owner:bidder.publicKey.toBuffer().toString('hex'), season:commands.season.toBuffer().toString('hex'),
  mine:[], funded:Number(ticks), feeTicks:1, tick:Number(rules.tick),
};
const {request,record} = await seal(state,0,12,()=>null,wasm);
const rents = await contextRents(rpc);
const bidPlan = await devnetBidInstructions(state,payer,request,rents);
const createIx = {
  programAddress:program, data:create.data,
  accounts:create.keys.map(k=>({address:address(String(k.pubkey)),role:2*Number(k.isSigner)+Number(k.isWritable)})),
};
const instructions = [createIx,...bidPlan.instructions];
const limits = await estimateDevnetLimits(rpc,payer,value,instructions,context.slot);
const bidOnly = compileDevnetTransaction(payer,value,bidPlan.instructions,limits);
assert.deepEqual(Object.keys(bidOnly.signatures),[payer]);
const tx = compileDevnetTransaction(payer,value,instructions,limits);
const addresses = [bidPlan.season,bidPlan.recipient,address(String(commands.address(bidder,0))),...bidPlan.contexts];
const encoded = getBase64EncodedWireTransaction(tx);
console.log('Bid bytes',getTransactionSize(bidOnly),'with test setup',getTransactionSize(tx));
const { value: result } = await rpc.simulateTransaction(encoded,{
  sigVerify:false, encoding:'base64', commitment, minContextSlot:context.slot,
  accounts:{encoding:'base64',addresses},
}).send();
assert.equal(result.err,null,result.logs?.slice(-8).join('\n'));
const {debit} = checkBidSimulation(result,bidPlan,state,payer,0);
assert.deepEqual(Object.keys(tx.signatures),[payer,operator]);
assert.equal(debit,
  result.fee+result.accounts[1].lamports+result.accounts[2].lamports+rules.tick,
  'Bidder must get all temporary rent back');
const [season,wallet,bid] = result.accounts.slice(0,3).map((a,i)=>{
  assert.equal(a.owner,program);
  assert.equal(a.executable,false);
  return {address:addresses[i],programAddress:a.owner,executable:a.executable,data:Buffer.from(a.data[0],'base64')};
});
const plan = reconcile(season,[bid],operator,Number(now));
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
assert.equal(result.accounts[1].lamports,rent+(ticks-1n)*rules.tick);
assert.equal(wallet.data[112],1);
assert.equal(bid.data[72],0);
assert.deepEqual(bid.data.subarray(40,72),bidder.publicKey.toBuffer());
assert.equal(bid.data.readBigUInt64LE(137),1n);
assert.equal(bid.data.readBigUInt64LE(145),0n);
assert.equal(bid.data.readBigUInt64LE(170),1n);
assert.deepEqual(bid.data.subarray(73,137),season.data.subarray(88,152));
assert(bid.data.subarray(73,137).some(Boolean));
console.log('Encrypted bid accepted, both proof rents returned.',result.unitsConsumed,'CU');
console.log('Unsigned devnet simulation passed · season, catalog, bidder and escrow verified.',
  String(ticks*rules.tick),'simulated lamports. No accounts created or funds sent.');

// Reusing the same proof for a different lot must fail inside the auction.
const changed = await devnetBidInstructions(state,payer,{...request,id:1},rents);
const negative = compileDevnetTransaction(payer,value,[createIx,...changed.instructions],limits);
const { value: rejected } = await rpc.simulateTransaction(getBase64EncodedWireTransaction(negative),{
  sigVerify:false, encoding:'base64', commitment, minContextSlot:context.slot,
}).send();
assert(rejected.err && rejected.logs?.some(line=>line.includes('Error Code: Proof.')),
  rejected.logs?.slice(-5).join(' '));
console.log('Reusing the proof on another egg was rejected by the auction.');

// Put a raise after the first bid so it can see the simulated accounts.
// In an actual season these would be two independent wallet approvals.
const next = {...state,latest:record.digest,mine:[{id:0,order:1,digest:record.digest}]};
const raised = await seal(next,0,19,()=>record,wasm);
const raisePlan = await devnetBidInstructions(next,payer,raised.request,rents);
const combined = [...instructions,...raisePlan.instructions];
const raiseLimits = await estimateDevnetLimits(rpc,payer,value,combined,context.slot);
const pair = compileDevnetTransaction(payer,value,combined,raiseLimits);
const {value: second} = await rpc.simulateTransaction(getBase64EncodedWireTransaction(pair),{
  sigVerify:false,encoding:'base64',commitment,minContextSlot:context.slot,
  accounts:{encoding:'base64',addresses:[...addresses.slice(0,3),...raisePlan.contexts]},
}).send();
assert.equal(second.err,null,second.logs?.slice(-6).join(' '));
checkBidSimulation(second,raisePlan,next,payer,0);
assert.equal(second.accounts[1].lamports,rent+(ticks-2n)*rules.tick);
assert.equal(second.preBalances[0]-second.postBalances[0],result.preBalances[0]-result.postBalances[0]);
assert(second.accounts.slice(3).every(a=>a===null||a.lamports===0n));
const updated = Buffer.from(second.accounts[2].data[0],'base64');
assert.equal(updated.readBigUInt64LE(137),2n);
assert.equal(updated.readBigUInt64LE(145),0n);
assert.equal(updated.readBigUInt64LE(170),2n);
assert.notDeepEqual(updated.subarray(73,137),bid.data.subarray(73,137));
const opened = prove({op:'open',secret,cipher:updated.subarray(73,137).toString('hex')});
assert.equal(opened.ticks,19);
console.log('Raise accepted without a second deposit. Two fees charged. Bid remains sealed.');

// RPC simulations discard their writes. Verify settlement on a local fork
// with synthetic rivals, a simulated clock and an explicit test ranking.
const {replay} = await import('./devnet-replay.cjs');
replay({commands,host,bidder,reader,secret,rules,accounts:second.accounts,rent});
