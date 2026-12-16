// Only the wallet supplies an owner signature. No RPC or network signer.
const { randomBytes } = require('node:crypto');
const { join } = require('node:path');
const local = require('node:module').createRequire(join(__dirname, '../tests/vault/package.json'));
const { Keypair, PublicKey } = local('@solana/web3.js');
const { FailedTransactionMetadata } = local('litesvm');
const { ed25519 } = require('@noble/curves/ed25519');
const { getTransactionDecoder, getSignatureFromTransaction } = require('@solana/kit');
const { walletMessage } = require('./wallet-message.mjs');
const { check, Invalid } = require('./identity.cjs');
const { verify } = require('./mpc/index.cjs');
const { paperAllocation } = require('./portfolio.cjs');
const perps = require('./perps.cjs');
const pending = new WeakMap();

function bind(room, player, owner) {
  player.publicKey = new PublicKey(owner);
  if (!room.pool.vm.getAccount(owner).exists) room.pool.vm.airdrop(owner, 100000000n);
}

function validate(room, user, session, action, body) {
  const auth = room.identity.current(session,room.clock());
  const p = room.players.get(user);
  check(room.signed && p?.external && auth?.player === user && auth.key === p.linked &&
    p.publicKey?.toString() === auth.key, 'Reconnect the wallet that owns this seat.');
  const bid = room.orders.get(user + ':' + body.id);
  if (action === 'bid') {
    check(!room.results && body.previous === p.latest && Number.isInteger(body.id) &&
      body.id >= 0 && body.id < 30 && /^[0-9a-f]{1872}$/.test(body.range) &&
      /^[0-9a-f]{640}$/.test(body.validity), 'Bid changed or bidding closed. Refresh and try again.');
  } else if (action === 'withdraw') {
    check(room.results && p.latest && !p.withdrawn, 'No refund is available.');
  } else {
    check(bid && bid.player === p && room.results && room.winners.get(body.id) === bid,
      'Connect the winning wallet.');
    if (action === 'portfolio') {
      check(!room.started && (bid.revision ?? 0) === body.revision, 'Selection closed or changed.');
      paperAllocation(room.catalog, bid.paper.initial, body.allocations);
      perps.validateMarkets(body.perpMarkets ?? perps.allowed(bid));
    } else check(action === 'release' && room.finalLeague && !p.released?.has(body.id),
      'No collateral is available for this seat.');
  }
  return {p,auth};
}

// Proof accounts exist only on the preview fork until a signed action commits.
// The exact contexts are reconstructed on the latest ledger at submission.
function execute(pool, p, intent, signed) {
  const {keys, body, wire} = intent;
  const tx = getTransactionDecoder().decode(signed ?? wire);
  if (keys) {
    pool.context(pool.host,6,body.range,p.publicKey,keys[0]);
    pool.context(pool.host,9,body.validity,p.publicKey,keys[1]);
  }
  // LiteSVM expires all outstanding blockhashes with each unrelated bot action.
  // For this one local transaction use the checked, single-use ticket lifetime.
  const vm = pool.vm;
  try {
    vm.withBlockhashCheck(false);
    if (!signed) vm.withSigverify(false);
    const simulation = vm.simulateTransaction(tx);
    check(!(simulation instanceof FailedTransactionMetadata),'Wallet simulation failed. Refresh and retry.');
    if (signed) {
      const result = vm.sendTransaction(tx);
      check(!(result instanceof FailedTransactionMetadata),'Local transaction failed.');
      return getSignatureFromTransaction(tx);
    }
    const account = simulation.postAccounts().find(a=>a.address===String(p.publicKey));
    check(account, 'No simulated wallet balance.');
    return Number(account.lamports - vm.getBalance(String(p.publicKey)));
  } finally {
    vm.withSigverify(true);
    vm.withBlockhashCheck(true);
  }
}

async function prepare(room, session, action, body, state) {
  check(body && typeof body === 'object' && !Array.isArray(body), 'Missing wallet action.');
  const user = room.identity.current(session,room.clock())?.player;
  const {p,auth} = validate(room,user,session,action,body);
  const id = randomBytes(16).toString('hex');
  const keys = action === 'bid' ? [Keypair.generate(),Keypair.generate()] : undefined;
  const ticket = {id, contexts:keys?.map(k=>k.publicKey.toString())};
  const until = room.clock()+90;
  const {wire,recipient} = await walletMessage(state,auth.key,action,body,ticket);
  check(room.identity.current(session,room.clock()) === auth, 'Sign in again.');
  const intent = {id, action, body, keys, wire, until, nonce:auth.nonce, user};
  let change;
  try {
    if (keys) verify(room.pool.parties,body);
    change = room.pool.preview(()=>execute(room.pool,p,intent));
  } catch {
    throw new Invalid('Wallet simulation failed. Check the balance, proof and deadline.');
  }
  if (!pending.has(room)) pending.set(room,new Map());
  pending.get(room).set(user,intent);
  return {...ticket, recipient, change, until, fee:5000, simulated:true, owner:auth.key};
}

function consume(room, session, body) {
  const auth = room.identity.current(session,room.clock());
  const ticket = pending.get(room)?.get(auth?.player);
  check(ticket && ticket.nonce === auth.nonce && ticket.id === body.ticket && ticket.until > room.clock(),
    'This approval expired or was already used. Review the action again.');
  const {action,user,wire} = ticket;
  const {p} = validate(room,user,session,action,ticket.body);
  check(typeof body.signed === 'string' && body.signed.length < 1700, 'Invalid wallet transaction.');
  const signed = Buffer.from(body.signed,'base64');
  check(signed.length === wire.length && signed[0] === 1 && signed.subarray(65).equals(wire.slice(65)) &&
    ed25519.verify(signed.subarray(1,65),signed.subarray(65),p.publicKey.toBytes(),{zip215:false}),
    'The transaction or wallet changed. No funds moved.');
  pending.get(room).delete(user);
  return {action, body:ticket.body, submit:()=>execute(room.pool,p,ticket,signed)};
}
module.exports = {bind, prepare, consume};
