import { devnetRpc } from './devnet-rpc.mjs';
// Read-only shadow marks. Never substitute a live mark for a historical fill.
import { address, getProgramDerivedAddress } from '@solana/kit';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const feeds = Object.freeze({
  SOL:'ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
  USDC:'eaa020c61cc479712813461ce153894a96a6c00b21ed0cfc2798d1f9a9e9c94a',
  SKR:'38846ec4d0dbe808091817f5c0d6ab8058e25422348ddf97db52b6c378a93bf9',
});
const receivers = [
  ['pyt2F414BA6dPttK6RddPZUdHfapoBN24GL5wbrPCou','rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp'],
  ['pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT','rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ'],
];
const disc = createHash('sha256').update('account:PriceUpdateV2').digest().subarray(0,8);
export function decodePrice(account, receiver, symbol, now) {
  if (!account || account.owner!==receiver || account.executable) throw Error('Missing or wrong receiver');
  const bytes=Buffer.from(account.data[0],'base64');
  if (account.data[1]!=='base64'||bytes.length!==134||!bytes.subarray(0,8).equals(disc)||
      bytes[40]!==1||bytes.subarray(41,73).toString('hex')!==feeds[symbol]) throw Error('Wrong or unverified feed');
  const price=bytes.readBigInt64LE(73), confidence=bytes.readBigUInt64LE(81);
  const exponent=bytes.readInt32LE(89), published=Number(bytes.readBigInt64LE(93));
  if(!Number.isSafeInteger(now)||!Number.isSafeInteger(published)||published>now||now-published>60)
    throw Error('Stale or future price');
  if(price<=0n||confidence*100n>price||exponent < -18||exponent>0) throw Error('Unusable price or confidence');
  return {symbol,price,confidence,exponent,published};
}

export async function devnetMarks(rpc=devnetRpc()) {
  if(await rpc.getGenesisHash().send()!=='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG') throw Error('Devnet required');
  const targets=[];
  for (const [symbol,id] of Object.entries(feeds)) for(const [push,receiver] of receivers) {
    const [key]=await getProgramDerivedAddress({programAddress:address(push),seeds:[new Uint8Array(2),Buffer.from(id,'hex')]});
    targets.push({symbol,key,receiver});
  }
  const {value,context}=await rpc.getMultipleAccounts(targets.map(t=>t.key),{encoding:'base64',commitment:'confirmed'}).send();
  const now=await rpc.getBlockTime(context.slot).send();
  if(now==null || Math.abs(Date.now()/1000-Number(now))>90) throw Error('Cluster clock unavailable');
  const marks={},issues={};
  targets.forEach(({symbol,key,receiver},i)=>{
    try {
      const mark=decodePrice(value[i],receiver,symbol,Number(now));
      if(!marks[symbol]||marks[symbol].published<mark.published) marks[symbol]={...mark,key};
    } catch(e) { (issues[symbol]??=[]).push(e.message); }
  });
  for(const symbol in marks) delete issues[symbol];
  return {slot:context.slot,now:Number(now),marks,issues};
}

// Exact integer USD marks, denominated in 10^-18 dollars. No price fallback.
export function markBasket(positions, snapshot) {
  const symbols=new Set();
  let value=0n;
  for (const {symbol,units,decimals} of positions) {
    const mark=snapshot.marks[symbol];
    if (!mark || symbols.has(symbol) || !Number.isInteger(decimals) || decimals<0 || decimals>18 ||
        typeof units!=='bigint'||units<0n) throw Error('Unpriced or invalid position '+symbol);
    symbols.add(symbol);
    value+=units*mark.price*10n**BigInt(18+mark.exponent)/10n**BigInt(decimals);
  }
  return value;
}
async function check() {
  const result=await devnetMarks();
  console.log('Devnet slot',String(result.slot));
  for(const symbol of Object.keys(feeds)) console.log(symbol,result.marks[symbol] ?
    'verified · '+(result.now-result.marks[symbol].published)+'s old' : result.issues[symbol].join(' / '));
  if(Object.keys(result.issues).length)process.exitCode=1;
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) check().catch(e=>{console.error(e.message);process.exitCode=1;});
