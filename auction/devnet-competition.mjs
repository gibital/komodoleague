// Private devnet rehearsal. No HTTP entry point, persistent test keys or mainnet mode.
// Keep the disposable identities alive between simulation and the explicit approval.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { appendFileSync, readFileSync, mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { setTimeout as wait } from 'node:timers/promises';
import {
  generateKeyPair, createKeyPairFromBytes, getAddressFromPublicKey, address,
  getBase64EncodedWireTransaction, signTransaction, getSignatureFromTransaction,
  getTransactionEncoder, getTransactionDecoder,
} from '@solana/kit';
import { devnetRpc } from './devnet-rpc.mjs';
import { operator, program } from './config.mjs';
import { SeasonInstructions } from './chain.cjs';
import { prove } from './proof.cjs';
import { seal } from './public/seal.mjs';
import { prepareDevnetBid, bidStatus } from './devnet-submit.mjs';
import { compileDevnetTransaction, estimateDevnetLimits, revealInstructions } from './devnet-bid.mjs';
import { competition, markets, allocations, bankrolls, bids, tick } from './competition.cjs';
import { reconcile } from './settlement.cjs';
import seats from './seats.cjs';

const {PublicKey,SystemProgram} = createRequire(new URL('../tests/vault/package.json',import.meta.url))('@solana/web3.js');
const rpc = devnetRpc(), commitment = 'confirmed';
const genesis = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const host = new PublicKey(operator), funding = 75000000n;
const id = randomBytes(16).toString('hex');
const journal = new URL('../artifacts/devnet-competition/'+id+'.jsonl',import.meta.url);
const commands = new SeasonInstructions();
const snapshot = markets();
const {reader,secret} = prove({op:'key'});
const wasm = new WebAssembly.Module(readFileSync(new URL('./prover/target/wasm32-wasip1/release/komodo-proof.wasm',import.meta.url)));
const players = [];
const key = k=>address(String(k));
const meta = (pubkey,isSigner=false,isWritable=true)=>({pubkey,isSigner,isWritable});
const kit = ix=>ix.programAddress ? ix : ({
  programAddress:key(ix.programId), data:ix.data,
  accounts:ix.keys.map(k=>({address:key(k.pubkey), role:2*Number(k.isSigner)+Number(k.isWritable)})),
});
const balance = async k=>(await rpc.getBalance(key(k),{commitment}).send()).value;
const reserve = async size=>rpc.getMinimumBalanceForRentExemption(BigInt(size)).send();
const rent = {};
let fees = 0n;
function receipt(event) {
  appendFileSync(journal,JSON.stringify(event,(_,v)=>typeof v==='bigint'?String(v):v)+'\n',{mode:0o600});
}
async function chainTime() {
  const slot=await rpc.getSlot({commitment}).send();
  const now=Number(await rpc.getBlockTime(slot).send());
  assert(Math.abs(now-Date.now()/1000)<90,'Check devnet clock');
  return now;
}
async function until(t) {
  for (;;) {
    const left=t-await chainTime();
    if (left<=0) return;
    await wait(Math.min(15000,left*1000));
  }
}
async function accounts(keys) {
  const addresses = keys.map(key);
  const {value} = await rpc.getMultipleAccounts(addresses,{encoding:'base64',commitment}).send();
  assert.equal(value.length,keys.length);
  return value.map((a,i)=>{
    if (!a) return null;
    assert.equal(a.data[1],'base64');
    return {address:addresses[i],programAddress:a.owner,executable:a.executable,
      data:Buffer.from(a.data[0],'base64'),lamports:a.lamports};
  });
}
async function prepare(owner,ixs) {
  assert.equal(await rpc.getGenesisHash().send(),genesis);
  const {value:lifetime,context:{slot:minContextSlot}} = await rpc.getLatestBlockhash({commitment}).send();
  const instructions = ixs.map(kit);
  const limits = await estimateDevnetLimits(rpc,owner,lifetime,instructions,minContextSlot);
  const tx=compileDevnetTransaction(owner,lifetime,instructions,limits);
  assert.deepEqual(Object.keys(tx.signatures),[owner]);
  const {value} = await rpc.simulateTransaction(getBase64EncodedWireTransaction(tx),{
    sigVerify:false,encoding:'base64',commitment,minContextSlot,
  }).send();
  assert.equal(value.err,null,value.logs?.slice(-5).join(' '));
  const fee = value.fee;
  assert(fee>0n && fee<=20000n);
  return { tx, fee, minContextSlot, debit:value.preBalances[0]-value.postBalances[0] };
}
async function transmit(label,signer,prepared,adapter) {
  const {tx,fee,minContextSlot}=prepared;
  assert(fee>0n && fee<=20000n && fees+fee<=1000000n);
  const owner=await getAddressFromPublicKey(signer.publicKey);
  assert.deepEqual(Object.keys(tx.signatures),[owner]);
  console.log('Simulation passed ·',label,'fee',String(fee));
  const signed=await signTransaction([signer],tx);
  const signature=getSignatureFromTransaction(signed);
  receipt({label,owner,signature,fee});
  let status='pending';
  try {
    if (adapter) {
      const reply=await adapter.submit(getTransactionEncoder().encode(signed));
      assert.equal(reply.signature,signature);
      status=reply.status;
    } else {
      const reply=await rpc.sendTransaction(getBase64EncodedWireTransaction(signed),{
        encoding:'base64',preflightCommitment:commitment,skipPreflight:false,minContextSlot,
      }).send();
      assert.equal(reply,signature);
    }
  } catch (err) {
    console.warn('Checking the original signature after a relay error',err.code);
  }
  for(let i=0;i<35 && status==='pending';i++) {
    await wait(650);
    try { status=(await bidStatus(rpc,signature)).status; } catch { /* poll the same signature */ }
  }
  assert.equal(status,'confirmed',label+' · '+signature+' · '+status);
  fees+=fee;
  receipt({signature,status});
  console.log('Confirmed',label,signature);
}
async function send(label,signer,ixs,expected) {
  const prepared = await prepare(await getAddressFromPublicKey(signer.publicKey),ixs);
  assert.equal(prepared.debit,expected+prepared.fee,'Unexpected balance change for '+label);
  await transmit(label,signer,prepared);
}
function setup(now) {
  const close=now+120, selection=150, trading=60;
  const create=commands.createInstruction(host,host,reader,{
    id,close,selection,trading,end:close+90,tick,snapshot:120,catalog:snapshot.catalog,
  });
  const ixs=[create,...players.map(({publicKey})=>SystemProgram.transfer({
    fromPubkey:host,toPubkey:publicKey,lamports:funding,
  }))];
  return {ixs,close,start:close+selection,end:close+selection+trading};
}

