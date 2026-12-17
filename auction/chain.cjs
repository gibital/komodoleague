// The Pool executor is LiteSVM only. SeasonInstructions also supports unsigned devnet simulation. Wallet participants supply their own transaction signatures. All proof verification runs in the native program.
const { createHash, randomBytes } = require('node:crypto');
const { join } = require('node:path');
const local = require('node:module').createRequire(join(__dirname, '../tests/vault/package.json'));
const { LiteSVM, FailedTransactionMetadata } = local('litesvm');
const { getTransactionDecoder, getSignatureFromTransaction } = require('@solana/kit');
const { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } =
  local('@solana/web3.js');
const { prove, verifier, blank } = require('./proof.cjs');
const mpc = require('./mpc/index.cjs');
const seats = require('./seats.cjs');
const programId = new PublicKey('CfXbf8MSHd2NwUsfgEfvX3nvDdCVQZimF2yBP6kdfmZj');
const zk = new PublicKey(verifier);
const program = join(__dirname, '../programs/komodo-auction/target/deploy/komodo_auction.so');
const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
const pda = (...parts) => PublicKey.findProgramAddressSync(parts, programId)[0];
const account = (pubkey, isSigner = false, isWritable = true) => ({ pubkey, isSigner, isWritable });
const read = (key) => account(key, false, false);
const system = read(SystemProgram.programId);
const TICK = 100000000n;
class SeasonInstructions {
  createInstruction(host, developer, reader, {id,close,end,selection,trading,snapshot,tick,catalog}) {
    if (!/^[0-9a-f]{32}$/.test(id)) throw Error('Expected a 128-bit season ID');
    this.close = close;
    this.tick = BigInt(tick);
    this.selection = selection;
    this.trading = trading;
    this.id = id;
    this.catalogHash = catalog && seats.catalogHash(catalog);
    this.season = pda(Buffer.from('season'), host.toBuffer(), Buffer.from(id, 'hex'));
    return this.instruction(
      'create',
      [account(host, true), read(developer), account(this.season), system],
      Buffer.from(id, 'hex'), u64(close), u64(end), Buffer.from(reader, 'hex'),
      u64(this.tick), u64(selection), u64(trading), u64(snapshot),
      this.catalogHash ?? Buffer.alloc(32), Buffer.of(catalog?.coins.length ?? 0),
    );
  }
  wallet(p) {
    return pda(Buffer.from('wallet'), this.season.toBuffer(), p.publicKey.toBuffer());
  }
  address(p, id) {
    return pda(Buffer.from('bid'), this.season.toBuffer(), p.publicKey.toBuffer(), Buffer.of(id));
  }
  instruction(name, keys, ...args) {
    const data = Buffer.concat([
      createHash('sha256')
        .update('global:' + name)
        .digest()
        .subarray(0, 8),
      ...args,
    ]);
    return new TransactionInstruction({ programId, keys, data });
  }
  funding(p, ticks, target) {
    return this.instruction(
      'fund',
      [
        account(p.publicKey, true),
        account(this.season),
        account(this.wallet(p)),
        system,
        read(target ?? programId),
      ],
      u64(ticks),
    );
  }
}
class Pool extends SeasonInstructions {
  constructor(close, end, start = 0, options = {}) {
    super();
    const { operator, id = randomBytes(16).toString('hex'), catalog,
      selection = 3 * 86400, trading = 30 * 86400, snapshot = 86400, tick = TICK } = options;
    if (operator) {
      // Share even atomic VM replacements, never an independent copy of the ledger.
      Object.defineProperty(this, 'vm', { get: () => operator.vm, set: value => { operator.vm = value; } });
      this.host = operator.host;
      this.developer = operator.developer;
    } else {
      this.vm = new LiteSVM();
      this.vm.addProgramFromFile(programId.toString(), program);
      seats.install(this.vm);
      this.time(start);
      this.host = this.player();
      this.developer = this.player();
    }
    this.reader = prove({ op: 'key' });
    this.parties = mpc.parties();
    const create = this.createInstruction(this.host.publicKey, this.developer.publicKey,
      this.reader.reader, {id,close,end,selection,trading,snapshot,tick,catalog});
    this.send(this.host, [create]);
  }
  player(existing) {
    // One signing identity can have different free balances and masks per season.
    if (existing) return Keypair.fromSecretKey(existing.secretKey);
    const p = Keypair.generate();
    this.vm.airdrop(p.publicKey.toString(), 10000n * 1000000000n);
    return p;
  }
  // Publish a multi-instruction local edit or opening only after every
  // transaction succeeds. Keep the original VM intact on any failure.
  atomic(callback) {
    const original = this.vm;
    this.vm = LiteSVM.fromBytes(original.toBytes());
    try { return callback(); }
    catch (error) { this.vm = original; throw error; }
  }
  preview(callback) {
    const original = this.vm;
    const prices = this.priceHours;
    this.priceHours = new Map(prices);
    try { return this.atomic(callback); }
    finally { this.vm = original; this.priceHours = prices; }
  }
  time(t) {
    const clock = this.vm.getClock();
    clock.unixTimestamp = BigInt(t);
    this.vm.setClock(clock);
  }
  data(addr) {
    return Buffer.from(this.vm.getAccount(addr.toString()).data);
  }
  transaction(payer, ixs, ...others) {
    this.vm.expireBlockhash();
    const tx = new Transaction({
      feePayer: payer.publicKey,
      recentBlockhash: this.vm.latestBlockhash(),
    }).add(...ixs);
    tx.sign(payer, ...others);
    return getTransactionDecoder().decode(tx.serialize());
  }
  simulate(payer, ixs) {
    const result = this.vm.simulateTransaction(this.transaction(payer, ixs));
    if (result instanceof FailedTransactionMetadata)
      throw Error(result.meta().logs().slice(-5).join(' '));
    return result.postAccounts();
  }
  send(payer, ixs, ...others) {
    const decoded = this.transaction(payer, ixs, ...others);
    for (const run of ['simulateTransaction', 'sendTransaction']) {
      const result = this.vm[run](decoded);
      if (result instanceof FailedTransactionMetadata)
        throw Error(result.meta().logs().slice(-5).join(' '));
    }
    return getSignatureFromTransaction(decoded);
  }
  call(name, payer, keys, ...args) {
    return this.send(payer, [this.instruction(name, keys, ...args)]);
  }
  fund(p, ticks, referral) {
    const target = referral ? this.address(referral.player, referral.id) : null;
    this.send(p, [this.funding(p, ticks, target)]);
    p.target = target;
    p.free = ticks;
    p.mask = blank;
  }
  context(p, kind, hex, authority = p.publicKey, key = Keypair.generate()) {
    const space = { 6: 297, 9: 193, 1: 129 }[kind];
    this.send(
      p,
      [
        SystemProgram.createAccount({
          fromPubkey: p.publicKey,
          newAccountPubkey: key.publicKey,
          lamports: Number(this.vm.minimumBalanceForRentExemption(BigInt(space))),
          space,
          programId: zk,
        }),
      ],
      key,
    );
    const data = Buffer.concat([Buffer.of(kind), Buffer.from(hex, 'hex')]);
    this.send(p, [
      new TransactionInstruction({
        programId: zk,
        keys: [account(key.publicKey), read(authority)],
        data,
      }),
    ]);
    return key.publicKey;
  }
  clear(p, ...keys) {
    this.send(
      p,
      keys.map(
        (key) =>
          new TransactionInstruction({
            programId: zk,
            keys: [account(key), account(p.publicKey), account(p.publicKey, true, false)],
            data: Buffer.of(0),
          }),
      ),
    );
  }
  prepare(p, delta, id = 0, previous) {
    return prove({
      op: 'lock',
      season: this.season.toBuffer().toString('hex'),
      owner: p.publicKey.toBuffer().toString('hex'),
      id,
      order: previous?.order ?? 0,
      reader: this.reader.reader,
      parties: this.parties?.map((p) => p.public),
      free: p.free - 1,
      mask: p.mask,
      delta,
    });
  }
  lock(p, id, proof, previous) {
    if (this.parties) mpc.verify(this.parties, proof);
    const range = this.context(p, 6, proof.range),
      validity = this.context(p, 9, proof.validity);
    try {
      this.send(p, [this.lockInstruction(p, id, previous, range, validity)]);
    } finally {
      this.clear(p, range, validity);
    }
    return this.lockReceipt(p, id, proof, previous);
  }
  lockInstruction(p, id, previous, range, validity) {
    const addr = this.address(p, id);
    const keys = [
      account(p.publicKey, true),
      account(this.season),
      account(this.wallet(p)),
      account(addr),
      read(range),
      read(validity),
    ];
    const target = p.target ? account(p.target) : read(programId);
    return previous
      ? this.instruction('raise', [...keys, target], u64(previous.order))
      : this.instruction('commit', [...keys, system, target], Buffer.of(id));
  }
  lockReceipt(p, id, proof, previous) {
    const addr = this.address(p, id);
    return {
      player: p,
      id,
      order: Number(this.data(addr).readBigUInt64LE(137)),
      ...(this.parties && { envelopes: [...(previous?.envelopes ?? []), proof.shares.boxes] }),
    };
  }
  bid(p, id, ticks, previous) {
    const delta = ticks - (previous?.ticks || 0);
    if (!Number.isSafeInteger(delta) || delta < 1 || delta >= p.free)
      throw Error('Invalid raise or insufficient funds');
    const proof = this.prepare(p, delta, id, previous);
    const b = this.lock(p, id, proof, previous);
    p.free -= delta + 1;
    p.mask = proof.mask;
    return { ...b, ticks };
  }
  opening(b, ticks) {
    const cipher = b
      ? this.data(this.address(b.player, b.id)).subarray(73, 137)
      : this.data(this.season).subarray(88, 152);
    return prove({ op: 'open', secret: this.reader.secret, cipher: cipher.toString('hex'), ticks });
  }
  open(b, opening = this.opening(b, b?.ticks), ticks = opening.ticks) {
    const ctx = this.context(this.host, 1, opening.proof);
    const keys = [account(this.season)];
    if (b) keys.push(account(this.address(b.player, b.id)));
    try {
      this.call(b ? 'reveal' : 'snapshot', this.host, [...keys, read(ctx)], u64(ticks));
    } finally {
      this.clear(this.host, ctx);
    }
    return ticks;
  }
  snapshot() {
    if (this.data(this.season).readBigUInt64LE(208) < 3n) return null;
    this.open(null);
    return Number(this.data(this.season).readBigUInt64LE(192));
  }
  activation({ player, id }) {
    const activate = this.catalogHash ? seats.activatePaper : seats.activate;
    return activate(this.host.publicKey, this.season, this.address(player, id), programId);
  }
  seatRent({ player, id }) {
    const addresses = seats.addresses(this.address(player, id));
    const keys = this.catalogHash ? [addresses.seat, addresses.native] : Object.values(addresses);
    return keys.reduce(
      (total, key) => total + this.vm.minimumBalanceForRentExemption(BigInt(this.data(key).length)),
      0n,
    );
  }
  settlement({ player, id }, host = this.host.publicKey) {
    return this.instruction('settle', [
      account(this.season),
      account(this.wallet(player)),
      account(this.address(player, id)),
      account(host),
      account(this.developer.publicKey),
    ]);
  }
  settle({ player, id }, host = this.host.publicKey) {
    const instructions = [this.settlement({ player, id }, host)];
    const season = this.data(this.season);
    const offset = 216 + id * 56; // Season.lots[id].winner
    if (
      !this.canceled(season) &&
      season.subarray(offset, offset + 32).equals(player.publicKey.toBuffer())
    )
      instructions.push(this.activation({ player, id }));
    this.send(this.host, instructions);
  }
  canceled(season = this.data(this.season)) {
    // Previous saved rehearsals end at the podium. New seasons append
    // the ID, rules, start, end and cancellation flag.
    return season.readBigUInt64LE(160) !== season.readBigUInt64LE(168) || season[2146] === 1;
  }
  charges({ player, id }) {
    const buf = this.data(this.address(player, id));
    return {
      submissions: Number(buf.readBigUInt64LE(170)),
      credits: Number(buf.readBigUInt64LE(178)),
      priority: Number(buf.readBigUInt64LE(186)),
    };
  }
  economics() {
    const buf = this.data(this.season);
    const n = (offset) => Number(buf.readBigUInt64LE(offset));
    // Anchor Season, 30 rankings of 56 bytes each, developer, credits, settled, prize, paid.
    const submissions = n(152),
      referred = n(1928);
    return {
      submissions,
      referred,
      developerUnits: submissions * 2 - referred,
      prizeUnits: n(1944) / Number((this.tick ?? TICK) / 4n),
      paid: Boolean(buf[1952]),
    };
  }
  payout(winners, authority = this.host) {
    if (winners.length !== 3) throw Error('Three traders required');
    return this.call('payout', authority, [
      account(authority.publicKey, true),
      account(this.season),
      ...winners.map((key) => account(new PublicKey(key))),
    ]);
  }
  withdrawal(p) {
    return this.instruction('withdraw', [account(p.publicKey, true), read(this.season), account(this.wallet(p))]);
  }
  withdraw(p) {
    this.send(p, [this.withdrawal(p)]);
  }
  exit({ player, id }) {
    this.call('exit', player, [account(player.publicKey, true), account(this.address(player, id))]);
  }
  result({ player, id }) {
    const { data, lamports } = this.vm.getAccount(this.address(player, id).toString());
    const buf = Buffer.from(data),
      number = (offset) => Number(buf.readBigUInt64LE(offset));
    if (buf.length !== (this.id ? 203 : 195) || !buf[169]) throw Error('Missing settlement');
    const max = number(145),
      price = number(153) / 4,
      trading = number(161) / 4;
    if (
      lamports < this.vm.minimumBalanceForRentExemption(BigInt(buf.length)) ||
      Boolean(buf[194]) !== Boolean(trading)
    )
      throw Error('Escrow mismatch');
    const verify = this.catalogHash ? seats.verifyPaper : seats.verify;
    const vault = trading && !player.released?.has(id)
      ? verify(this, this.address(player, id), player, id, BigInt(trading * 4) * ((this.tick ?? TICK) / 4n))
      : null;
    const season = this.data(this.season);
    const canceled = this.canceled(season);
    return {
      id,
      max,
      price,
      trading,
      ...(vault && { vault: vault.seat.toString(), unlockAt: vault.end }),
      returned: trading ? 0 : max,
      outcome: canceled ? 'canceled' : trading ? 'won' : 'lost',
    };
  }
}
module.exports = { Pool, SeasonInstructions, TICK };
