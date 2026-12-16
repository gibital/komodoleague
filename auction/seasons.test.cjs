const test = require('node:test');
const assert = require('node:assert/strict');
const { Pool, TICK } = require('./chain.cjs');
const seats = require('./seats.cjs');
const catalog = { coins: require('./practice-coins.json') };
const rules = { tick: 1000000n, selection: 300, trading: 2400, snapshot: 300, catalog };
const balance = (p, key) => p.vm.getBalance(String(key));
const state = (p, bid) => seats.verifyPaper(p, p.address(bid.player, bid.id), bid.player, bid.id,
  BigInt(p.result(bid).trading * 4) * p.tick / 4n);
function participants(p, prior) {
  return Array.from({ length: 5 }, (_, i) => {
    const w = p.player(prior?.[i]);
    p.fund(w, 45);
    return w;
  });
}
function enter(p, wallets) {
  return [35,21,15,10,2].map((n,i) => p.bid(wallets[i], i % 3, n));
}
function settle(p, bids) {
  bids.forEach(b => p.open(b));
  bids.forEach(b => p.settle(b));
}
test('two live seasons share an operator, wallet and egg without sharing escrow, rights or deadlines', () => {
  const a = new Pool(900,960,0,rules);
  const b = new Pool(1200,1260,0,{ ...rules, tick:TICK, operator:a, snapshot:600, trading:3600 });
  assert.equal(a.vm,b.vm);
  assert.notEqual(String(a.season),String(b.season));
  assert.throws(() => new Pool(300,360,0,{ ...rules, operator:a, id:a.id }));
  const wa = participants(a);
  const wb = participants(b,wa);
  assert.equal(String(wa[0].publicKey),String(wb[0].publicKey));
  assert.equal(balance(b,b.wallet(wb[0]))-balance(a,a.wallet(wa[0])),45n*(TICK-rules.tick));
  const aa = enter(a,wa);
  assert.throws(() => b.lock(wb[0],0,a.prepare(wa[0],1,0,aa[0])));
  const bb = enter(b,wb);
  a.time(300);
  assert.equal(a.snapshot(),83);
  assert.throws(() => b.snapshot());
  a.time(600);
  assert.equal(b.snapshot(),83);
  const escrowB = balance(b,b.season);
  a.time(900);
  assert.throws(() => b.open(bb[0]));
  aa.forEach(x => a.open(x));
  const bad = a.settlement(aa[0]);
  bad.keys[2].pubkey = b.address(wb[0],0);
  assert.throws(() => a.send(a.host,[bad]));
  aa.forEach(x => a.settle(x));
  assert.equal(a.result(aa[0]).trading,24);
  const sa = state(a,aa[0]);
  assert.equal(sa.initial,24000000n);
  assert.equal(sa.start,1200);
  assert.equal(sa.end,3600);
  a.withdraw(wa[3]);
  assert.throws(() => b.withdraw(wb[3]));
  assert.equal(balance(b,b.season),escrowB);
  bb[0] = b.bid(wb[0],0,36,bb[0]);
  a.time(1200);
  settle(b,bb);
  const sb = state(b,bb[0]);
  assert.notEqual(String(sa.seat),String(sb.seat));
  assert.equal(sb.initial,2500000000n);
  assert.equal(sb.end,5100);
  const choice = [['SOL',5500],['USDC',4500]];
  const allocate = s => a.send(wa[0],[seats.allocatePaper(wa[0].publicKey,s.seat,catalog,choice)]);
  assert.throws(() => allocate(sa));
  allocate(sb);
  assert.deepEqual(state(b,bb[0]).allocation,[[0,5500],[1,4500]]);
  assert.deepEqual(state(a,aa[0]).allocation,[[0,3334],[1,3333],[2,3333]]);
  const owners = wa.slice(0,3).map(p => p.publicKey);
  a.time(3599);
  assert.throws(() => a.payout(owners));
  a.time(3600);
  const before = owners.map(key => balance(a,key));
  a.atomic(() => a.payout(owners));
  assert.equal(a.vm,b.vm);
  assert.equal(a.economics().paid,true);
  assert.equal(b.economics().paid,false);
  const prize = BigInt(a.economics().prizeUnits * Number(a.tick)/4);
  assert.deepEqual(owners.map((k,i) => balance(a,k)-before[i]),[14n,5n,1n].map(n => prize*n/20n));
  assert.throws(() => a.payout(owners));
  assert.throws(() => b.payout(owners));
  const release = (wallet,s) => a.send(wallet,[seats.releasePaper(wallet.publicKey,s.seat)]);
  assert.throws(() => release(wa[0],sb));
  assert.throws(() => release(wa[1],sa));
  const refund = balance(a,sa.native)+balance(a,sa.seat);
  const old = balance(a,owners[0]);
  release(wa[0],sa);
  assert.equal(balance(a,owners[0])-old,refund-5000n);
  assert.throws(() => release(wa[0],sa));
  assert.equal(state(b,bb[0]).initial,sb.initial);
  a.time(5100);
  // Owners can recover capital even if the operator has not posted standings.
  release(wb[0],sb);
  b.payout(owners.reverse());
  assert.equal(b.economics().paid,true);
  const c = new Pool(6000,6060,5100,{...rules,operator:a});
  settleAfterClose(c,enter(c,participants(c,wa)));
  assert.equal(c.economics().paid,false);
  assert.equal(a.economics().paid,true);
});
function settleAfterClose(p, bids) {
  p.time(p.close);
  settle(p,bids);
}
test('paper portfolios bind the catalog and owner without minting practice assets or enabling swaps', () => {
  const p = new Pool(900,960,0,rules);
  const w = participants(p);
  const bids = enter(p,w);
  p.time(p.close);
  bids.forEach(b=>p.open(b));
  const bid = p.address(w[0],0);
  const classic = seats.activate(p.host.publicKey,p.season,bid,p.settlement(bids[0]).programId);
  assert.throws(() => p.send(p.host,[p.settlement(bids[0]),classic]));
  bids.forEach(b=>p.settle(b));
  const {seat,usdc} = seats.addresses(bid);
  assert.equal(p.vm.getAccount(String(usdc)).exists,false);
  const save = (entries,owner=w[0],list=catalog) =>
    p.send(owner,[seats.allocatePaper(owner.publicKey,seat,list,entries)]);
  const good = [['USDC',100],['SOL',4900],['SKR',5000]];
  const other = {coins:catalog.coins.slice(0,3)};
  assert.throws(()=>save(good,w[1]));
  assert.throws(()=>save(good,w[0],other));
  assert.throws(()=>save([['USDC',5000],['USDC',5000]]));
  assert.throws(()=>save([['SKR',5000],['USDC',5000]]));
  assert.throws(()=>save([['SOL',99],['USDC',9901]]));
  assert.throws(()=>save([['SOL',5000],['USDC',5100]]));
  assert.throws(()=>p.send(w[0],[seats.weights(w[0].publicKey,seat,[5000,5000])]));
  save(good);
  assert.deepEqual(state(p,bids[0]).allocation,[[1,100],[0,4900],[2,5000]]);
  p.time(1200);
  assert.throws(()=>save(good));
});
test('an underfilled beta refunds deposits, raises and referrals even if one wallet won many eggs', () => {
  const p = new Pool(900,960,0,rules);
  const a = p.player(), b = p.player();
  const rent = balance(p,p.season);
  p.fund(a,45);
  const x = p.bid(a,0,10);
  p.fund(b,45,x);
  const y = p.bid(b,1,10);
  const bids = [x,p.bid(b,1,12,y),p.bid(a,2,1)];
  const dev = balance(p,p.developer.publicKey);
  settleAfterClose(p,bids);
  assert.equal(balance(p,p.developer.publicKey),dev);
  assert.equal(balance(p,p.season),rent);
  for (const bid of bids) {
    assert.equal(p.result(bid).outcome,'canceled');
    assert.throws(()=>p.send(a,[p.activation(bid)]));
    p.exit(bid);
  }
  for (const w of [a,b]) {
    assert.equal(balance(p,p.wallet(w)),45n*rules.tick+p.vm.minimumBalanceForRentExemption(154n));
    p.withdraw(w);
  }
});
test('invalid rates, inverted deadlines and empty intervals fail on chain', () => {
  for(const bad of [{tick:123n},{selection:60},{trading:0},{snapshot:0},{snapshot:86401}])
    assert.throws(()=>new Pool(900,960,0,{...rules,...bad}),/Amount|Window/);
});