async function bid(n,egg,amount) {
  const p=players[n];
  const state=p.state??={
    cluster:'devnet',signed:true,format:'sprint',host:operator,room:id,reader,
    owner:p.publicKey.toBuffer().toString('hex'),season:commands.season.toBuffer().toString('hex'),
    mine:[],funded:45,feeTicks:1,tick:Number(tick),
  };
  const {request,record}=await seal(state,egg,amount,({digest})=>p.receipts.get(digest),wasm);
  const approval=await prepareDevnetBid(rpc,state,p.owner,request);
  const {review}=approval;
  assert.equal(review.deposit,state.latest?0n:45n*tick);
  assert.equal(review.submissionFeeFromEscrow,tick);
  assert(review.debit+review.temporaryRent<await balance(p.owner));
  await transmit('bid '+n+' egg '+egg,p.signer,{
    tx:getTransactionDecoder().decode(approval.wire),fee:review.fee,
  },approval);
  const [account]=await accounts([commands.address(p,egg)]);
  assert.equal(account.programAddress,program);
  assert.equal(account.data.length,203);
  const order=Number(account.data.readBigUInt64LE(137));
  assert.equal(account.data.readBigUInt64LE(145),0n);
  p.receipts.set(record.digest,record);
  state.latest=record.digest;
  state.mine=state.mine.filter(row=>row.id!==egg).concat({id:egg,order,digest:record.digest});
}

