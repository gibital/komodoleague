const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { ed25519 } = require('@noble/curves/ed25519');
const { getAddressDecoder, getAddressEncoder, getProgramDerivedAddress,
  getTransactionDecoder, getSignatureFromTransaction } = require('@solana/kit');
const { program,operator,payer } = require('./config.mjs');
const { walletMessage } = require('./wallet-message.mjs');
const { prepareDevnetBid,bidStatus } = require('./devnet-submit.mjs');
const { devnetBidInstructions } = require('./devnet-bid.mjs');
const bytes = a=>Buffer.from(getAddressEncoder().encode(a));
const devnet='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';

async function fixture() {
  // Disposable local identities. No real RPC or wallet is used in this suite.
  const {secretKey,publicKey}=ed25519.keygen();
  const owner=getAddressDecoder().decode(publicKey);
  const room='aa'.repeat(16);
  const [season]=await getProgramDerivedAddress({programAddress:program,
    seeds:[Buffer.from('season'),bytes(operator),Buffer.from(room,'hex')]});
  const state={cluster:'devnet',format:'sprint',host:operator,signed:true,room,
    tick:1000000,feeTicks:1,funded:45,mine:[],reader:'12'.repeat(32),
    season:bytes(season).toString('hex'),owner:bytes(owner).toString('hex')};
  const body={id:4,range:'41'.repeat(936),validity:'42'.repeat(320)};
  const settings={height:99n,chain:devnet,sends:0,failed:false};
  const response=v=>({send:async()=>v});
  function account(name,n,fields) {
    const data=Buffer.alloc(n);
    createHash('sha256').update('account:'+name).digest().copy(data,0,0,8);
    fields(data);
    return {owner:program,executable:false,data:[data.toString('base64'),'base64']};
  }
  const identity=b=>{bytes(season).copy(b,8);bytes(owner).copy(b,40)};
  const accounts=[
    account('Season',2147,b=>{
      bytes(operator).copy(b,8);Buffer.from(state.reader,'hex').copy(b,56);
      Buffer.from(room,'hex').copy(b,2049);b.writeBigUInt64LE(1000000n,2065);b[2129]=3;
    }),
    account('Wallet',154,b=>{identity(b);b[72]=45}),
    account('Bid',203,b=>{identity(b);b[72]=body.id;b[137]=1}),
    null,null,
  ];
  const rpc={
    getGenesisHash:()=>response(settings.chain),
    getMinimumBalanceForRentExemption:n=>response(n*1000n),
    getLatestBlockhash:()=>response({context:{slot:1n},value:{blockhash:payer,lastValidBlockHeight:100n}}),
    getBlockHeight:()=>response(settings.height),
    simulateTransaction:(wire,opts)=>{
      assert.equal(opts.sigVerify,false);
      assert.equal(opts.encoding,'base64');
      return response({value:{err:null,unitsConsumed:195000n,loadedAccountsDataSize:275000,
        fee:5000n,preBalances:[100000000n],postBalances:[54638000n],accounts}});
    },
    sendTransaction:(wire,opts)=>{
      assert.equal(opts.skipPreflight,false);
      settings.sends++;
      const signature=getSignatureFromTransaction(getTransactionDecoder().decode(Buffer.from(wire,'base64')));
      return {send:async()=>{if(settings.interrupted)throw Error('lost response');return signature}};
    },
    getSignatureStatuses:()=>response({value:[settings.pending?null:{
      confirmationStatus:'confirmed',err:settings.failed?{InstructionError:[4,1]}:null}]}),
  };
  const sign=wire=>{
    const tx=Uint8Array.from(wire);
    tx.set(ed25519.sign(tx.slice(0,-64),secretKey),tx.length-64);
    return tx;
  };
  return {state,body,settings,owner,sign,rpc,accounts,prepare:()=>prepareDevnetBid(rpc,state,owner,body)};
}

test('devnet bids pin the operator and season and never get a local approval',async()=>{
  const {state,owner,body,rpc,settings,prepare}=await fixture();
  const rents={297:297000,193:193000};
  const build=(changes,request=body)=>devnetBidInstructions({...state,...changes},owner,request,rents);
  const first=await build({});
  const raise=await build({mine:[{id:4,order:1}],latest:'prior'},{...body,previous:'prior'});
  assert.equal(first.instructions.length,8);
  assert.equal(raise.instructions.length,7);
  assert.equal(raise.recipient,first.recipient);
  assert.equal(raise.bid,first.bid);
  assert(first.instructions.slice(-2).every(ix=>ix.accounts[1].address===owner));
  await assert.rejects(build({cluster:'mainnet'}),/devnet/);
  await assert.rejects(build({host:payer}),/devnet/);
  await assert.rejects(build({latest:'changed'}),/devnet/);
  await assert.rejects(build({room:'bb'.repeat(16)}),/season changed/);
  await assert.rejects(build({},{...body,range:'ab'}),/Invalid range/);
  await assert.rejects(walletMessage(state,owner,'bid',body,{}),/local approval/);
  settings.chain='wrong cluster';
  await assert.rejects(prepare(),/Devnet required/);
  assert.equal(settings.sends,0);
});

test('devnet accepts only the reviewed message and a valid signature once',async()=>{
  const {prepare,sign,settings}=await fixture();
  const {review,wire,submit}=await prepare();
  assert.equal(review.deposit,45000000n);
  assert.equal(review.debit,45362000n);
  assert.equal(review.temporaryRent,490000n);
  assert.equal(wire[0],0x81);
  assert(wire.length<=4096);
  const changed=wire.slice();
  changed[changed.length-65]^=1;
  await assert.rejects(submit(sign(changed)),/changed/);
  const invalid=sign(wire);
  invalid[invalid.length-1]^=1;
  await assert.rejects(submit(invalid),/changed/);
  assert.equal(settings.sends,0);
  const sent=submit(sign(wire));
  await assert.rejects(submit(sign(wire)),/Already submitted/);
  assert.equal((await sent).status,'confirmed');
  assert.equal(settings.sends,1);
});

test('an account mismatch, unreturned rent, expired lifetime or switched RPC cannot send',async()=>{
  const {prepare,settings,accounts,sign}=await fixture();
  accounts[1].owner=operator;
  await assert.rejects(prepare(),/Wallet owner/);
  accounts[1].owner=program;
  accounts[3]={lamports:1n};
  await assert.rejects(prepare(),/rent/);
  accounts[3]=null;
  const first=await prepare();
  settings.height=101n;
  await assert.rejects(first.submit(sign(first.wire)),/expired/);
  const next=await prepare();
  settings.chain='wrong cluster';
  await assert.rejects(next.submit(sign(next.wire)),/Devnet required/);
  assert.equal(settings.sends,0);
});

test('lost relay response keeps the exact signature for recovery without replay',async()=>{
  const {prepare,sign,settings,rpc}=await fixture();
  const {wire,submit}=await prepare();
  settings.interrupted=true;
  const {signature,status}=await submit(sign(wire));
  assert.equal(status,'pending');
  settings.pending=true;
  assert.equal((await bidStatus(rpc,signature)).status,'pending');
  settings.pending=false;
  assert.equal((await bidStatus(rpc,signature)).status,'confirmed');
  settings.failed=true;
  assert.equal((await bidStatus(rpc,signature)).status,'failed');
  assert.equal(settings.sends,1);
});
