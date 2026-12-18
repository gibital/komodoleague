const http = require('node:http');
const { readFileSync, readdirSync, existsSync, createReadStream } = require('node:fs');
const { join, extname } = require('node:path');
const { randomBytes, createHash } = require('node:crypto');
const { createX, callback } = require('./x.cjs');
const trophies = require('./trophies.cjs');
const { Pool } = require('./chain.cjs');
const { dailyPrize } = require('./mpc/index.cjs');
const market = require('./market.cjs');
const seats = require('./seats.cjs');
const { Rivals } = require('./rivals.cjs');
const { rehearsalStore } = require('./rehearsal-store.cjs');
const { createWaitlist, storageDirectory } = require('./waitlist.cjs');
const token = () => randomBytes(16).toString('hex');
const hex = (b) => b.toString('hex');
const now = () => Math.floor(Date.now() / 1000);
const DAY = 86400;
const art = readdirSync(join(__dirname, 'public/art')).filter((f) => f.endsWith('.webp'));
const order = [
  34, 64, 84, 1, 3, 5, 7, 8, 10, 12, 14, 16, 20, 23, 24, 28, 32, 36, 41, 48, 53, 56, 61, 63, 68, 71, 76,
  81, 98, 99,
];
const eggs = order.map((num, id) => {
  const file = art.find((f) => Number(f.slice(1, 4)) === num);
  const name = file.split('-')[1].split('.')[0];
  return { id, name: name[0].toUpperCase() + name.slice(1), image: '/art/' + file };
});
const { Identity, Invalid, check } = require('./identity.cjs');
const trading = require('./trading.cjs');
const perps = require('./perps.cjs');
const { advanceTrades, standings, beforeSwap, seasonHour } = require('./standings.cjs');
const { replaySeason } = require('./history.cjs');
const { catalog: coinCatalog } = require('./coins.cjs');
const portfolio = require('./portfolio.cjs');
const referendum = require('./referendum.cjs');
const catalog = require('./review/catalog.js');
const portraits = new Map();
for (const { name, sources } of catalog) {
  for (const [index, stage] of ['hatchling', 'juvenile', 'adult'].entries()) {
    const stem = name.toLowerCase() + '-' + stage;
    portraits.set('/portraits/' + stem + '.webp', join(__dirname, 'review', sources[index + 1]));
  }
}
const presets = {
  sprint: { auction: 900, reveal: 60, selection: 300, trading: 2400, snapshot: 300 },
  beta: { auction: DAY, reveal: 3600, selection: 6 * 3600, trading: 3 * DAY, snapshot: 6 * 3600 },
};
class Room {
  constructor({
    bots = true,
    guided = false,
    seconds = 900,
    format,
    signed = false,
    clock = now,
    draw,
    marketDir = market.defaultDirectory(),
  } = {}) {
    const plan = format && presets[format];
    if (format) check(Object.hasOwn(presets, format) && !guided, 'Unknown season format.');
    if (plan) seconds = plan.auction;
    check(!signed || Boolean(plan), 'A wallet rehearsal needs a timed season.');
    this.signed = signed;
    this.format = format;
    this.id = token();
    this.guided = guided;
    this.bots = bots;
    this.clock = clock;
    this.start = clock();
    this.close = this.start + seconds;
    this.daySeconds = plan ? plan.trading / 30 : seconds < DAY ? 60 : DAY;
    this.snapshotSeconds = plan?.snapshot ?? this.daySeconds;
    this.tradingStart = this.close + (plan?.selection ?? 3 * this.daySeconds);
    this.end = this.tradingStart + 30 * this.daySeconds;
    this.catalog = coinCatalog();
    this.started = false;
    this.offset = 0;
    this.pool = plan
      ? new Pool(this.close, this.close + plan.reveal, this.start,
        { ...plan, id: this.id, tick: 1000000n, catalog: this.catalog })
      : new Pool(this.chainTime(this.close), this.chainTime(this.close) + 3600, this.start, { id: this.id });
    this.market = Boolean(plan || marketDir);
    if (!plan && this.market) market.installMarket(this.pool.vm, marketDir);
    if (!plan && this.market && !this.pool.vm.getAccount(String(seats.WHIRLPOOL)).executable)
      this.catalog.coins = this.catalog.coins.filter(coin => !coin.token2022);
    if ((guided || bots) && this.market && !plan) {
      const season = replaySeason(this.catalog);
      if (season) {
        this.catalog = season.catalog;
        this.pool.replay = season.replay;
      }
    }
    this.identity = new Identity();
    this.winners = new Map();
    this.observations = new Map();
    this.players = new Map();
    this.orders = new Map();
    this.invites = new Map();
    this.snapshot = {};
    this.checked = this.start;
    if (bots) this.rivals = new Rivals(eggs.length, seconds, draw);
  }
  get interval() { return this.snapshotSeconds ?? this.daySeconds; }
  get prizeSummary() {
    // Older saved seasons can contain escrow amounts. Only expose prize fields.
    const { prizeAsOf, prizeUnits, prizeUnavailable } = this.snapshot;
    return {
      ...(prizeAsOf != null && { prizeAsOf }),
      ...(prizeUnits != null && { prizeUnits }),
      ...(prizeUnavailable && { prizeUnavailable }),
    };
  }
  get funded() { return this.format ? 45 : 25000; }
  chainTime(t) {
    if (this.format) return Math.floor(t);
    return this.start + Math.floor(((t - this.start) * DAY) / this.daySeconds);
  }
  progress(time) {
    if (this.finalLeague) return;
    referendum.finalize(this, time);
    if (!this.started && time >= this.tradingStart) {
      this.pool.time(this.chainTime(this.tradingStart));
      portfolio.openPositions(this);
      this.hatchedAt = this.guided ? this.clock() : this.tradingStart - this.offset;
      this.started = true;
      this.tradeHour = 0;
    }
    if (this.started) advanceTrades(this, time);
    this.pool.time(this.chainTime(time));
    if (time >= this.end && !this.podium) {
      const league = standings(this, time);
      const ranked = trophies.qualifiers(this, league.board);
      if (ranked.length >= 3) {
        this.award(ranked, this.chainTime(time));
        this.issueTrophies();
      } else {
        this.awardNotice = 'Three distinct winning wallets are required. No prizes or NFTs were issued.';
      }
      this.finalLeague = league;
    }
  }
  issueTrophies() {
    if (!this.podium || this.podium.some(row => row.nft)) throw Error('Invalid trophy request');
    try {
      this.podium = trophies.mintPodium(this);
      delete this.awardNotice;
    } catch (error) {
      console.error('Local trophy mint failed:', error.message);
      this.awardNotice = 'Prizes paid. Local NFT minting failed. Install the verified Core fixture and retry.';
    }
  }
  sync() {
    // The guided tour moves only on explicit actions. Wallet sessions still use wall time.
    const time = (this.guided ? this.start : this.clock()) + this.offset;
    if (this.results) {
      this.progress(time);
      return time;
    }
    // An event right on a daily boundary belongs to the following day.
    // Replay missed days in order so polling frequency cannot change a snapshot.
    while (time < this.close && this.checked + this.interval <= time) {
      const boundary = this.checked + this.interval;
      this.rivals?.playThrough(this, boundary - this.start - 1);
      this.pool.time(this.chainTime(boundary));
      const { submissions } = this.pool.economics();
      const snapshot = this.prizeSummary;
      if (this.pool.parties) {
        try {
          if (this.prizeSerial !== submissions) {
            snapshot.prizeUnits = dailyPrize(this.pool, this.orders.values());
            this.prizeSerial = submissions;
          }
          snapshot.prizeAsOf = boundary;
          delete snapshot.prizeUnavailable;
        } catch {
          // A worker outage must not block bidding or settlement.
          console.error('Daily prize MPC failed. Retaining the previous snapshot.');
          snapshot.prizeUnavailable = true;
        }
      } else {
        // Existing rooms have no encrypted shares. Never decrypt them to backfill.
        delete snapshot.prizeUnits;
        snapshot.prizeUnavailable = true;
      }
      this.snapshot = snapshot;
      this.checked = boundary;
    }
    this.rivals?.playThrough(this, time - this.start);
    this.pool.time(this.chainTime(Math.min(time, this.close)));
    if (time >= this.close && !this.results) {
      const results = eggs.map(() => ({ awarded: false, bidders: 0 })),
        runnerUp = eggs.map(() => 0);
      let seatPrizeUnits = 0,
        losingBoostUnits = 0;
      // Signed rehearsals follow the real reveal cutoff, even after downtime.
      let timedOut = false;
      if (this.signed) {
        this.pool.time(time);
        timedOut = require('./settlement.cjs').resume(this.pool,this.orders.values(),time).timedOut;
      } else {
        for (const bid of this.orders.values()) {
          if (bid.opened) continue;
          this.pool.open(bid);
          bid.opened = true;
        }
      }
      for (const bid of this.orders.values()) {
        if (!this.signed && !bid.settled) {
          this.pool.settle(bid);
          bid.settled = true;
        }
        const r = this.pool.result(bid),
          egg = results[bid.id];
        egg.bidders++;
        const { credits } = this.pool.charges(bid);
        if (r.outcome === 'won') {
          // Receipts use tenths of SOL. Each half of the fee is measured
          // in 0.025 SOL units here, including exact half units.
          seatPrizeUnits += r.price * 2;
          egg.awarded = true;
          this.winners.set(bid.id, bid);
          egg.winner = bid.player.linked || bid.player.publicKey.toBase58();
          egg.trading = r.trading;
          if (bid.player.xHandle) egg.xHandle = bid.player.xHandle;
        } else {
          losingBoostUnits += credits;
          runnerUp[bid.id] = Math.max(runnerUp[bid.id], r.max + credits / 4);
        }
      }
      const participants = new Set([...this.players.values(), ...[...this.orders.values()].map(b => b.player)]);
      for (const p of participants)
        if (!p.external && !p.withdrawn) {
          this.pool.withdraw(p);
          p.withdrawn = true;
        }
      const economics = this.pool.economics();
      if (this.format && (!this.orders.size || this.pool.canceled())) {
        this.canceled = true;
        this.economics = { ...economics, developerUnits: 0, seatPrizeUnits: 0, losingBoostUnits: 0 };
        this.results = results;
        const reason = timedOut ? 'The bid opening deadline passed.' : 'Fewer than three wallets won seats.';
        this.awardNotice = reason + (this.signed
          ? ' Season canceled. Connect your bidding wallet to claim your full deposit and fees.'
          : ' The season was canceled and all deposits and fees were returned.');
        this.finalLeague = { ...standings(this,time), preparing: false, hour:720 };
        return time;
      }
      if (economics.prizeUnits !== economics.submissions * 2 + losingBoostUnits + seatPrizeUnits)
        throw Error('Prize total does not match settled receipts.');
      this.economics = { ...economics, seatPrizeUnits, losingBoostUnits };
      if (this.rivals) this.rivalStats = this.rivals.stats;
      this.results = results;
      this.runnerUp = runnerUp;
      this.winners = new Map([...this.winners].sort(([a], [b]) => a - b));
      if (this.catalog) portfolio.prepare(this);
      referendum.open(this);
      this.progress(time);
    }
    return time;
  }
  // Internal settlement adapter. Never accept ranks or payout addresses from HTTP.
  award(standings, chainTime) {
    if (!this.results || this.economics.paid || this.podium) throw Error('Prize unavailable');
    const eligible = new Set([...this.winners.values()].map((b) => b.player.publicKey.toBase58()));
    if (
      standings.length !== eligible.size ||
      new Set(standings.map((r) => r.owner)).size !== eligible.size ||
      standings.some((r, i) => r.rank !== i + 1 || !eligible.has(r.owner))
    )
      throw Error('Invalid final standings');
    this.pool.time(chainTime);
    const top = standings.slice(0, 3);
    const paid = this.pool.atomic(() => {
      const before = top.map(row => this.pool.vm.getBalance(row.owner));
      const payout = this.pool.payout(top.map(row => row.owner));
      const economics = this.pool.economics();
      if (!economics.paid) throw Error('Unconfirmed prize transfer');
      const podium = top.map((row, i) => {
        const lamports = Number(this.pool.vm.getBalance(row.owner) - before[i]);
        const prize = BigInt(economics.prizeUnits * 2) * (this.pool.tick ?? 100000000n) / 8n;
        if (BigInt(lamports) !== prize * [70n,25n,5n][i] / 100n)
          throw Error('Incorrect prize transfer');
        return { ...row, lamports, payout, name: eggs[row.id]?.name, bidder: this.results[row.id]?.winner };
      });
      return { economics, podium };
    });
    Object.assign(this.economics, paid.economics);
    this.podium = paid.podium;
    return this.podium;
  }
  handle(session, action, body = {}, origin = 'http://localhost', quoteTransport) {
    let time = this.sync();
    const now = this.clock();
    const auth = this.identity;
    const local = this.players.get(session);
    if (action === 'challenge') return auth.challenge(session, this.id, origin, body.address, now);
    if (action === 'verify') {
      const key = auth.verify(session, origin, body.signature, now);
      let target = auth.bound.get(key);
      if (!this.results) {
        check(
          local && (!local.latest || (target === session && local.linked === key)),
          'Use your original bidding wallet. Wallet selection locks at the first bid.',
        );
        check(!target || target === session, 'Continue bidding in the original browser.');
        target = session;
        // Switch only after verifying the replacement. A rejected request
        // leaves the original connection and its session intact.
        if (local.external && local.linked !== key) require('./signing.cjs').bind(this,local,key);
        if (local.linked && local.linked !== key) auth.bound.delete(local.linked);
        local.linked = key;
        auth.bound.set(key, target);
      }
      auth.connect(session, target, key, false, now);
      action = 'state';
    } else if (action === 'practice') {
      check(
        this.results && local?.latest && !local.linked,
        'Use the original practice browser or sign in with your bidding wallet.',
      );
      auth.connect(session, session, local.publicKey.toString(), true, now);
      action = 'state';
    } else if (action === 'disconnect') {
      auth.disconnect(session);
      if (local?.linked && !local.latest && !this.results) {
        auth.bound.delete(local.linked);
        delete local.linked;
        if (local.external) delete local.publicKey;
      }
      action = 'state';
    }
    const connected = auth.current(session, now);
    const user = connected ? connected.player : session;
    const identity = connected ? { address: connected.key, practice: connected.practice } : null;
    const canPractice = () => Boolean(this.results && local && !local.linked && local.latest);
    const publicView = () => ({
      room: this.id,
      eggs,
      reader: this.pool.reader.reader,
      time,
      close: this.close,
      solo: false,
      bots: this.bots,
      mine: [],
      feeTicks: 1,
      splitHostFee: true,
      results: this.results,
      rivalStats: this.rivalStats,
      economics: this.economics,
      podium: this.podium,
      guided: this.guided,
      linked: Boolean(local?.linked),
      format: this.format,
      signed: this.signed,
      canceled: this.canceled,
      awardNotice: this.awardNotice,
      exampleNote: this.exampleNote,
      phase: 'closed',
      identity,
      canPractice: canPractice(),
      market: this.market,
      league: standings(this, time),
    });
    if (this.results && (!this.players.has(user) || (!connected && local?.linked))) {
      check(['join', 'state'].includes(action), 'Connect the winning wallet first.');
      return publicView();
    }
    if (!this.players.has(user)) {
      check(action === 'join' && this.players.size < 30, 'Open your auction again.');
      const ref = body.ref ? this.invites.get(body.ref) : undefined;
      check(!body.ref || ref, 'This referral link is invalid for this auction.');
      const p = this.signed ? {external:true, target:ref && this.pool.address(ref.player,ref.id)} : this.pool.player();
      p.latest = null;
      if (!this.signed) this.pool.fund(p, this.funded, ref);
      this.players.set(user, p);
    }
    const player = this.players.get(user);
    let preview, approval;
    if (this.signed) {
      if (action === 'prepare-wallet') {
        const view = this.handle(session,'state');
        return require('./signing.cjs').prepare(this,session,body.action,body.intent,view);
      }
      if (action === 'submit-wallet') {
        approval = require('./signing.cjs').consume(this,session,body);
        action = approval.action;
        body = approval.body;
      }
      if (['bid','portfolio','withdraw','release'].includes(action))
        check(approval, 'Review and sign this transaction in your wallet.');
    }
    const submit = () => {
      player.signature = approval.submit();
    };
    if (action === 'withdraw' && approval) {
      this.pool.atomic(submit);
      player.withdrawn = true;
    } else if (action === 'release' && approval) {
      this.pool.atomic(submit);
      (player.released ??= new Set()).add(body.id);
    } else if (action === 'retry-trophies') {
      check(this.awardNotice && this.podium && !this.podium.some(r => r.nft), 'No trophies pending.');
      this.issueTrophies();
    } else if (action === 'hatch' || action === 'reveal') {
      check(this.results && !this.started && this.players.size === 1 && this.players.has(user)
        && time < this.tradingStart, 'Only solo rehearsals can skip preparation.');
      const voting = this.poll && !this.poll.result;
      check(action === 'reveal' ? voting : !voting, 'Check the leverage vote before hatching.');
      this.offset += (voting ? this.poll.deadline : this.tradingStart) - time;
      time = this.sync();
    } else if (action === 'forward') {
      check(this.results && this.started && !this.podium && this.players.size === 1 &&
        this.players.has(user) && (this.daySeconds === 60 || this.format) && time < this.end, 'Only solo demos can skip trading time.');
      check([1, 24, 168, 720].includes(body.hours), 'Choose an available time jump.');
      const target = Math.min(720, seasonHour(this,time) + body.hours);
      this.offset += this.tradingStart + Math.ceil(target*this.daySeconds/24) - time;
      for (const p of this.players.values()) delete p.order;
      time = this.sync();
    } else if (['vote', 'portfolio', 'quote', 'swap', 'trade', 'perp-quote'].includes(action)) {
      const bid = this.orders.get(user + ':' + body.id);
      check(
        (action === 'vote' || this.market) &&
          this.results &&
          !this.podium &&
          Number.isInteger(body.id) &&
          bid &&
          connected &&
          this.winners.get(body.id) === bid &&
          this.results[body.id]?.winner === connected.key &&
          (player.linked || player.publicKey.toString()) === connected.key &&
          time < this.end,
        action === 'vote' ? 'Connect the winning wallet for this egg.' : 'Only a winning seat can trade during the season.',
      );
      if (action === 'vote') {
        referendum.cast(this, time, body);
      } else if (action === 'portfolio') {
        check(!this.started && time < this.tradingStart, 'Coin selection has closed.');
        check(body.revision === (bid.revision ?? 0), 'Portfolio changed. Refresh before saving.');
        const markets=perps.validateMarkets(body.perpMarkets ?? perps.allowed(bid));
        check(!this.pool.replay || markets.every(s => s === 'SOL'), 'Only SOL perpetuals are available during replay.');
        if (approval) {
          bid.paper = this.pool.atomic(()=>{
            submit();
            return portfolio.paperBook(this,bid,null);
          });
          bid.symbols = bid.paper.positions.map(p=>p.symbol);
        } else bid.symbols = portfolio.save(this, bid, body.allocations);
        bid.perpMarkets=markets;
        bid.revision = (bid.revision ?? 0) + 1;
      } else if (action === 'trade' || action === 'perp-quote') {
        check(this.started && this.catalog && time >= this.tradingStart, 'Trading starts after coin selection.');
        if (action === 'perp-quote') {
          check(!this.pool.replay, 'Live quotes are unavailable during historical replay.');
          return trading.quotePerp(this, bid, body, connected.nonce, quoteTransport).then(result => {
            check(auth.current(session, this.clock())?.nonce === connected.nonce, 'Reconnect your wallet.');
            return result;
          });
        }
        beforeSwap(this,bid,time);
        const hour = seasonHour(this,time);
        trading.control(this,bid,hour,body,connected.nonce);
        this.tradeHour = hour;
      } else if (action === 'quote') {
        check(this.started && time >= this.tradingStart, 'Trading starts after coin selection.');
        const { side, amount, to = side === 'SOL' ? 'USDC' : 'SOL' } = body;
        const symbols = bid.symbols ?? ['SOL', 'USDC'];
        check(
          symbols.includes(side) && symbols.includes(to) && side !== to,
          'Choose two different coins from this seat.',
        );
        const pairs = portfolio.pairs(this, symbols);
        check(!pairs || pairs[side].includes(to), 'Choose a screened route through SOL or USDC.');
        check(
            typeof amount === 'string' &&
            /^[1-9][0-9]{0,18}$/.test(amount),
          'Enter a positive amount.',
        );
        if (side === 'USDC') {
          const vault = portfolio.vault(this, bid);
          check(BigInt(amount) <= trading.available(bid, vault.positions[1].units), 'USDC reserved for perpetuals cannot be spent.');
        }
        let order;
        try {
          order = portfolio.quote(this, bid, side, BigInt(amount), to,
            this.catalog ? seasonHour(this, time) : undefined);
        } catch {
          throw new Invalid(
            'No eligible route. Check your balance or try a smaller trade. The impact limit is 2%.',
          );
        }
        preview = {
          id: body.id,
          side, to,
          amount,
          route: order.label,
          minimum: String(order.minimum),
          received: String(order.received),
          key: token(),
        };
        player.order = {
          ...preview,
          session: connected.nonce,
          instruction: order.instruction,
          until: time + 30,
        };
      } else {
        const order = player.order;
        check(
          this.started && time >= this.tradingStart && order &&
            order.session === connected.nonce &&
            order.id === body.id &&
            order.key === body.key &&
            order.until > time,
          'Preview the trade again.',
        );
        if (order.side === 'USDC') {
          const vault = portfolio.vault(this, bid);
          check(BigInt(order.amount) <= trading.available(bid, vault.positions[1].units), 'USDC reserved for perpetuals cannot be spent.');
        }
        player.order = null;
        beforeSwap(this, bid, time);
        try {
          // Reprice at execution while retaining the original preview minimum.
          if (this.catalog && !bid.paper) market.practiceRoute(this.pool, order.side, order.to, seasonHour(this, time));
          portfolio.fill(bid, portfolio.execute(this, bid, order.instruction, order.side, order.to, seasonHour(this, time)));
        } catch {
          throw new Invalid('The route changed. Preview the trade again.');
        }
      }
    } else if (action === 'day') {
      const next = this.checked + this.interval;
      check(
        this.rivals && this.players.size === 1 && !this.results && next < this.close,
        'Only solo seasons with simulated rivals can advance to another snapshot.',
      );
      this.offset += next - time;
      time = this.sync();
    } else if (action === 'advance') {
      check(this.players.size === 1 && !this.results, 'Shared auctions use the clock.');
      this.offset += this.close - time;
      time = this.sync();
      if (!connected && player.linked) return publicView();
    } else if (action === 'bid') {
      check(time < this.close, 'Bidding has closed.');
      check(!player.linked || connected?.key === player.linked, 'Reconnect your bidding wallet.');
      const { id, range, validity, previous, shares } = body;
      check(Number.isInteger(id) && id >= 0 && id < eggs.length, 'Unknown egg.');
      check(
        Object.keys(body).every((k) => ['room', 'id', 'range', 'validity', 'previous', 'shares'].includes(k)) &&
          typeof range === 'string' &&
          /^[0-9a-f]{1872}$/.test(range) &&
          typeof validity === 'string' &&
          /^[0-9a-f]{640}$/.test(validity),
        'Invalid confidential proof.',
      );
      const digest = createHash('sha256')
        .update(range + validity)
        .digest('hex');
      const key = user + ':' + id,
        old = this.orders.get(key);
      if (old?.digest !== digest) {
        check(previous === player.latest, 'Your balance changed. Refresh before bidding.');
        let bid;
        try {
          if (approval) {
            bid = this.pool.atomic(()=>{
              submit();
              return this.pool.lockReceipt(player,id,{shares},old);
            });
          } else bid = this.pool.lock(player,id,{range,validity,shares},old);
        } catch {
          throw new Invalid('Escrow could not verify this bid. Refresh before retrying.');
        }
        const invite = old?.invite ?? token();
        const accepted = { ...bid, digest, invite };
        this.orders.set(key, accepted);
        this.invites.set(invite, accepted);
        player.latest = digest;
      }
    } else check(['join', 'state'].includes(action), 'Unknown request.');
    const league = this.results ? standings(this, time) : undefined;
    const mine = [];
    for (const { id } of eggs) {
      const bid = this.orders.get(user + ':' + id);
      if (!bid) continue;
      const receipt = { id, digest: bid.digest, order: bid.order };
      const { submissions, credits } = this.pool.charges(bid);
      receipt.submissions = submissions;
      if (!this.results) {
        receipt.invite = bid.invite;
        // Only this bidder's private receipt gets the running referral bonus.
        if (!player.linked || connected?.key === player.linked) receipt.credits = credits;
      }
      if (this.results) {
        Object.assign(receipt, this.pool.result(bid), { credits });
        if (player.released?.has(id)) receipt.released = true;
        if (receipt.outcome === 'won' && !receipt.released) {
          receipt.runnerUp = this.runnerUp[id] || null;
          if (!connected || connected.key !== this.results[id].winner) {
            delete receipt.vault;
            delete receipt.unlockAt;
            mine.push(receipt);
            continue;
          }
          const vault = portfolio.vault(this, bid);
          const symbols = bid.symbols ?? ['SOL', 'USDC'];
          receipt.holdings = Object.fromEntries(symbols.map((s, i) => [s, String(vault.positions[i].units)]));
          receipt.allocations = symbols.map((s, i) => [s, vault.weights[i]]);
          receipt.initial = String(vault.initial);
          if (bid.paper) receipt.collateral = String(vault.collateral);
          receipt.revision = bid.revision ?? 0;
          receipt.perpMarkets = perps.allowed(bid);
          if (this.poll && !this.poll.result) receipt.vote = referendum.receipt(this, id);
          if (this.started) {
            receipt.hatchedAt = this.hatchedAt;
            const path = this.observations.get(id);
            receipt.performance = path?.filter((value,i) => i % 24 === 0 || i === path.length - 1);
          }
          receipt.canTrade = this.market && this.started && !this.podium && time >= this.tradingStart && time < this.end;
          if (this.started && this.market && this.catalog) {
            receipt.desk = trading.view(bid,seasonHour(this,time),vault.positions[1].units,this.pool.replay);
          }
          if (this.started) receipt.pairs = portfolio.pairs(this, symbols);
        }
      }
      mine.push(receipt);
    }
    return {
      room: this.id,
      eggs,
      funded: this.funded,
      market: this.market,
      catalog: this.results && !this.started && this.market && mine.some(b => b.vault) ? this.catalog : undefined,
      feeTicks: 1,
      splitHostFee: true,
      referred: Boolean(player.target),
      rivalStats: this.rivalStats,
      economics: this.economics,
      podium: this.podium,
      guided: this.guided,
      format: this.format,
      signed: this.signed,
      canceled: this.canceled,
      awardNotice: this.awardNotice,
      reader: this.pool.reader.reader,
      parties: this.pool.parties?.map((p) => p.public),
      latest: player.latest,
      season: hex(this.pool.season.toBuffer()),
      owner: player.publicKey && hex(player.publicKey.toBuffer()),
      ...(this.signed ? {
        host: String(this.pool.host.publicKey),
        target: player.target?.toString(),
        signature: player.signature,
        refundable: Boolean(this.results && player.latest && !player.withdrawn),
        releasable: Boolean(this.finalLeague && !this.canceled),
      } : {}),
      identity,
      canPractice: canPractice(),
      linked: Boolean(player.linked),
      league,
      preview,
      time,
      close: this.close,
      canForward: Boolean(this.started && this.results && !this.podium && this.players.size === 1 &&
        (this.daySeconds === 60 || this.format) && time < this.end),
      canSkipDay: Boolean(
        this.rivals &&
          this.players.size === 1 &&
          !this.results &&
          this.checked + this.interval < this.close,
      ),
      solo: this.players.size === 1,
      bots: this.bots,
      mine,
      xHandle: player.xHandle ?? null,
      summary: this.results ? undefined : this.prizeSummary,
      results: this.results,
      phase: this.results ? 'closed' : 'bidding',
    };
  }
}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain',
};
// Railway can present either name for this deployment. Keep other deployments isolated.
const leagueHosts = new Set(['komodoleague.com', 'komodo-league-production.up.railway.app']);
function createServer(options = {}) {
  const clock = options.clock ?? now;
  const domain = options.domain;
  const waitlist = createWaitlist(options.waitlistDirectory ?? storageDirectory(domain), clock, !!domain,
    options.waitlistTransport, options.waitlistResolveMx);
  const allowedHosts = leagueHosts.has(domain) ? leagueHosts : new Set([domain]);
  const artCache = new Map();
  let renderQueue = Promise.resolve();
  function portrait(row, season) {
    if (!artCache.has(row.nft.address)) {
      const result = renderQueue.then(() => new Promise((resolve, reject) => {
        require('node:child_process').execFile(process.execPath,
          [join(__dirname, '../tools/mesh-lab/trophy.mjs'), row.name.toLowerCase(), String(row.growth), String(row.rank), season.slice(0, 6)],
          { encoding: 'buffer', timeout: 45000, maxBuffer: 5*1024*1024 }, (error, png) => {
            if (error) reject(error);
            else resolve(png);
          });
      }));
      renderQueue = result.catch(() => artCache.delete(row.nft.address));
      artCache.set(row.nft.address, result);
      if (artCache.size > 24) artCache.delete(artCache.keys().next().value);
    }
    return artCache.get(row.nft.address);
  }
  const store = options.directory && rehearsalStore(options.directory, Room, clock);
  const rooms = store?.rooms ?? new Map();
  const builds = join(__dirname, 'review/build');
  const models = new Map(eggs.flatMap(({name,id}) => ['.js','.glb'].map(ext=>['/models/'+name.toLowerCase()+ext,id])));
  const ready = existsSync(join(builds, 'league.mjs'));
  const x = createX(options.x);
  const dir = join(__dirname, 'public');
  const files = new Set(
    readdirSync(dir, { recursive: true })
      .filter((file) => types[extname(file)])
      .map((file) => '/' + file),
  );
  const server = http.createServer(async (req, res) => {
    const send = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' blob:; connect-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      if (req.method === 'GET' && req.url === '/health') return send(200, { ready });
      const host = req.headers.host?.toLowerCase();
      check(
        domain ? allowedHosts.has(host) : host === '127.0.0.1:' + req.socket.localPort || host === 'localhost:' + req.socket.localPort,
        domain ? 'Unrecognized demo host.' : 'Use the local address.',
      );
      const origin = (domain ? 'https://' : 'http://') + host;
      const session = req.headers.cookie?.match(/(?:^|; )kl=([a-f0-9]{32})(?:;|$)/)?.[1];
      const pathname = req.url.split('?', 1)[0];
      const file = ['/', '/demo', '/clearing'].includes(pathname) ? '/index.html' :
        ['/waitlist', '/waitlist/'].includes(pathname) ? '/waitlist.html' : pathname;
      // Crawlers can probe public pages and images without invoking a session or OAuth callback.
      if ((req.method === 'GET' || req.method === 'HEAD') && files.has(file)) {
        let data = readFileSync(join(dir, file));
        // Keep the form available for local preview while the hosted service
        // waits for its mail and volume settings. Existing links can still confirm.
        if (domain && !waitlist.configured && (file === '/index.html' || file === '/waitlist.html')) {
          data = Buffer.from(data.toString().replace('<html lang="en">', '<html lang="en" data-waitlist="closed">'));
        }
        res.writeHead(200, { 'Content-Type': types[extname(file)], 'Content-Length': data.length });
        return res.end(req.method === 'HEAD' ? undefined : data);
      }
      if (req.method === 'GET') {
        if (req.url.startsWith(callback + '?')) {
          const target = await x.finish(new URL(req.url, origin).searchParams, session, origin, rooms);
          if (!target)
            return send(400, {
              error: 'This X connection is invalid or expired. Return to your auction.',
            });
          const room = rooms.get(new URL(target, origin).searchParams.get('season'));
          if (room) store?.save(room);
          res.writeHead(303, { Location: target });
          return res.end();
        }
        const trophy = /^\/awards\/([a-f0-9]{32})\/([123])\.(json|png)$/.exec(pathname);
        if (trophy) {
          const row = rooms.get(trophy[1])?.podium?.[Number(trophy[2])-1];
          if (!row?.nft) return send(404, {error:'Award unavailable'});
          if (trophy[3] === 'json') return send(200, trophies.metadata(trophy[1], row));
          const png = await portrait(row, trophy[1]);
          res.writeHead(200, {'Content-Type':'image/png','Cache-Control':'private, max-age=3600'});
          return res.end(png);
        }
        if (models.has(file) || file === '/models/league.mjs') {
          const room = rooms.get(new URL(req.url, origin).searchParams.get('room'));
          const path = join(builds, file.slice('/models/'.length));
          if (!room?.started || !room.results || (models.has(file) && !room.winners.has(models.get(file))) ||
              !existsSync(path)) return send(404, { error: 'Unavailable' });
          const gzip = (req.headers['accept-encoding'] || '').split(',').some(
            encoding => /^gzip(?:\s*;\s*q=(?:1(?:\.0*)?|0?\.\d*[1-9]\d*))?$/i.test(encoding.trim())
          ) && existsSync(path + '.gz');
          res.writeHead(200, {
            'Cache-Control':'private, max-age=3600',
            'Content-Type': file.endsWith('.glb') ? 'model/gltf-binary' : 'text/javascript',
            'Vary': 'Accept-Encoding',
            ...(gzip && { 'Content-Encoding': 'gzip' }),
          });
          const stream = createReadStream(gzip ? path + '.gz' : path);
          res.on('close', () => stream.destroy());
          return stream.on('error', () => res.destroy()).pipe(res);
        }
        if (portraits.has(file)) {
          const room = rooms.get(new URL(req.url, origin).searchParams.get('room'));
          if (!room?.started || !room.results) return send(404, { error: 'Unavailable' });
          res.writeHead(200, { 'Content-Type': 'image/webp' });
          return res.end(readFileSync(portraits.get(file)));
        }
        if (file === '/prover.wasm') {
          const data = readFileSync(
            join(__dirname, 'prover/target/wasm32-wasip1/release/komodo-proof.wasm'),
          );
          res.writeHead(200, { 'Content-Type': 'application/wasm' });
          return res.end(data);
        }
        return send(404, { error: 'Missing file' });
      }
      check(
        req.method === 'POST' &&
          req.headers.origin === origin &&
          req.headers['content-type'] === 'application/json',
        'Local requests only.',
      );
      if (pathname === '/api/waitlist' || pathname === '/api/waitlist/confirm')
        return await waitlist.submit(req, send, origin, pathname.endsWith('/confirm'));
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        check(raw.length < 8192, 'Request too large.');
      }
      const body = JSON.parse(raw);
      check(body && typeof body === 'object', 'Invalid request.');
      const user = session || token();
      res.setHeader('Set-Cookie', 'kl=' + user + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + (domain ? '86400; Secure' : '2592000'));
      let action = req.url.slice(1),
        room = rooms.get(body.room);
      if (!domain && action === 'seasons') {
        // Never enumerate other players' private invitations or wallet links.
        const seasons = [];
        for (const r of rooms.values()) {
          if (r.guided || (!r.players.has(user) && !r.identity.current(user, clock()))) continue;
          const time = (r.guided ? r.start : clock()) + r.offset;
          const phase = r.canceled ? 'Canceled' : time < r.close ? 'Bidding' :
            time < r.tradingStart ? 'Choosing coins' : time < r.end ? 'Trading' : 'Finished';
          seasons.push({ id:r.id, phase, format:r.signed ? 'Wallet · '+r.format : r.format === 'sprint' ? 'One hour' : r.format === 'beta' ? 'Beta rehearsal' : 'Practice',
            started:r.start });
        }
        return send(200, { seasons: seasons.sort((a,b)=>b.started-a.started) });
      }
      const creating = action === 'create';
      if (creating) {
        for (const [id, existing] of rooms) {
          // Keep local history until space is needed. Never evict a running season.
          if (!domain && rooms.size < 32) break;
          if (existing.guided ? existing.start < clock() - 7200 : existing.end - existing.offset < clock() - 3600) {
            if (store) store.remove(id);
            else rooms.delete(id);
          }
        }
        check(rooms.size < 32, 'All local season slots are in use. Try again when older rehearsals expire.');
        const guided = Boolean(domain) || body.guided === true;
        let seed = 1456;
        const draw = n => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) % n;
        if (body.format != null) check(!guided && typeof body.format === 'string' && Object.hasOwn(presets,body.format), 'Unknown season format.');
        check(body.signed == null || (!domain && typeof body.signed === 'boolean'), 'Wallet rehearsals are local only.');
        room = new Room({ ...options, guided, signed:body.signed, format:body.format, bots: guided || body.bots !== false, ...(guided && { draw }) });
        action = 'join';
      }
      if (!room) return send(404, { code: 'SEASON_UNAVAILABLE', error: 'This season is no longer available.' });
      if (room.guided && !creating && !room.players.has(user) && !room.results)
        throw new Invalid('This guided season is private. Start your own guided demo.');
      if (domain) {
        // Optional message sign-in for the demo owner. No wallet transaction routes.
        if (action === 'challenge' || action === 'verify')
          check(room.players.has(user), 'Sign in from your own demo.');
        check(['join','state','advance','bid','practice','challenge','verify','disconnect','portfolio','vote','reveal','hatch','trade',
          'quote','swap','forward','retry-trophies'].includes(action), 'Only practice actions are available here.');
        if (action === 'bid') check(room.orders.size < 5, 'Use a new demo to bid again.');
      }
      const disconnectX = action === 'x-disconnect';
      if (action === 'x-connect' || disconnectX) {
        const player = room.players.get(user);
        check(
          !player?.linked || room.identity.current(user, room.clock())?.key === player.linked,
          'Reconnect your wallet.',
        );
        check(
          player?.latest && !room.results && room.clock() + room.offset < room.close,
          'Connect after bidding and before the auction closes.',
        );
        if (action === 'x-connect') {
          check(x.enabled && !player.xHandle, 'X sign-in is unavailable.');
          return send(200, { url: x.begin(room, user, origin) });
        }
        x.cancel(player);
        delete player.xHandle;
        action = 'state';
      }
      // Save mutations and clock-driven auction changes, not every poll.
      const cursor = room.rivals?.cursor, checked = room.checked, closed = !!room.results, started = room.started;
      const priorPoll = room.poll, priorHour = room.tradeHour, priorFinal = room.finalLeague;
      const clockChanged = () => priorFinal !== room.finalLeague || priorHour !== room.tradeHour ||
        priorPoll !== room.poll || cursor !== room.rivals?.cursor || checked !== room.checked ||
        closed !== !!room.results || started !== room.started;
      const persist = () => {
        if (!store) return;
        try { store.save(room); }
        catch (error) {
          if (!creating) store.reload(room.id);
          throw error;
        }
      };
      let result;
      try {
        result = room.handle(user, action, body, origin, options.quoteTransport);
      } catch (error) {
        // A late vote can be the first request to trigger the reveal.
        if (clockChanged()) persist();
        throw error;
      }
      if (action === 'prepare-wallet' || action === 'perp-quote') {
        // Save elapsed deadlines before yielding to the wallet or price service.
        try { if (clockChanged()) persist(); }
        catch (error) { await Promise.resolve(result).catch(()=>{}); throw error; }
        return send(200,await result);
      }
      if (clockChanged() || disconnectX || !['state','quote','challenge','practice'].includes(action)) persist();
      if (creating) rooms.set(room.id, room);
      // During selection the discovery snapshot is immutable for this season.
      if (action === 'state' && result.catalog && body.knownCatalog === room.id) {
        delete result.catalog;
        result.sameCatalog = true;
      }
      send(200, { ...result, xEnabled: x.enabled, models: ready && room.started && !!result.league });
    } catch (e) {
      if (e instanceof Invalid || e instanceof SyntaxError) return send(400, { error: e.message });
      console.error(e.message);
      send(500, { error: 'Local escrow unavailable. Refresh to check your bid.' });
    }
  });
  server.on('close', () => waitlist.close());
  if (store && !domain) {
    const {startOperator} = require('./operator.cjs');
    let stop;
    server.on('listening',()=>{ stop = startOperator(store,clock,options.operatorInterval); });
    server.on('close',()=>stop?.());
  }
  return server;
}
if (require.main === module) {
  const domain = process.env.KOMODO_DEMO_DOMAIN || process.env.RAILWAY_PUBLIC_DOMAIN;
  if (domain && !/^[a-z0-9.-]+$/.test(domain)) throw Error('Invalid demo domain');
  const port = domain ? 8080 : 4207;
  createServer({ domain, directory: join(__dirname, '../artifacts/auction-rooms') })
    .listen(port, domain ? '0.0.0.0' : '127.0.0.1', () => console.log('Komodo League · ' + (domain || '127.0.0.1:4207')));
}
module.exports = { createServer, Room };
