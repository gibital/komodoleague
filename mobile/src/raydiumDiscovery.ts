import { type Connection, PublicKey } from '@solana/web3.js';
import { isManualCpmm, RAYDIUM_CPMM_DEVNET } from './devnetTokens.ts';

type Reader = Pick<Connection, 'getGenesisHash' | 'getProgramAccounts'>;
// Candidates only: each address must be re-read and validated before quoting.
export async function discoverRaydiumPools(rpc: Reader, input: PublicKey, output: PublicKey, programId = RAYDIUM_CPMM_DEVNET) {
  if (!isManualCpmm(programId)) throw new Error('Unsupported CPMM program');
  if (input.equals(output) || input.equals(PublicKey.default) || output.equals(PublicKey.default)) throw new Error('Choose two distinct mints');
  if (await rpc.getGenesisHash() !== 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG') throw new Error('RPC is not Solana devnet');
  const search = (first: PublicKey, second: PublicKey) => rpc.getProgramAccounts(programId, {
    commitment:'confirmed', withContext:true, dataSlice:{offset:0,length:0},
    filters:[{dataSize:637},{memcmp:{offset:168,bytes:first.toBase58()}},{memcmp:{offset:200,bytes:second.toBase58()}}],
  });
  const responses = await Promise.all([search(input,output),search(output,input)]);
  const pools = new Map<string, PublicKey>();
  for (const response of responses) {
    if (!Number.isSafeInteger(response.context?.slot) || response.context.slot < 0 || !Array.isArray(response.value) || response.value.length > 100) throw new Error('Invalid pool discovery response');
    for (const item of response.value) {
      if (!item.account.owner.equals(programId) || item.account.executable || item.pubkey.equals(PublicKey.default)) throw new Error('Invalid pool candidate');
      pools.set(item.pubkey.toBase58(),item.pubkey);
    }
  }
  if (pools.size > 100) throw new Error('Too many pools');
  return { pools:[...pools.values()].sort((a,b)=>a.toBase58().localeCompare(b.toBase58())), slots:responses.map(response=>response.context.slot) };
}