const { Room, createServer } = require('./server.cjs');
const { seal } = require('./public/seal.mjs');
const { readFileSync, mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { rehearsalStore } = require('./rehearsal-store.cjs');
const wasm = new WebAssembly.Module(readFileSync(join(__dirname,'prover/target/wasm32-wasip1/release/komodo-proof.wasm')));

test('one hour sprint survives a restart, trades on paper and pays the scaled prize after 720 marks', async t => {
  const directory = mkdtempSync(join(require('node:os').tmpdir(),'kl-season-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  let now = 3000;
  const clock = () => now;
  let room = new Room({bots:false,format:'sprint',clock,marketDir:null});
  assert.equal(room.end-now,3600);
  for(const [i,n] of [35,21,15,10,2].entries()) {
    const state = room.handle('p'+i,'join');
    const {request} = await seal(state,i%3,n,()=>null,wasm);
    room.handle('p'+i,'bid',request);
  }
  const play = (action,body) => room.handle('p0',action,body);
  now = room.close;
  const winner = play('practice').mine[0];
  assert.equal(winner.initial,'2400000000');
  assert.equal(winner.collateral,'24000000');
  play('portfolio',{id:0,revision:0,allocations:[['SOL',3000],['USDC',6000],['SKR',1000]]});
  const {native} = seats.addresses(room.pool.address(room.players.get('p0'),0));
  const locked = balance(room.pool,native);
  now = room.tradingStart;
  const start = play('state');
  assert.equal(start.mine[0].holdings.SOL,'720000000');
  const {preview} = play('quote',{id:0,side:'SOL',to:'USDC',amount:'100000000'});
  assert.equal(play('swap',{id:0,key:preview.key}).mine[0].holdings.SOL,'620000000');
  play('trade',{id:0,revision:0,command:'add',side:'SOL',to:'USDC',percent:10,interval:2,
    runs:2,trigger:'schedule',threshold:0,lookback:1});
  rehearsalStore(directory,Room,clock).save(room);
  room = rehearsalStore(directory,Room,clock).rooms.get(room.id);
  now += 1200;
  const halfway = play('practice');
  assert.equal(halfway.league.hour,360);
  assert.equal(halfway.mine[0].holdings.SOL,'502200000');
  assert.equal(balance(room.pool,native),locked);
  now = room.end;
  const end = play('state');
  assert.equal(end.league.hour,720);
  assert.equal(room.observations.get(0).length,721);
  assert.equal(end.economics.paid,true);
  assert.equal(end.podium.reduce((sum,r)=>sum+r.lamports,0),end.economics.prizeUnits*250000);
  assert.ok(end.podium.every(row=>row.nft.uri.startsWith('/awards/'+room.id+'/')));
  assert.equal(balance(room.pool,native),locked);
});
test('My seasons only lists the current browser and returns to the right rehearsal',async t=>{
  let now=1000;
  const server=createServer({clock:()=>now});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const client=()=>{
    let cookie;
    return async (action,body={})=>{
      const response=await fetch(origin+'/'+action,{method:'POST',headers:{
        origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
      cookie=response.headers.get('set-cookie').split(';')[0];
      assert.equal(response.status,200);
      return response.json();
    };
  };
  const me=client(), other=client();
  const a=await me('create',{format:'sprint',bots:false});
  const {request}=await seal(a,0,5,()=>null,wasm);
  await me('bid',{...request,room:a.room});
  now++;
  const b=await me('create',{format:'beta',bots:false});
  assert.equal(b.close-now,86400);
  assert.deepEqual((await me('seasons')).seasons.map(s=>s.id),[b.room,a.room]);
  assert.deepEqual((await other('seasons')).seasons,[]);
  assert.equal((await me('join',{room:a.room})).mine[0].id,0);
  assert.equal((await me('join',{room:b.room})).mine.length,0);
  const closed=await me('advance',{room:a.room});
  assert.equal(closed.canceled,true);
  assert.equal(closed.economics.prizeUnits,0);
  assert.deepEqual((await me('seasons')).seasons.map(s=>s.phase),['Bidding','Canceled']);
});
