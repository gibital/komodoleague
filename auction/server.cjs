const http = require('node:http');
const { readFileSync, readdirSync, existsSync, createReadStream } = require('node:fs');
const { join, extname } = require('node:path');
const { randomBytes, createHash } = require('node:crypto');
const { createX, callback } = require('./x.cjs');
const { Pool } = require('./chain.cjs');
const { dailyPrize } = require('./mpc/index.cjs');
const market = require('./market.cjs');
const seats = require('./seats.cjs');
const { Rivals } = require('./rivals.cjs');
const { rehearsalStore } = require('./rehearsal-store.cjs');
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
const { standings, beforeSwap, seasonHour, mark } = require('./standings.cjs');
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
const funded = 25000; // Disposable practice balance, in tenths. No per-bid collateral.
class Room {
  constructor({
    bots = true,
    seconds = 900,
    clock = now,
    draw,
    marketDir = market.defaultDirectory(),
  } = {}) {
    this.id = token();
    this.bots = bots;
    this.clock = clock;
    this.start = clock();
    this.close = this.start + seconds;
    this.daySeconds = seconds < DAY ? 60 : DAY;
    this.tradingStart = this.close + 3 * this.daySeconds;
    this.end = this.tradingStart + 30 * this.daySeconds;
    this.catalog = coinCatalog();
    this.started = false;
    this.offset = 0;
    this.pool = new Pool(this.chainTime(this.close), this.chainTime(this.close) + 3600, this.start);
    this.market = Boolean(marketDir);
    if (this.market) market.installMarket(this.pool.vm, marketDir);
    this.identity = new Identity();
    this.winners = new Map();
    this.observations = new Map();
    this.players = new Map();
    this.orders = new Map();
    this.invites = new Map();
    this.snapshot = { asOf: null, collateral: null, daySeconds: this.daySeconds };
    this.checked = this.start;
    if (bots) this.rivals = new Rivals(eggs.length, seconds, draw);
  }
  chainTime(t) {
    return this.start + Math.floor(((t - this.start) * DAY) / this.daySeconds);
  }
  progress(time) {
    if (this.podium) return;
    referendum.finalize(this, time);
    if (!this.started && time >= this.tradingStart) {
      this.pool.time(this.chainTime(this.tradingStart));
      portfolio.openPositions(this);
      this.started = true;
    }
    this.pool.time(this.chainTime(time));
  }
  sync() {
    const time = this.clock() + this.offset;
    if (this.results) {
      this.progress(time);
      return time;
    }
    // An event right on a daily boundary belongs to the following day.
    // Replay missed days in order so polling frequency cannot change a snapshot.
    while (time < this.close && this.checked + this.daySeconds <= time) {
      const boundary = this.checked + this.daySeconds;
      this.rivals?.playThrough(this, boundary - this.start - 1);
      this.pool.time(this.chainTime(boundary));
      // Prize snapshots never reset the contract's escrow contributor count.
      const { submissions, referred } = this.pool.economics();
      const snapshot = { ...this.snapshot };
      if (this.pool.parties) {
        try {
          if (this.prizeSerial !== submissions) {
            snapshot.prizeUnits = dailyPrize(this.pool, this.orders.values());
            this.prizeSerial = submissions;
          }
          snapshot.prizeAsOf = boundary;
          delete snapshot.prizeUnavailable;
        } catch {
          // A worker outage must not block bidding, escrow updates or settlement.
          console.error('Daily prize MPC failed. Retaining the previous snapshot.');
          snapshot.prizeUnavailable = true;
        }
      } else {
        // Existing rooms have no encrypted shares. Never decrypt them to backfill.
        delete snapshot.prizeUnits;
        snapshot.prizeUnavailable = true;
      }
      const collateral = this.pool.snapshot();
      if (collateral !== null) {
        Object.assign(snapshot, { asOf: boundary, collateral, boostUnits: referred });
      }
      this.snapshot = snapshot;
      this.checked = boundary;
    }
    this.rivals?.playThrough(this, time - this.start);
    this.pool.time(this.chainTime(Math.min(time, this.close)));
    if (time >= this.close && !this.results) {
      const results = eggs.map(() => ({ awarded: false, bidders: 0 })),
        runnerUp = eggs.map(() => 0);
      let totalBid = 0,
        seatPrizeUnits = 0,
        losingBoostUnits = 0;
      for (const bid of this.orders.values())
        if (!bid.opened) {
          this.pool.open(bid);
          bid.opened = true;
        }
      for (const bid of this.orders.values()) {
        if (!bid.settled) {
          this.pool.settle(bid);
          bid.settled = true;
        }
        const r = this.pool.result(bid),
          egg = results[bid.id];
        egg.bidders++;
        const { credits } = this.pool.charges(bid);
        totalBid += r.max + credits / 4;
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
      const participants = new Set([...this.orders.values()].map((b) => b.player));
      for (const p of participants)
        if (!p.withdrawn) {
          this.pool.withdraw(p);
          p.withdrawn = true;
        }
      const economics = this.pool.economics();
      if (economics.prizeUnits !== economics.submissions * 2 + losingBoostUnits + seatPrizeUnits)
        throw Error('Prize total does not match settled receipts.');
      this.economics = { ...economics, seatPrizeUnits, losingBoostUnits };
      if (this.rivals) this.rivalStats = this.rivals.stats;
      this.results = results;
      this.totalBid = totalBid;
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
    this.pool.payout(top.map((row) => row.owner));
    Object.assign(this.economics, this.pool.economics());
    this.podium = top.map(({ rank, owner }, i) => ({
      rank,
      owner,
      lamports: this.economics.prizeUnits * [17500000, 6250000, 1250000][i],
    }));
    return this.podium;
  }
  handle(session, action, body = {}, origin = 'http://localhost') {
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
          local && (!local.latest || target === session) && (!local.linked || local.linked === key),
          'Use your original bidding wallet. Wallet selection locks at the first bid.',
        );
        check(!target || target === session, 'Continue bidding in the original browser.');
        target = session;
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
      summary: { totalBid: this.totalBid },
      results: this.results,
      rivalStats: this.rivalStats,
      economics: this.economics,
      podium: this.podium,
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
      check(action === 'join' && this.players.size < 12, 'Open your auction again.');
      const ref = body.ref ? this.invites.get(body.ref) : undefined;
      check(!body.ref || ref, 'This referral link is invalid for this auction.');
      const p = this.pool.player();
      p.latest = null;
      this.pool.fund(p, funded, ref);
      this.players.set(user, p);
    }
    const player = this.players.get(user);
    let preview;
    if (action === 'hatch' || action === 'reveal') {
      check(this.results && !this.started && this.players.size === 1 && this.players.has(user)
        && time < this.tradingStart, 'Only solo rehearsals can skip preparation.');
      const voting = this.poll && !this.poll.result;
      check(action === 'reveal' ? voting : !voting, 'Check the leverage vote before hatching.');
      this.offset += (voting ? this.poll.deadline : this.tradingStart) - time;
      time = this.sync();
    } else if (['vote', 'portfolio', 'quote', 'swap'].includes(action)) {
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
        bid.symbols = portfolio.save(this, bid, body.allocations);
        bid.revision = (bid.revision ?? 0) + 1;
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
        let order;
        try {
          order = market.quote(this.pool, bid, side, BigInt(amount), to,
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
        player.order = null;
        beforeSwap(this, bid, time);
        try {
          // Reprice at execution while retaining the original preview minimum.
          if (this.catalog) market.practiceRoute(this.pool, order.side, order.to, seasonHour(this, time));
          this.pool.send(player, [order.instruction]);
        } catch {
          throw new Invalid('The route changed. Preview the trade again.');
        }
      }
    } else if (action === 'day') {
      const next = this.checked + this.daySeconds;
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
          bid = this.pool.lock(player, id, { range, validity, shares }, old);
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
        if (receipt.outcome === 'won') {
          receipt.runnerUp = this.runnerUp[id] || null;
          if (!connected || connected.key !== this.results[id].winner) {
            delete receipt.vault;
            delete receipt.unlockAt;
            mine.push(receipt);
            continue;
          }
          const vault = seats.inspect(this.pool, this.pool.address(player, id));
          const symbols = bid.symbols ?? ['SOL', 'USDC'];
          receipt.holdings = Object.fromEntries(symbols.map((s, i) => [s, String(vault.positions[i].units)]));
          receipt.allocations = symbols.map((s, i) => [s, vault.weights[i]]);
          receipt.initial = String(vault.initial);
          receipt.revision = bid.revision ?? 0;
          if (this.poll && !this.poll.result) receipt.vote = referendum.receipt(this, id);
          receipt.canTrade = this.market && this.started && !this.podium && time >= this.tradingStart && time < this.end;
          if (this.started) receipt.pairs = portfolio.pairs(this, symbols);
          if (this.started) receipt.prices = Object.fromEntries(symbols.map(s => [s, String(mark(seasonHour(this, time), s))]));
        }
      }
      mine.push(receipt);
    }
    return {
      room: this.id,
      eggs,
      funded,
      market: this.market,
      catalog: this.results && !this.started && this.market && mine.some(b => b.vault) ? this.catalog : undefined,
      feeTicks: 1,
      splitHostFee: true,
      referred: Boolean(player.target),
      rivalStats: this.rivalStats,
      economics: this.economics,
      podium: this.podium,
      reader: this.pool.reader.reader,
      parties: this.pool.parties?.map((p) => p.public),
      latest: player.latest,
      season: hex(this.pool.season.toBuffer()),
      owner: hex(player.publicKey.toBuffer()),
      identity,
      canPractice: canPractice(),
      linked: Boolean(player.linked),
      league: this.results ? standings(this, time) : undefined,
      preview,
      time,
      close: this.close,
      canSkipDay: Boolean(
        this.rivals &&
          this.players.size === 1 &&
          !this.results &&
          this.checked + this.daySeconds < this.close,
      ),
      solo: this.players.size === 1,
      bots: this.bots,
      mine,
      xHandle: player.xHandle ?? null,
      summary: this.results ? { totalBid: this.totalBid } : this.snapshot,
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
function createServer(options = {}) {
  const clock = options.clock ?? now;
  const store = options.directory && rehearsalStore(options.directory, Room, clock);
  const rooms = store?.rooms ?? new Map();
  const builds = join(__dirname, 'review/build');
  const models = new Map(eggs.map(({name,id}) => ['/models/' + name.toLowerCase() + '.js', id]));
  const ready = existsSync(join(builds, 'league.mjs'));
  const x = createX(options.x);
  const dir = join(__dirname, 'public');
  const files = new Set(
    readdirSync(dir, { recursive: true })
      .filter((file) => types[extname(file)])
      .map((file) => '/' + file),
  );
  return http.createServer(async (req, res) => {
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
      const host = req.headers.host;
      check(
        host === '127.0.0.1:' + req.socket.localPort || host === 'localhost:' + req.socket.localPort,
        'Use the local address.',
      );
      const origin = 'http://' + host;
      const session = req.headers.cookie?.match(/(?:^|; )kl=([a-f0-9]{32})(?:;|$)/)?.[1];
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
        const pathname = req.url.split('?', 1)[0];
        const file = pathname === '/' || pathname === '/clearing' ? '/index.html' : pathname;
        if (models.has(file) || file === '/models/league.mjs') {
          const room = rooms.get(new URL(req.url, origin).searchParams.get('room'));
          const path = join(builds, file.slice('/models/'.length));
          if (!room?.started || !room.results || (models.has(file) && !room.winners.has(models.get(file))) ||
              !existsSync(path)) return send(404, { error: 'Unavailable' });
          res.writeHead(200, { 'Content-Type': 'text/javascript' });
          const stream = createReadStream(path);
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
        if (!files.has(file)) return send(404, { error: 'Missing file' });
        const data = readFileSync(join(dir, file));
        res.writeHead(200, { 'Content-Type': types[extname(file)] });
        return res.end(data);
      }
      check(
        req.method === 'POST' &&
          req.headers.origin === 'http://' + host &&
          req.headers['content-type'] === 'application/json',
        'Local requests only.',
      );
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        check(raw.length < 8192, 'Request too large.');
      }
      const body = JSON.parse(raw);
      check(body && typeof body === 'object', 'Invalid request.');
      const user = session || token();
      res.setHeader('Set-Cookie', 'kl=' + user + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400');
      let action = req.url.slice(1),
        room = rooms.get(body.room);
      const creating = action === 'create';
      if (creating) {
        for (const [id, existing] of rooms)
          if (existing.end - existing.offset < clock() - 3600) {
            if (store) store.remove(id);
            else rooms.delete(id);
          }
        check(rooms.size < 32, 'All local season slots are in use. Try again when older rehearsals expire.');
        room = new Room({ ...options, bots: body.bots !== false });
        action = 'join';
      }
      if (!room) return send(404, { error: 'This local auction has expired. Start a new auction.' });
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
      const priorPoll = room.poll;
      let result;
      try {
        result = room.handle(user, action, body, origin);
      } catch (error) {
        // A late vote can be the first request to trigger the reveal.
        if (priorPoll !== room.poll && room.poll?.result) store?.save(room);
        throw error;
      }
      if (disconnectX || !['state', 'quote', 'challenge', 'practice'].includes(action) ||
          priorPoll !== room.poll || cursor !== room.rivals?.cursor || checked !== room.checked || closed !== !!room.results || started !== room.started)
        store?.save(room);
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
}
if (require.main === module) {
  const port = 4207;
  createServer({ directory: join(__dirname, '../artifacts/auction-rooms') }).listen(port, '127.0.0.1', () =>
    console.log('Komodo League · http://127.0.0.1:' + port),
  );
}
module.exports = { createServer, Room };
