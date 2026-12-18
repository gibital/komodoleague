// Private server adapter for an authenticated seat. Never accepts a caller's
// instruction list. Only a wallet signature over the simulated bytes can leave.
import {
  getAddressEncoder, getBase64EncodedWireTransaction, getSignatureFromTransaction,
  getTransactionDecoder, getTransactionEncoder, assertIsSignature,
} from '@solana/kit';
import { ed25519 } from '@noble/curves/ed25519';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { program } from './config.mjs';
import { compileDevnetTransaction, contextRents, devnetBidInstructions, estimateDevnetLimits } from './devnet-bid.mjs';

const commitment='confirmed';
const key=a=>Buffer.from(getAddressEncoder().encode(a));
async function checkNetwork(rpc) {
  if (await rpc.getGenesisHash().send()!=='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG')
    throw Error('Devnet required.');
}
function account(raw,name,size) {
  const disc=createHash('sha256').update('account:'+name).digest().subarray(0,8);
  if (raw?.owner!==program || raw.executable || raw.data?.[1]!=='base64')
    throw Error('Invalid '+name+' owner or encoding.');
  const b=Buffer.from(raw.data[0],'base64');
  if (b.length!==size || !b.subarray(0,8).equals(disc)) throw Error('Invalid '+name+' layout.');
  return b;
}

export function checkBidSimulation(result,plan,state,owner,id) {
  if (result.err!==null || result.accounts?.length!==5) throw Error('Devnet bid simulation failed.');
  const [season,wallet,bid,...contexts]=result.accounts;
  const s=account(season,'Season',2147);
  const w=account(wallet,'Wallet',154);
  const b=account(bid,'Bid',203);
  if (!s.subarray(8,40).equals(key(state.host)) || s.subarray(2049,2065).toString('hex')!==state.room ||
      s.readBigUInt64LE(2065)!==1000000n || s.subarray(56,88).toString('hex')!==state.reader ||
      s[2129]<3 || s[2146]!==0 || !w.subarray(8,40).equals(key(plan.season)) ||
      !w.subarray(40,72).equals(key(owner)) || w.readBigUInt64LE(72)!==45n ||
      !b.subarray(8,72).equals(w.subarray(8,72)) || b[72]!==id ||
      b.readBigUInt64LE(137)===0n || b.readBigUInt64LE(145)!==0n || b[169]!==0)
    throw Error('Unexpected devnet auction, wallet or bid.');
  if (contexts.some(a=>a!==null && (a.lamports!==0n || a.space!==0n ||
      a.owner!=='11111111111111111111111111111111'))) throw Error('Temporary rent was not returned.');
  if (typeof result.fee!=='bigint' || result.fee<=0n ||
      typeof result.preBalances?.[0]!=='bigint' || typeof result.postBalances?.[0]!=='bigint')
    throw Error('Missing fee or balance information.');
  return {fee:result.fee, debit:result.preBalances[0]-result.postBalances[0]};
}

// Safe to call again after an interrupted HTTP request. An absent signature
// is not proof of failure, so callers must not create a replacement bid.
export async function bidStatus(rpc,signature) {
  assertIsSignature(signature);
  await checkNetwork(rpc);
  const {value:[row]}=await rpc.getSignatureStatuses([signature],{searchTransactionHistory:true}).send();
  const confirmed=['confirmed','finalized'].includes(row?.confirmationStatus);
  return {signature,status:!confirmed?'pending':row.err===null?'confirmed':'failed'};
}

export async function prepareDevnetBid(rpc,state,owner,body) {
  await checkNetwork(rpc);
  const rents=await contextRents(rpc);
  const plan=await devnetBidInstructions(state,owner,body,rents);
  const {context,value:lifetime}=await rpc.getLatestBlockhash({commitment}).send();
  const minContextSlot=context.slot;
  const limits=await estimateDevnetLimits(rpc,owner,lifetime,plan.instructions,minContextSlot);
  const tx=compileDevnetTransaction(owner,lifetime,plan.instructions,limits);
  const addresses=[plan.season,plan.recipient,plan.bid,...plan.contexts];
  const {value}=await rpc.simulateTransaction(getBase64EncodedWireTransaction(tx),{
    commitment,minContextSlot,sigVerify:false,encoding:'base64',accounts:{encoding:'base64',addresses},
  }).send();
  const {fee,debit}=checkBidSimulation(value,plan,state,owner,body.id);
  const rent=space=>rpc.getMinimumBalanceForRentExemption(BigInt(space)).send();
  const deposit=state.latest?0n:45000000n;
  const accountRent=(state.latest?0n:await rent(154))+
    (state.mine.some(row=>row.id===body.id)?0n:await rent(203));
  if (debit!==deposit+accountRent+fee) throw Error('Unexpected wallet debit.');
  let used=false;
  const review=Object.freeze({cluster:'devnet',owner,recipient:plan.recipient,season:plan.season,
    egg:body.id,deposit,accountRent,temporaryRent:BigInt(rents[297]+rents[193]),
    submissionFeeFromEscrow:1000000n,fee,debit,lastValidBlockHeight:lifetime.lastValidBlockHeight});
  return {
    review, wire:getTransactionEncoder().encode(tx),
    async submit(signedBytes) {
      if (used) throw Error('Already submitted. Check the signature before retrying.');
      if (!(signedBytes instanceof Uint8Array) || signedBytes.length!==tx.messageBytes.length+64)
        throw Error('Invalid signed bid.');
      const signed=getTransactionDecoder().decode(Uint8Array.from(signedBytes));
      const sig=signed.signatures[owner];
      if (!sig || !Buffer.from(tx.messageBytes).equals(signed.messageBytes) ||
          !ed25519.verify(sig,tx.messageBytes,key(owner),{zip215:false}))
        throw Error('Wallet signature or transaction changed.');
      const signature=getSignatureFromTransaction(signed);
      // Reserve synchronously so two simultaneous HTTP requests cannot race.
      used=true;
      await checkNetwork(rpc);
      const height=await rpc.getBlockHeight({commitment,minContextSlot}).send();
      if (height>lifetime.lastValidBlockHeight) throw Error('Bid approval expired before broadcast.');
      const encoded=getBase64EncodedWireTransaction(signed);
      try {
        const received=await rpc.sendTransaction(encoded,{
          encoding:'base64',minContextSlot,preflightCommitment:commitment,skipPreflight:false,
        }).send();
        if (received!==signature) return {status:'pending',signature};
        for (let i=0;i<6;i++) {
          if (i) await delay(500);
          const outcome=await bidStatus(rpc,signature);
          if (outcome.status!=='pending') return outcome;
        }
      } catch { /* The relay might have accepted the bid before disconnecting. */ }
      return {status:'pending',signature};
    },
  };
}
