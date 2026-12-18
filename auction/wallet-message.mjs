// The server and browser independently compile the exact same v0 transaction.
// A synthetic lifetime confines these signatures to a local rehearsal.
import {
  address, getAddressEncoder, getAddressDecoder, getProgramDerivedAddress,
  createTransactionMessage, appendTransactionMessageInstructions, compileTransaction,
  setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash,
  getTransactionEncoder, pipe,
} from '@solana/kit';

const auction = address('CfXbf8MSHd2NwUsfgEfvX3nvDdCVQZimF2yBP6kdfmZj');
const vault = address('8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS');
const token = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const mint = address('So11111111111111111111111111111111111111112');
const system = address('11111111111111111111111111111111');
const verifier = address('ZkE1Gama1Proof11111111111111111111111111111');
const text = s => new TextEncoder().encode(s);
const key = a => getAddressEncoder().encode(address(a));
const digest = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const hex = s => {
  if (!/^[0-9a-f]{32}$/.test(s)) throw Error('Invalid local identifier.');
  return Uint8Array.from(s.match(/../g), b => parseInt(b,16));
};
const pda = async (programAddress, name, ...seeds) =>
  (await getProgramDerivedAddress({programAddress, seeds:[text(name),...seeds]}))[0];
const ix = async (programAddress, name, accounts, data=[]) => ({
  programAddress, accounts:accounts.map(([address,role=0]) => ({address,role})),
  data: new Uint8Array([...(await digest(text('global:'+name))).slice(0,8), ...data]),
});
function u64(n) {
  if (!Number.isSafeInteger(n) || n < 0) throw Error('Invalid order.');
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0,BigInt(n),true);
  return b;
}

// Instructions are shared with the devnet client. The local wallet entry
// point below always uses a synthetic lifetime and operator-funded proofs.
export async function walletInstructions(state, owner, action, body, contexts, rentRecipient) {
  const {id} = body;
  if (action !== 'withdraw' && (!Number.isInteger(id) || id < 0 || id >= 30))
    throw Error('Invalid egg.');
  if (!state.signed || !state.format || state.funded !== 45 || state.feeTicks !== 1)
    throw Error('Expected a timed wallet season.');
  const host = address(state.host);
  const season = await pda(auction,'season',key(host),hex(state.room));
  const player = key(owner);
  const asHex = a => Array.from(a,b=>b.toString(16).padStart(2,'0')).join('');
  if (asHex(player) !== state.owner || asHex(key(season)) !== state.season)
    throw Error('The wallet or season changed.');
  const wallet = await pda(auction,'wallet',key(season),player);
  const instructions = [];
  let recipient = wallet, bid;
  if (action === 'withdraw') {
    recipient = owner;
    instructions.push(await ix(auction,'withdraw',[[owner,3],[season],[wallet,1]]));
  } else {
    bid = await pda(auction,'bid',key(season),player,Uint8Array.of(id));
    const seat = await pda(vault,'seat',key(bid));
    if (action === 'bid') {
      const prior = state.mine.find(b=>b.id===id);
      const target = state.target ? address(state.target) : auction;
      if (!state.latest) instructions.push(await ix(auction,'fund',
        [[owner,3],[season,1],[wallet,1],[system],[target]],u64(45)));
      const [range,validity] = contexts.map(a=>address(a));
      const accounts = [[owner,3],[season,1],[wallet,1],[bid,1],[range],[validity]];
      if (!prior) accounts.push([system]);
      accounts.push([target,state.target ? 1 : 0]);
      instructions.push(await ix(auction,prior?'raise':'commit',accounts,prior?u64(prior.order):[id]));
      // Return temporary rent to the party that supplied the accounts.
      if (rentRecipient !== host && rentRecipient !== owner) throw Error('Invalid proof rent recipient.');
      for (const proof of [range,validity]) instructions.push({
        programAddress:verifier, data:Uint8Array.of(0),
        accounts:[{address:proof,role:1},{address:rentRecipient,role:1},{address:owner,role:2}],
      });
    } else if (action === 'portfolio') {
      recipient = seat;
      const coins = state.catalog.coins;
      const hash = await digest(text('komodo-paper-v1'+JSON.stringify(coins.map(c=>[c.symbol,c.mint]))));
      const weights = new Map(body.allocations);
      const symbols = ['SOL','USDC',...[...weights.keys()].filter(s=>s!=='SOL'&&s!=='USDC')];
      const entries = symbols.flatMap(s=>[coins.findIndex(c=>c.symbol===s),weights.get(s)&255,weights.get(s)>>8]);
      instructions.push(await ix(vault,'allocate_paper',[[owner,2],[seat,1]],
        [...hash,symbols.length,0,0,0,...entries]));
    } else if (action === 'release') {
      recipient = owner;
      const native = await pda(vault,'asset',key(seat),key(mint));
      instructions.push(await ix(vault,'release_paper',[[owner,3],[seat,1],[native,1],[token]]));
    } else throw Error('Unsupported wallet action.');
  }
  return {instructions, recipient, season, bid};
}

export async function walletMessage(state, owner, action, body, ticket) {
  if (state.cluster) throw Error('Network season cannot use local approval.');
  const {instructions, recipient} = await walletInstructions(state,owner,action,body,ticket.contexts,state.host);
  const binding = ['komodo-local-only-v1',ticket.id,state.room,owner,action,body.id,
    body.revision,body.perpMarkets,body.range,body.validity];
  hex(ticket.id);
  const blockhash = getAddressDecoder().decode(await digest(text(JSON.stringify(binding))));
  const tx = compileTransaction(pipe(createTransactionMessage({version:0}),
    m => setTransactionMessageFeePayer(address(owner),m),
    m => setTransactionMessageLifetimeUsingBlockhash({blockhash,lastValidBlockHeight:0n},m),
    m => appendTransactionMessageInstructions(instructions,m)));
  return {wire:getTransactionEncoder().encode(tx), recipient};
}
