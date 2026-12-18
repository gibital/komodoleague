// Local-only continuation of an unsigned RPC simulation. The scratch VM has
// its own blockhash and clock. No network keys, signatures or RPC transport.
const assert = require('node:assert/strict');
const {createRequire} = require('node:module');
const {join} = require('node:path');
const local = createRequire(join(__dirname,'../tests/vault/package.json'));
const {LiteSVM,FailedTransactionMetadata} = local('litesvm');
const {Transaction} = local('@solana/web3.js');
const {getTransactionDecoder} = require('@solana/kit');
const {Pool} = require('./chain.cjs');
const seats = require('./seats.cjs');
const {program} = require('./config.mjs');

class Replay extends Pool {
  // Both identities are public keys from the simulated RPC state. The scratch
  // VM checks instruction signer roles but cannot attest to wallet approval.
  send(payer,ixs) {
    this.vm.expireBlockhash();
    const tx = new Transaction({feePayer:payer.publicKey,recentBlockhash:this.vm.latestBlockhash()}).add(...ixs);
    const wire=tx.serialize({requireAllSignatures:false,verifySignatures:false});
    const result=this.vm.sendTransaction(getTransactionDecoder().decode(wire));
    if (result instanceof FailedTransactionMetadata) throw Error(result.meta().logs().slice(-7).join(' '));
  }
}

function replay({commands,host,bidder,reader,secret,rules,accounts,rent}) {
  const vm = new LiteSVM().withSigverify(false).withTransactionHistory(0n);
  const localRent=vm.getRent();
  const rate=rent/(154n+128n);
  assert(rate>0n && rate<100000n);
  localRent.lamportsPerByteYear=rate;
  localRent.exemptionThreshold=1;
  vm.setRent(localRent);
  assert.equal(vm.minimumBalanceForRentExemption(154n),rent);
  vm.addProgramFromFile(program,join(__dirname,'../programs/komodo-auction/target/deploy/komodo_auction.so'));
  seats.install(vm);
  const pool=Object.assign(Object.create(Replay.prototype),commands,{
    vm,host:{publicKey:host},developer:{publicKey:host},reader:{reader,secret},
  });
  pool.time(rules.close-1);
  const keys=[pool.season,pool.wallet(bidder),pool.address(bidder,0)];
  for(const [i,key] of keys.entries()) {
    const {data,owner,executable,lamports}=accounts[i];
    assert.equal(owner,program);
    const bytes=Buffer.from(data[0],'base64');
    vm.setAccount({address:String(key),data:bytes,programAddress:owner,space:BigInt(bytes.length),executable,lamports});
  }
  vm.airdrop(String(host),1000000000n);
  vm.airdrop(String(bidder.publicKey),1000000000n);
  // Paper seasons need three distinct winners. Add two more winners and
  // a rival on egg zero to exercise the second-price split on the imported bid.
  const orders=[{id:0,player:bidder}];
  for(const [id,ticks] of [[1,14],[2,16],[0,6]]) {
    const player=pool.player();
    pool.fund(player,45);
    orders.push(pool.bid(player,id,ticks));
  }
  pool.time(rules.close);
  for (const bid of orders) pool.open(bid);
  for (const bid of orders) pool.settle(bid);
  const result=pool.result(orders[0]);
  assert.equal(result.outcome,'won');
  assert.equal(result.max,19);
  assert.equal(result.price,7);
  assert.equal(result.trading,12);
  assert.equal(pool.result(orders[3]).outcome,'lost');
  const verify=()=>seats.verifyPaper(pool,keys[2],bidder,0,12000000n);
  const {seat,native,end}=verify();
  const mix=[['SOL',5000],['USDC',3000],['SKR',2000]];
  pool.send(bidder,[seats.allocatePaper(bidder.publicKey,seat,rules.catalog,mix)]);
  assert.deepEqual(verify().allocation,[[0,5000],[1,3000],[2,2000]]);
  const balance=k=>vm.getBalance(String(k));
  const winners=orders.slice(0,3).map(o=>o.player.publicKey);
  pool.time(end);
  const before=winners.map(balance);
  const prize=pool.data(pool.season).readBigUInt64LE(1944);
  assert.equal(prize,7000000n);
  pool.payout(winners);
  assert.deepEqual(winners.map((w,i)=>balance(w)-before[i]),[14n,5n,1n].map(n=>prize*n/20n));
  const refund=balance(native)+balance(seat), prior=balance(bidder.publicKey);
  pool.send(bidder,[seats.releasePaper(bidder.publicKey,seat)]);
  assert.equal(balance(bidder.publicKey)-prior,refund-5000n);
  console.log('LiteSVM continuation passed · 3 winners, 12 ticks in the first vault, 50/30/20 allocation, 70/25/5 payout and collateral release.');
}
module.exports={replay};