async function run() {
  assert.equal(await rpc.getGenesisHash().send(),genesis);
  for(const size of [129,154,165,203,265,2147]) rent[size]=await reserve(size);
  const before=await balance(operator);
  assert(before>300000000n);
  for(let n=0;n<3;n++) {
    const signer=await generateKeyPair();
    const owner=await getAddressFromPublicKey(signer.publicKey);
    players.push({signer,owner,publicKey:new PublicKey(owner),receipts:new Map()});
  }
  const {ixs}=setup(await chainTime());
  const preview=await prepare(operator,ixs);
  assert.equal(preview.debit,3n*funding+rent[2147]+preview.fee);
  const budget=3n*funding+rent[2147]+3n*(rent[265]+rent[165])+rent[129]+1000000n;
  assert(budget<=265000000n);
  console.log({id,season:String(commands.season),cluster:'devnet',operator,before,
    recipients:players.map(p=>p.owner),fundingEach:funding,fee:preview.fee,
    seasonRent:rent[2147],simulationDebit:preview.debit,budget,history:snapshot.catalog.asOf});
  if (!process.argv.includes('--review')) return;
  const input=createInterface({input:process.stdin,output:process.stdout});
  try {
    const approval=await input.question('Type RUN '+id+' to authorize this single devnet rehearsal, otherwise press Enter to cancel.\n');
    if(approval!=='RUN '+id) return;
  } finally { input.close(); }
  // Load the existing local devnet operator only after explicit transaction review.
  const bytes=Uint8Array.from(JSON.parse(readFileSync(new URL('../.local-keys/komodo-devnet-operator-keypair.json',import.meta.url),'utf8')));
  const signer=await createKeyPairFromBytes(bytes);
  bytes.fill(0);
  assert.equal(await getAddressFromPublicKey(signer.publicKey),operator);
  mkdirSync(new URL('../artifacts/devnet-competition/',import.meta.url),{recursive:true,mode:0o700});
  const live=setup(await chainTime());
  receipt({id,operator,season:String(commands.season),players:players.map(p=>p.owner),before,
    close:live.close,start:live.start,end:live.end,history:snapshot.catalog.asOf});
  await send('create and fund',signer,live.ixs,3n*funding+rent[2147]);
  const orders=[...players.map((player,id)=>({player,id})),{player:players[1],id:0}];
  const bidKeys=orders.map(({player,id})=>commands.address(player,id));
  const ledger=async()=>{
    const [season,...rows]=await accounts([commands.season,...bidKeys]);
    const plan=reconcile(season,rows,operator,await chainTime());
    return {season,rows,plan};
  };
  for(const row of bids) await bid(...row);
  assert.equal((await ledger()).plan.phase,'bidding');
  console.log('Five sealed submissions · auction closes',new Date(live.close*1000).toISOString());
  await until(live.close+1);
  const {plan,rows}=await ledger();
  assert.equal(plan.open.length,4);
  const reveals=[];
  for(const [i,row] of rows.entries()) {
    const opening=prove({op:'open',secret,cipher:row.data.subarray(73,137).toString('hex')});
    assert.equal(opening.ticks,[19,14,16,6][i]);
    reveals.push(...await revealInstructions(key(commands.season),row.address,opening,Number(rent[129])));
  }
  await send('open all four bids',signer,reveals,0n);
  const opened=await ledger();
  assert.equal(opened.plan.phase,'settle');
  assert.equal(opened.plan.settle.length,4);
  const seatKeys=[];
  for(const [i,bid] of bidKeys.entries()){
    const {player}=orders[i],wallet=commands.wallet(player);
    const ixs=[commands.instruction('settle',[meta(commands.season),meta(wallet),meta(bid),meta(host),meta(host)])];
    if(i<3){
      ixs.push(seats.activatePaper(host,commands.season,bid,new PublicKey(program)));
      const {seat,native}=seats.addresses(bid);
      seatKeys.push(seat,native);
    }
    const hostIncome=[4500000n,1000000n,1000000n,500000n][i];
    await send('settle '+i,signer,ixs,(i<3?rent[265]+rent[165]:0n)-hostIncome);
  }
  const settled=await ledger();
  assert.equal(settled.plan.settle.length+settled.plan.activate.length,0);
  const prize=settled.season.data.readBigUInt64LE(1944);
  assert.equal(prize,7000000n);
  assert.deepEqual(settled.rows.map(r=>r.data.readBigUInt64LE(153)),[28n,4n,4n,0n]);
  for(const [n,p] of players.entries()) {
    const wallet=commands.wallet(p);
    const refund=rent[154]+[24n,29n,28n][n]*tick;
    assert.equal(await balance(wallet),refund);
    await send('allocate and withdraw '+n,p.signer,[
      seats.allocatePaper(p.publicKey,seatKeys[n*2],snapshot.catalog,allocations[n]),
      commands.instruction('withdraw',[meta(p.publicKey,true),meta(commands.season,false,false),meta(wallet)]),
    ],-refund);
  }
  const raw=await accounts(seatKeys);
  const pool={...commands,vm:{getAccount:k=>raw.find(a=>a.address===k)}};
  const records=players.map((p,n)=>seats.verifyPaper(pool,bidKeys[n],p,n,bankrolls[n]));
  console.log('Vault allocations and unused escrow verified. Trading starts',new Date(live.start*1000).toISOString());
  await until(live.start);
  const result=competition(snapshot,records);
  receipt({result});
  const winners=result.board.map(row=>players[row.id].publicKey);
  console.table(result.board);
  await until(live.end+1);
  const balances=async()=>Promise.all(winners.map(balance));
  const prior=await balances();
  await send('podium',signer,[commands.instruction('payout',[
    meta(host,true,false),meta(commands.season),...winners.map(w=>meta(w)),
  ])],0n);
  const paid=(await balances()).map((value,i)=>value-prior[i]);
  assert.deepEqual(paid,[4900000n,1750000n,350000n]);
  for (const [n,p] of players.entries()) {
    const exits=bidKeys.flatMap((bid,i)=>orders[i].player===p?
      [commands.instruction('exit',[meta(p.publicKey,true),meta(bid)])]:[]);
    const refund=rent[265]+rent[165]+bankrolls[n]+BigInt(exits.length)*rent[203];
    await send('release and close '+n,p.signer,[seats.releasePaper(p.publicKey,records[n].seat),...exits],-refund);
  }
  assert((await accounts([...seatKeys,...bidKeys,...players.map(p=>commands.wallet(p))])).every(a=>a===null));
  const [final]=await accounts([commands.season]);
  assert.equal(final.data[1952],1);
  assert.equal(final.lamports,rent[2147]);
  assert.deepEqual(final.data.subarray(1953,2049),Buffer.concat(winners.map(w=>w.toBuffer())));
  // Return all residual test balances. Each test wallet pays its final fee so no dust remains.
  const returns=[];
  for (const p of players) {
    const lamports=await balance(p.owner);
    assert(lamports>0n && lamports<100000000n);
    const ix=SystemProgram.transfer({fromPubkey:p.publicKey,toPubkey:host,lamports:1000000n});
    const draft=await prepare(p.owner,[ix]);
    const amount=lamports-draft.fee;
    await send('return balance',p.signer,[SystemProgram.transfer({fromPubkey:p.publicKey,toPubkey:host,lamports:amount})],amount);
    returns.push(amount);
    assert.equal(await balance(p.owner),0n);
  }
  const after=await balance(operator);
  receipt({before,after,fees,seasonRent:rent[2147],paid,returns});
  assert.equal(before-after,rent[2147]+fees,'Unexpected final operator balance');
  console.log('Reconciled', {before,after,fees,paid,seasonRent:rent[2147],journal:journal.pathname});
}
run().catch(error=>{
  console.error(String(error.message).replace(/https?:\/\/\S+/g,'[RPC]').slice(0,380),error.stack?.split('\n').filter(line=>line.includes('devnet-competition.mjs')).slice(-3));
  process.exitCode=1;
});
