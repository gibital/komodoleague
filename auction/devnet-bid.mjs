// One v1 transaction. Both proof accounts are created, verified, consumed and
// closed in the bidder's transaction. No operator signature or separate rent deposit.
import {
  address, createAddressWithSeed, getAddressEncoder, appendTransactionMessageInstructions,
  createTransactionMessage, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash,
  assertIsTransactionWithinSizeLimit, compileTransaction, pipe, estimateResourceLimitsFactory,
  setTransactionMessageComputeUnitLimit, setTransactionMessageLoadedAccountsDataSizeLimit,
} from '@solana/kit';
import { walletInstructions } from './wallet-message.mjs';
import { operator, program } from './config.mjs';

const system = address('11111111111111111111111111111111');
const verifier = address('ZkE1Gama1Proof11111111111111111111111111111');
const key = getAddressEncoder();
const bytes = new TextEncoder();
const proofs = [
  { field:'range', kind:6, space:297, length:936 },
  { field:'validity', kind:9, space:193, length:320 },
];
const u64 = n => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0,BigInt(n),true);
  return b;
};
export async function contextRents(rpc) {
  const entries = await Promise.all(proofs.map(async ({space})=>
    [space, Number(await rpc.getMinimumBalanceForRentExemption(BigInt(space)).send())]));
  return Object.fromEntries(entries);
}

export async function devnetBidInstructions(state,owner,body,rents) {
  if (state.cluster !== 'devnet' || state.host !== operator || state.tick !== 1000000 ||
      !state.signed || state.latest !== body.previous || owner === operator)
    throw Error('Expected the current devnet bidder and season.');
  const payer = address(owner);
  const contexts = [], instructions = [];
  for (const {field,kind,space,length} of proofs) {
    const proof = await proofContext(payer,kind,space,length,body[field],rents[space],field);
    contexts.push(proof.target);
    instructions.push(...proof.instructions);
  }
  const bid = await walletInstructions(state,payer,'bid',body,contexts,payer);
  return {...bid,contexts,instructions:[...instructions,...bid.instructions]};
}

function message(owner,lifetime,instructions) {
  return pipe(createTransactionMessage({version:1}),
    m=>setTransactionMessageFeePayer(address(owner),m),
    m=>setTransactionMessageLifetimeUsingBlockhash(lifetime,m),
    m=>appendTransactionMessageInstructions(instructions,m));
}

export async function estimateDevnetLimits(rpc,owner,lifetime,instructions,minContextSlot) {
  const estimate = estimateResourceLimitsFactory({rpc});
  const limits = await estimate(message(owner,lifetime,instructions),{commitment:'confirmed',minContextSlot});
  return {
    compute:Math.ceil(limits.computeUnitLimit * 1.15),
    loaded:Math.ceil(Number(limits.loadedAccountsDataSizeLimit)/32768)*32768,
  };
}

export function compileDevnetTransaction(owner,lifetime,instructions,{compute,loaded}) {
  if (!Number.isSafeInteger(compute) || compute<=0 || compute>1400000 ||
      !Number.isSafeInteger(loaded) || loaded<=0 || loaded>67108864) throw Error('Invalid transaction limits.');
  const tx = compileTransaction(pipe(message(owner,lifetime,instructions),
    m=>setTransactionMessageComputeUnitLimit(compute,m),
    m=>setTransactionMessageLoadedAccountsDataSizeLimit(loaded,m)));
  assertIsTransactionWithinSizeLimit(tx);
  return tx;
}

async function proofContext(payer,kind,space,length,hex,rent,field) {
  if (typeof hex !== 'string' || hex.length !== 2*length || !/^[0-9a-f]+$/.test(hex))
    throw Error('Invalid '+field+' proof.');
  if (!Number.isSafeInteger(rent) || rent <= 0 || rent > 5000000) throw Error('Unexpected proof rent.');
  const proof = Uint8Array.from(hex.match(/../g),s=>parseInt(s,16));
  const data = Uint8Array.of(kind,...proof);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  const seed = Array.from(hash.slice(0,16),b=>b.toString(16).padStart(2,'0')).join('');
  const target = await createAddressWithSeed({baseAddress:payer,programAddress:verifier,seed});
  // SystemInstruction::CreateAccountWithSeed, with fee payer as base.
  const instructions = [{
    programAddress:system, accounts:[{address:payer,role:3},{address:target,role:1}],
    data:Uint8Array.of(3,0,0,0,...key.encode(payer),...u64(seed.length),...bytes.encode(seed),
      ...u64(rent),...u64(space),...key.encode(verifier)),
  },{
    programAddress:verifier, accounts:[{address:target,role:1},{address:payer,role:0}],data,
  }];
  return {target,instructions};
}

// Verify an opening and return its account rent in the same transaction.
export async function revealInstructions(season,bid,opening,rent) {
  const {target,instructions} = await proofContext(operator,1,129,192,opening.proof,rent,'opening');
  const disc = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes.encode('global:reveal')));
  return [...instructions, {
    programAddress:program, accounts:[{address:address(season),role:1},{address:address(bid),role:1},{address:target,role:0}],
    data:Uint8Array.of(...disc.slice(0,8),...u64(opening.ticks)),
  }, {
    programAddress:verifier, accounts:[{address:target,role:1},{address:operator,role:1},{address:operator,role:2}],
    data:Uint8Array.of(0),
  }];
}
