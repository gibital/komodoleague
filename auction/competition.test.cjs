const {test} = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('./chain.cjs');
const seats = require('./seats.cjs');
const { quote } = require('./portfolio.cjs');
const { competition, allocations, bids, bankrolls, tick } = require('./competition.cjs');
const catalog = {coins:require('./practice-coins.json'), limit:30, openingRate:'100000000'};

test('paper fills use the same historical USDC marks as portfolio valuation, including submicro prices',()=>{
  const room = {pool:{replay:{prices:{SOL:[100000000000000n,75000000000000n],USDC:[1000000000000n,1000000000000n],SKR:[300000n]}}}};
  const bid = {paper:{positions:[{symbol:'SOL',units:1000000000n},{symbol:'USDC',units:1000000n},{symbol:'SKR',units:0n}]}};
  assert.equal(quote(room,bid,'SOL',1000000000n,'USDC',0,true).received,100000000n);
  assert.equal(quote(room,bid,'SOL',1000000000n,'USDC',1).received,74850000n);
  assert.equal(quote(room,bid,'USDC',1000000n,'SKR',0,true).received,33333333333333n);
});

test('three distinct owners trade for 720 hours, get performance-ranked prizes and recover collateral',()=>{
  const pool = new Pool(120,180,0,{tick,catalog,selection:120,trading:60,snapshot:60});
  const players = allocations.map(()=>pool.player());
  for (const p of players) pool.fund(p,45);
  const orders = new Map();
  for (const [n,id,amount] of bids) {
    const key = n+':'+id;
    orders.set(key,pool.bid(players[n],id,amount,orders.get(key)));
  }
  pool.time(120);
  for (const b of orders.values()) pool.open(b);
  for (const b of orders.values()) pool.settle(b);
  assert.equal(pool.result(orders.get('1:0')).outcome,'lost');
  const records=players.map((p,id)=>{
    const bid=pool.address(p,id);
    const {seat}=seats.addresses(bid);
    pool.send(p,[seats.allocatePaper(p.publicKey,seat,catalog,allocations[id])]);
    pool.withdraw(p);
    return seats.verifyPaper(pool,bid,p,id,bankrolls[id]);
  });
  const series = (start,delta)=>Array.from({length:721},(_,h)=>BigInt(start+delta*h)*100000000n);
  const replay={start:0,prices:{SOL:series(1000000,100),USDC:series(10000,0),SKR:series(1000,2)}};
  const result=competition({catalog,replay},records);
  assert.equal(result.board[0].id,2);
  assert.equal(competition({catalog,replay:{...replay,prices:{...replay.prices,SKR:series(1000,-1)}}},records).board[0].id,0);
  const winners=result.board.map(r=>players[r.id].publicKey);
  const balance=k=>pool.vm.getBalance(String(k));
  assert.throws(()=>pool.payout(winners));
  pool.time(300);
  const before=winners.map(balance);
  pool.payout(winners);
  assert.deepEqual(winners.map((k,i)=>balance(k)-before[i]),[4900000n,1750000n,350000n]);
  for (const [id,p] of players.entries()){
    const {seat,native}=records[id];
    const expected=balance(seat)+balance(native);
    const initial=balance(p.publicKey);
    pool.send(p,[seats.releasePaper(p.publicKey,seat)]);
    assert.equal(balance(p.publicKey)-initial,expected-5000n);
  }
  for (const order of orders.values()) pool.exit(order);
});

test('the batched v1 opening verifies all four proofs and refunds every proof account in one transaction',async()=>{
  // The configured host is a public address. Skip signatures only in this isolated VM.
  const {createRequire}=require('node:module');
  const local=createRequire(require('node:path').join(__dirname,'../tests/vault/package.json'));
  const {LiteSVM,FailedTransactionMetadata}=local('litesvm');
  const {PublicKey,Transaction}=local('@solana/web3.js');
  const {getTransactionDecoder}=require('@solana/kit');
  const {operator,program}=require('./config.mjs');
  const {prove}=require('./proof.cjs');
  const {revealInstructions,compileDevnetTransaction}=require('./devnet-bid.mjs');
  const vm=new LiteSVM().withSigverify(false).withTransactionHistory(0n);
  vm.addProgramFromFile(program,require('node:path').join(__dirname,'../programs/komodo-auction/target/deploy/komodo_auction.so'));
  const host={publicKey:new PublicKey(operator)};
  vm.airdrop(operator,1000000000n);
  const pool=Object.assign(Object.create(Pool.prototype),{vm,host,developer:host,reader:prove({op:'key'})});
  pool.time(0);
  const create=pool.createInstruction(host.publicKey,host.publicKey,pool.reader.reader,{
    id:'16'.repeat(16),close:120,end:210,selection:150,trading:60,snapshot:120,tick,catalog,
  });
  function execute(tx) {
    const result=vm.sendTransaction(tx);
    if(result instanceof FailedTransactionMetadata) assert.fail(result.toString());
  }
  const tx=new Transaction({feePayer:host.publicKey,recentBlockhash:vm.latestBlockhash()}).add(create);
  execute(getTransactionDecoder().decode(tx.serialize({requireAllSignatures:false,verifySignatures:false})));
  const players=allocations.map(()=>pool.player());
  for(const p of players)pool.fund(p,45);
  const orders=new Map();
  for(const [n,id,amount] of bids)orders.set(n+':'+id,pool.bid(players[n],id,amount,orders.get(n+':'+id)));
  pool.time(121);
  const instructions=[];
  for(const order of orders.values()) {
    const opening=pool.opening(order,order.ticks);
    instructions.push(...await revealInstructions(String(pool.season),String(pool.address(order.player,order.id)),
      opening,Number(vm.minimumBalanceForRentExemption(129n))));
  }
  const before=vm.getBalance(operator);
  execute(compileDevnetTransaction(operator,{blockhash:vm.latestBlockhash(),lastValidBlockHeight:100n},
    instructions,{compute:1400000,loaded:1048576}));
  assert.equal(pool.data(pool.season).readBigUInt64LE(168),4n);
  assert.equal(before-vm.getBalance(operator),5000n);
});
