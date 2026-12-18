const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync,mkdtempSync,rmSync} = require('node:fs');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const {ed25519} = require('@noble/curves/ed25519');
const {getAddressDecoder} = require('@solana/kit');
const {Room} = require('./server.cjs');
const {rehearsalStore} = require('./rehearsal-store.cjs');
const {walletMessage} = require('./wallet-message.mjs');
const {seal} = require('./public/seal.mjs');
const wasm = new WebAssembly.Module(readFileSync(join(__dirname,'prover/target/wasm32-wasip1/release/komodo-proof.wasm')));
function player(user) {
  const {secretKey,publicKey} = ed25519.keygen();
  const address = getAddressDecoder().decode(publicKey);
  const records = new Map();
  const sign = bytes => Buffer.from(ed25519.sign(bytes,secretKey));
  const call = (r,action,body) => r.handle(user,action,body);
  function login(r,session=user) {
    const {message} = r.handle(session,'challenge',{address});
    return r.handle(session,'verify',{signature:sign(Buffer.from(message)).toString('hex')});
  }
  async function prepare(r,action,intent) {
    const state = call(r,'state');
    const ticket = await call(r,'prepare-wallet',{action,intent});
    const {wire} = await walletMessage(state,address,action,intent,ticket);
    assert.equal(ticket.owner,address);
    assert.ok(Number.isSafeInteger(ticket.change));
    const tx = Buffer.from(wire);
    tx.set(sign(tx.subarray(65)),1);
    return {ticket:ticket.id,signed:tx.toString('base64')};
  }
  async function bid(r,id,ticks) {
    const {record,request} = await seal(call(r,'state'),id,ticks,b=>records.get(b.digest),wasm);
    records.set(record.digest,record);
    assert.throws(()=>call(r,'bid',request),/Review and sign/);
    return prepare(r,'bid',request);
  }
  return {address,login,bid,prepare,call,submit:(r,b)=>call(r,'submit-wallet',b)};
}

