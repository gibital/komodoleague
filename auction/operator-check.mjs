// Read-only recovery check. Never access wallet credentials or print sealed bids.
import { address, createSolanaRpc } from '@solana/kit';
import { operator, program } from './config.mjs';
import { reconcile } from './settlement.cjs';

const rpc = createSolanaRpc('https://api.devnet.solana.com');
if (await rpc.getGenesisHash().send() !== 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG')
  throw Error('Devnet required');
const config = {commitment:'confirmed', encoding:'base64', withContext:true};
const match = bytes=>({memcmp:{offset:8n,bytes,encoding:'base58'}});
const convert = ({pubkey,account})=>{
  if (account.data[1] !== 'base64') throw Error('Unexpected account encoding');
  return {address:address(pubkey), programAddress:account.owner, executable:account.executable,
    data:Buffer.from(account.data[0],'base64')};
};
const deployed = await rpc.getAccountInfo(program,{encoding:'base64',commitment:'confirmed',
  dataSlice:{offset:0,length:0}}).send();
if (!deployed.value) {
  console.log('Devnet auction program is undeployed. No seasons to reconcile.');
} else {
  if (!deployed.value.executable) throw Error('Invalid devnet auction program');
  const seasons = await rpc.getProgramAccounts(program,{...config,
    filters:[{dataSize:2147n},match(operator)]}).send();
  console.log('Devnet seasons',seasons.value.length);
  for (const item of seasons.value) {
    const season=convert(item);
    const bids=await rpc.getProgramAccounts(program,{...config,minContextSlot:seasons.context.slot,
      filters:[{dataSize:203n},match(season.address)]}).send();
    const chainTime=await rpc.getBlockTime(bids.context.slot).send();
    if (chainTime == null) throw Error('Unable to verify cluster time');
    const plan=reconcile(season,bids.value.map(convert),operator,Number(chainTime));
    console.log({season:season.address,phase:plan.phase,openings:plan.open.length,
      settlements:plan.settle.length,activations:plan.activate.length});
  }
}
