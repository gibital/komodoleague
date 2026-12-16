// Read the authoritative program state before resuming work. No plaintext
// maxima or reader secrets are needed to decide which instructions remain.
const {createHash} = require('node:crypto');
const {PublicKey} = require('node:module').createRequire(
  require('node:path').join(__dirname,'../tests/vault/package.json'))('@solana/web3.js');
const {program} = require('./config.mjs');
const programKey = new PublicKey(program);
const pda = (name,...seeds)=>PublicKey.findProgramAddressSync([Buffer.from(name),...seeds],programKey)[0];
const discriminator = name=>createHash('sha256').update('account:'+name).digest().subarray(0,8);
function decode(record,name,size) {
  if (!record || record.programAddress !== program || record.executable || record.data.length !== size)
    throw Error('Invalid '+name+' account');
  const data=Buffer.from(record.data);
  if (!data.subarray(0,8).equals(discriminator(name))) throw Error('Invalid '+name+' discriminator');
  return data;
}

function reconcile(record,bids,operator,now) {
  const s=decode(record,'Season',2147);
  const host=s.subarray(8,40);
  const season=pda('season',host,s.subarray(2049,2065));
  if (String(season)!==record.address || String(new PublicKey(host))!==operator)
    throw Error('Unexpected season or operator');
  const close=Number(s.readBigInt64LE(40)), deadline=Number(s.readBigInt64LE(48));
  const count=s.readBigUInt64LE(160), opened=s.readBigUInt64LE(168), settled=s.readBigUInt64LE(1936);
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(close) || !Number.isSafeInteger(deadline) ||
      deadline<=close || opened>count || settled>count || s[2146]>1) throw Error('Invalid season state');
  const addresses=new Set();
  const rows=bids.map(record=>{
    const data=decode(record,'Bid',203);
    const id=data[72], owner=data.subarray(40,72);
    const key=String(pda('bid',season.toBuffer(),owner,Buffer.of(id)));
    if (key!==record.address || addresses.has(key) || id>=30 || !data.subarray(8,40).equals(season.toBuffer()) ||
        data[169]>1 || data[194]>1) throw Error('Unexpected or duplicate bid');
    addresses.add(key);
    return {
      key, opened:data.readBigUInt64LE(145)>0n, settled:!!data[169],
      activate:data.readBigUInt64LE(161)>0n && !data[194],
    };
  });
  // Settled Bid accounts can already have been closed by their owners.
  if (BigInt(rows.length)>count || BigInt(rows.filter(b=>!b.settled).length)!==count-settled ||
      (now<deadline && BigInt(rows.filter(b=>!b.opened).length)!==count-opened))
    throw Error('Incomplete auction ledger. Refresh the season and bids together.');
  const timedOut=now>=deadline && opened<count;
  const phase=now<close?'bidding':timedOut||s[2146]?'refund':opened<count?'open':'settle';
  return {phase,close,deadline,timedOut,
    open:phase==='open'?rows.filter(b=>!b.opened).map(b=>b.key):[],
    settle:['settle','refund'].includes(phase)?rows.filter(b=>!b.settled).map(b=>b.key):[],
    activate:phase==='settle'?rows.filter(b=>b.activate).map(b=>b.key):[]};
}

function resume(pool,orders,time) {
  const bids=new Map(Array.from(orders,b=>[String(pool.address(b.player,b.id)),b]));
  const read=()=>reconcile(pool.vm.getAccount(String(pool.season)),
    Array.from(bids.keys(),key=>pool.vm.getAccount(key)),String(pool.host.publicKey),time);
  const plan=read();
  for (const key of plan.open) pool.open(bids.get(key));
  const next=plan.open.length ? read() : plan;
  if (!['settle','refund'].includes(next.phase)) throw Error('Auction still open');
  for (const key of next.settle) pool.settle(bids.get(key));
  for (const key of next.activate) pool.send(pool.host,[pool.activation(bids.get(key))]);
  return next;
}

module.exports={reconcile,resume};