test('signed bids, raises, allocations and owner claims survive a restart',async t=>{
  let now=1000;
  const clock=()=>now;
  const dir=mkdtempSync(join(tmpdir(),'kl-wallet-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let r=new Room({signed:true,format:'sprint',bots:false,clock});
  const [a,b,c]=['a','b','c'].map(player);
  a.call(r,'join');
  a.login(r);
  const request=await a.bid(r,0,12);
  const bad=Buffer.from(request.signed,'base64');
  bad[bad.length-1]^=1;
  assert.throws(()=>a.submit(r,{...request,signed:bad.toString('base64')}),/changed/);
  assert.equal(r.orders.size,0);
  const receipt=a.submit(r,request);
  assert.equal(receipt.mine.length,1);
  assert.throws(()=>a.submit(r,request),/expired/);
  b.call(r,'join',{ref:receipt.mine[0].invite});
  b.login(r);
  c.call(r,'join');
  c.login(r);
  const raise=await a.bid(r,0,30);
  assert.throws(()=>b.submit(r,raise),/expired/);
  b.submit(r,await b.bid(r,1,15));
  a.submit(r,raise);
  c.submit(r,await c.bid(r,2,10));
  const stale=await c.bid(r,2,12);
  now+=91;
  assert.throws(()=>c.submit(r,stale),/expired/);
  assert.equal(a.call(r,'state').mine[0].submissions,2);
  assert.equal(r.players.get('a').secretKey,undefined);
  rehearsalStore(dir,Room,clock).save(r);
  r=rehearsalStore(dir,Room,clock).rooms.get(r.id);
  now=r.close;
  const winner=a.login(r);
  assert.equal(winner.results[0].winner,a.address);
  assert.equal(winner.mine[0].max,30);
  assert.equal(winner.mine[0].credits,1);
  assert.equal(winner.refundable,true);
  const selection={id:0,revision:0,allocations:[['SOL',4000],['USDC',6000]]};
  assert.throws(()=>a.call(r,'portfolio',selection),/Review and sign/);
  const saved=a.submit(r,await a.prepare(r,'portfolio',selection));
  assert.deepEqual(saved.mine[0].allocations,selection.allocations);
  assert.equal(a.submit(r,await a.prepare(r,'withdraw',{})).refundable,false);
  await assert.rejects(a.prepare(r,'release',{id:0}),/collateral/);
  now=r.end;
  a.login(r);
  const end=a.submit(r,await a.prepare(r,'release',{id:0}));
  assert.equal(end.mine[0].released,true);
  assert.equal(end.podium.length,3);
  await assert.rejects(a.prepare(r,'release',{id:0}),/collateral/);
});

const {runOperator,startOperator} = require('./operator.cjs');
test('operator advances overlapping seasons without HTTP, recovers on restart and issues awards once',async t=>{
  let now=100;
  const clock=()=>now;
  const dir=mkdtempSync(join(tmpdir(),'kl-schedule-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let store=rehearsalStore(dir,Room,clock);
  const r=new Room({signed:true,format:'sprint',bots:false,clock});
  const other=new Room({signed:true,format:'beta',bots:false,clock});
  for (const [i,id] of ['1','2','3'].entries()) {
    const a=player(id);
    a.call(r,'join');
    a.login(r);
    a.submit(r,await a.bid(r,i,10));
  }
  store.save(r);
  store.save(other);
  now=r.close;
  store=rehearsalStore(dir,Room,clock);
  const save=store.save;
  store.save=()=>{throw Error('synthetic disk failure')};
  const errors=[];
  assert.equal(runOperator(store,clock,(id,e)=>errors.push(e.message)),0);
  assert.deepEqual(errors,['synthetic disk failure']);
  assert.equal(store.rooms.get(r.id).results,undefined);
  store.save=save;
  const stop=startOperator(store,clock,10);
  t.after(stop);
  assert.equal(store.rooms.get(r.id).winners.size,3);
  assert.equal(store.rooms.get(other.id).results,undefined);
  now=r.tradingStart;
  await new Promise(resolve=>setTimeout(resolve,70));
  stop();
  store=rehearsalStore(dir,Room,clock);
  assert.equal(store.rooms.get(r.id).started,true);
  now=r.end;
  assert.equal(runOperator(store,clock),1);
  const podium=store.rooms.get(r.id).podium;
  assert.equal(podium.length,3);
  assert.ok(podium.every(p=>p.nft.address));
  store=rehearsalStore(dir,Room,clock);
  assert.equal(runOperator(store,clock),0);
  assert.deepEqual(store.rooms.get(r.id).podium,podium);
  assert.equal(store.rooms.get(other.id).results,undefined);
});

test('missed opening window cancels a signed auction and permits the owner refund', async()=>{
  let now=0;
  const r=new Room({signed:true,format:'sprint',bots:false,clock:()=>now});
  const a=player('a');
  a.call(r,'join');
  a.login(r);
  a.submit(r,await a.bid(r,0,35));
  now=r.close+60;
  r.sync();
  assert.equal(r.canceled,true);
  assert.match(r.awardNotice,/deadline/);
  const p=r.players.get('a');
  const expected=45000000n+r.pool.vm.minimumBalanceForRentExemption(154n);
  assert.equal(r.pool.vm.getBalance(String(r.pool.wallet(p))),expected);
  const before=r.pool.vm.getBalance(a.address);
  a.submit(r,await a.prepare(r,'withdraw',{}));
  assert.equal(r.pool.vm.getBalance(a.address)-before,expected-5000n);
  assert.equal(r.economics.paid,false);
});

test('Wallet Standard signing stays opt-in, devnet-scoped and sign-only for both providers',async t=>{
  global.window=new EventTarget();
  window.CustomEvent=CustomEvent;
  t.after(()=>delete global.window);
  const {standard}=await import('./public/wallet.mjs');
  for(const name of ['Solflare','Backpack']){
    const account={address:'wallet',features:['solana:signMessage','solana:signTransaction'],chains:['solana:devnet']};
    const mock={name,accounts:[account],features:{
      'standard:connect':{connect:async()=>({accounts:[account]})},
      'solana:signTransaction':{supportedTransactionVersions:[0],signTransaction: async({account:a,transaction,chain})=>{
        assert.equal(chain,'solana:devnet');
        assert.equal(a,account);
        transaction[2]=55;
        return [{signedTransaction:transaction}];
      }},
    }};
    const w=standard(mock);
    const wire=Uint8Array.of(1,...new Array(80).fill(0));
    wire[65]=0x80;
    await assert.rejects(w.connect(true,1),/version 1/);
    await assert.rejects((await w.connect()).signTransaction(wire),/Reconnect/);
    const signer=await w.connect(true);
    assert.equal((await signer.signTransaction(wire))[2],55);
    mock.features['solana:signTransaction'].signTransaction=async({transaction})=>{
      transaction[66]=44;
      return [{signedTransaction:transaction}];
    };
    await assert.rejects(signer.signTransaction(wire),/different transaction/);
    const feature=mock.features['solana:signTransaction'];
    feature.supportedTransactionVersions=[0,1];
    const v1=await w.connect(true,1);
    const bid=Uint8Array.of(0x81,1,...new Array(170).fill(0));
    await assert.rejects(v1.signTransaction(wire),/format/);
    await assert.rejects(signer.signTransaction(bid),/format/);
    await assert.rejects(v1.signTransaction(bid),/different transaction/);
    feature.signTransaction=async({transaction})=>{
      transaction[transaction.length-1]=55;
      return [{signedTransaction:transaction}];
    };
    assert.equal((await v1.signTransaction(bid)).at(-1),55);
    mock.accounts=[];
    await assert.rejects(signer.signTransaction(wire),/Reconnect/);
    account.chains=['solana:mainnet'];
    await assert.rejects(w.connect(true),/devnet/);
  }
});

test('operator resumes partial openings and separate activation using verified program records',async()=>{
  const {reconcile,resume} = require('./settlement.cjs');
  let now=1;
  const r=new Room({signed:true,format:'sprint',bots:false,clock:()=>now});
  for (const [id,user] of ['a','b','c'].entries()) {
    const a=player(user);
    a.call(r,'join');
    a.login(r);
    a.submit(r,await a.bid(r,id,22));
  }
  const p=r.pool;
  now=r.close;
  p.time(now);
  const bids=[...r.orders.values()];
  const read=()=>p.vm.getAccount(String(p.season));
  const records=()=>bids.map(b=>p.vm.getAccount(String(p.address(b.player,b.id))));
  const plan=(s=read(),rows=records())=>reconcile(s,rows,String(p.host.publicKey),now);
  p.open(bids[0]);
  assert.equal(plan().open.length,2);
  assert.throws(()=>plan(read(),records().slice(1)),/Incomplete/);
  assert.throws(()=>plan({...read(),programAddress:'bad'}),/Invalid/);
  assert.throws(()=>plan(read(),records().map(a=>({...a,address:'bad'}))),/duplicate/);
  p.open(bids[1]);
  p.open(bids[2]);
  p.send(p.host,[p.settlement(bids[0])]);
  assert.equal(plan().activate.length,1);
  assert.equal(plan().settle.length,2);
  resume(p,bids,now);
  const after=p.economics();
  assert.equal(plan().activate.length,0);
  assert.equal(plan().settle.length,0);
  r.sync();
  assert.deepEqual(p.economics(),after);
  assert.equal(r.winners.size,3);
});

test('wallet switching verifies the replacement before changing ownership and locks at the first bid',async()=>{
  const room=new Room({signed:true,format:'sprint',bots:false,clock:()=>100});
  const first=player('alice'), second=player('alice'), other=player('bob');
  first.call(room,'join');
  other.call(room,'join');
  first.login(room);
  other.login(room);
  const stale=await first.bid(room,0,8);
  second.call(room,'challenge',{address:second.address});
  assert.throws(()=>second.call(room,'verify',{signature:'ff'.repeat(64)}),/signature/);
  assert.equal(first.call(room,'state').identity.address,first.address);
  assert.throws(()=>other.login(room,'alice'),/original browser/);
  assert.equal(first.call(room,'state').identity.address,first.address);
  const switched=second.login(room);
  assert.equal(switched.identity.address,second.address);
  assert.equal(room.players.get('alice').publicKey.toString(),second.address);
  assert.equal(room.identity.bound.has(first.address),false);
  assert.throws(()=>first.submit(room,stale),/expired/);
  second.submit(room,await second.bid(room,0,9));
  assert.throws(()=>first.login(room),/original bidding wallet/);
  assert.equal(second.call(room,'state').identity.address,second.address);
  second.call(room,'disconnect');
  assert.throws(()=>first.login(room),/original bidding wallet/);
  assert.equal(second.login(room).mine.length,1);
});

test('late wallet discovery deduplicates providers and listens for account removal without prompting',async t=>{
  global.window=new EventTarget();
  window.CustomEvent=CustomEvent;
  t.after(()=>delete global.window);
  let api,changed,disconnects=0,notifications=0;
  window.addEventListener('wallet-standard:app-ready',e=>{api=e.detail});
  const {wallets,watchProviders}=await import('./public/wallet.mjs?discovery');
  const stop=watchProviders(()=>notifications++);
  const account={address:'active'};
  const provider={name:'Solflare',accounts:[account],features:{
    'standard:connect':{connect:()=>assert.fail('Unexpected connection')},
    'standard:disconnect':{disconnect:()=>disconnects++},
    'standard:events':{on:(_,handler)=>{changed=handler;return ()=>{changed=null}}},
    'solana:signMessage':{signMessage:()=>assert.fail('Unexpected signature')},
    'solana:signTransaction':{supportedTransactionVersions:[0],signTransaction:()=>{}},
  }};
  window.solflare={connect:()=>{},signMessage:()=>{}};
  const unregister=api.register(provider,{...provider,name:'SOLFLARE',features:{...provider.features,'solana:signTransaction':undefined}});
  assert.equal(notifications,1);
  const choices=wallets();
  assert.equal(choices.length,1);
  assert.equal(choices[0].canSign,true);
  let removed=false;
  const off=choices[0].watch(account.address,()=>{removed=true});
  changed({accounts:[{address:'other'},account]});
  assert.equal(removed,false);
  changed({accounts:[]});
  assert.equal(removed,true);
  off();
  assert.equal(changed,null);
  await choices[0].disconnect();
  assert.equal(disconnects,1);
  unregister();
  stop();
  assert.equal(notifications,2);
  assert.equal(wallets().length,1);
  assert.ok(!wallets()[0].canSign);
});
