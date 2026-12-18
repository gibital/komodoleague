const seats = require('./seats.cjs');
const { raw, scale } = require('./prices.cjs');
const { TICK } = require('./chain.cjs');
const market = require('./market.cjs');
const { metadataOnly } = require('./token-policy.cjs');
const { core } = require('./coins.cjs');
const { check } = require('./identity.cjs');
const { randomInt } = require('node:crypto');
const { split, limits, distribute } = require('./public/weights.mjs');

function vault(room, bid) {
  if (bid.paper) return bid.paper;
  return seats.inspect(room.pool, room.pool.address(bid.player, bid.id));
}

function validate(catalog, initial, entries) {
  const { minimum, maximum } = limits(initial, catalog.limit, catalog.openingRate);
  const available = new Set(catalog.coins.filter(c => !catalog.routes ||
    (['SOL','USDC'].includes(c.route?.base) && c.symbol !== c.route.base)).map(c => c.symbol));
  check(Array.isArray(entries) && entries.length >= 2 && entries.length <= maximum,
    'Select between 2 and ' + maximum + ' coins.');
  const weights = new Map();
  let total = 0;
  for (const entry of entries) {
    check(Array.isArray(entry) && entry.length === 2, 'Invalid allocation.');
    const [symbol, weight] = entry;
    check(available.has(symbol) && !weights.has(symbol), 'Select each eligible coin once.');
    check(Number.isInteger(weight) && weight >= minimum && weight <= 10000,
      'Each coin needs at least ' + (minimum / 100).toFixed(2) + '%.');
    weights.set(symbol, weight);
    total += weight;
  }
  check(core.slice(0, 2).every(symbol => weights.has(symbol)), 'Keep SOL and USDC.');
  check(total === 10000, 'Allocate exactly 100%.');
  return weights;
}

// Read the exact wrapped SOL from custody. Only the simulated ledger uses
// game units. Users cannot trade or withdraw a multiplied token balance.
function paperAllocation(catalog, initial, entries) {
  const weights = validate(catalog, initial, entries);
  const symbols = ['SOL','USDC', ...Array.from(weights.keys()).filter(s => s !== 'SOL' && s !== 'USDC')];
  return symbols.map(s => [s, weights.get(s)]);
}
function paperBook(room, bid, entries) {
  const { pool, catalog } = room;
  const receipt = pool.result(bid);
  const collateral = BigInt(receipt.trading * 4) * pool.tick / 4n;
  const initial = collateral * (TICK / pool.tick);
  const address = pool.address(bid.player, bid.id);
  const {seat} = seats.addresses(address);
  if (!seats.catalogHash(catalog).equals(pool.catalogHash)) throw Error('Changed catalog');
  if (entries) {
    pool.send(bid.player, [seats.allocatePaper(bid.player.publicKey,seat,catalog,paperAllocation(catalog, initial, entries))]);
  }
  const { allocation } = seats.verifyPaper(pool,address,bid.player,bid.id,collateral);
  return paperPositions(catalog, initial, collateral, allocation);
}
function paperPositions(catalog, initial, collateral, allocation) {
  return {
    initial, collateral, weights: allocation.map(([,weight])=>weight),
    positions: allocation.map(([index]) => {
      const symbol = catalog.coins[index].symbol;
      return {symbol, units:symbol === 'SOL' ? initial : 0n};
    }),
  };
}

function quote(room,bid,from,amount,to,hour,opening=false) {
  if (!bid.paper) return market.quote(room.pool,bid,from,amount,to,hour,opening);
  const input = bid.paper.positions.find(p => p.symbol === from);
  const output = bid.paper.positions.find(p => p.symbol === to);
  check(input && output && input !== output && amount > 0n && input.units >= amount, 'Invalid paper trade.');
  const { replay } = room.pool;
  const received = amount * raw(hour,from,replay) * scale(to) * (opening ? 10000n : 9980n) /
    (scale(from) * raw(hour,to,replay) * 10000n);
  check(received > 0n, 'Trade too small.');
  const minimum = received - received / 100n;
  return { label:'Simulated market', received, minimum, instruction:{from,to,amount,minimum,opening} };
}

function configure(room, bid, entries) {
  const pool = room.pool;
  const { seat, initial } = vault(room, bid);
  const weights = validate(room.catalog, initial, entries);
  const owner = bid.player.publicKey;
  const submit = ix => pool.send(bid.player, [ix]);
  const previous = bid.symbols ?? ['SOL', 'USDC'];
  const symbols = previous.filter(symbol => weights.has(symbol));
  for (const symbol of previous)
    if (!weights.has(symbol)) submit(seats.remove(owner, seat, market.mintFor(symbol),market.tokenProgram(pool.vm,market.mintFor(symbol))));
  for (const symbol of weights.keys()) {
    if (symbols.includes(symbol)) continue;
    const coin = room.catalog.coins.find(c => c.symbol === symbol);
    if (coin?.equity) check(room.catalog.historical && pool.replay?.prices[symbol] &&
      coin.route?.simulated && !pool.catalogHash, 'Equities require historical simulation.');
    check(!coin?.token2022 || metadataOnly(coin.extensions), 'Unsupported Token-2022 extensions.');
    const mint = market.register(pool.vm, symbol, coin?.token2022);
    submit(seats.select(owner, seat, mint,market.tokenProgram(pool.vm,mint)));
    symbols.push(symbol);
  }
  const targets = symbols.map(s => weights.get(s));
  submit(seats.weights(owner, seat, targets));
  const result = vault(room, bid);
  check(result.positions.length === symbols.length && result.positions.every((p, i) =>
    p.mint.equals(market.mintFor(symbols[i])) && result.weights[i] === targets[i]),
    'Could not confirm the vault selection.');
  return symbols;
}

// Choose once, before any price movement. Orders go through the same
// screened pairs, position limits, fills and fee model as player orders.
function rivalPlan(catalog, initial, draw = randomInt) {
  const { minimum, maximum } = limits(initial, catalog.limit, catalog.openingRate);
  const symbols = core.slice(0, maximum);
  const options = catalog.coins.slice(core.length);
  const count = Math.min(maximum - symbols.length, options.length, 1 + draw(3));
  for (let i = 0; i < count; i++) symbols.push(options.splice(draw(options.length), 1)[0].symbol);
  const entries = distribute(symbols.map(s => [s, 1 + draw(100)]), minimum);
  const trigger = ['hold', 'schedule', 'rise', 'fall', 'above'][draw(5)];
  if (trigger === 'hold') return { entries, rules: [] };
  // Buy triggers monitor the token being accumulated (the trading desk
  // monitors the source for sells and the destination for USDC buys).
  const candidates = symbols.filter(s => s !== 'USDC' && (trigger === 'schedule' ||
    trigger === 'above' || catalog.coins.find(c => c.symbol === s).route?.base === 'USDC'));
  const asset = candidates[draw(candidates.length)];
  const base = catalog.coins.find(c => c.symbol === asset).route?.base ?? 'USDC';
  const [side, to] = trigger === 'above' ? [asset, base] : [base, asset];
  const interval = [24, 48, 72][draw(3)];
  return { entries, rules: [{ id:1, side, to, percent:5 + draw(21), trigger,
    interval, runs:4 + draw(9), lookback:24, threshold:150 + draw(451), next:interval }] };
}

// Configure immediately on settlement. Missed deadlines retain these targets.
function prepare(room) {
  if (!room.market) return;
  for (const bid of room.winners.values()) {
    let entries = split(core);
    if (bid.rival) {
      const initial = room.pool.catalogHash
        ? BigInt(room.pool.result(bid).trading * 4) * TICK / 4n
        : vault(room, bid).initial;
      const plan = rivalPlan(room.catalog, initial);
      entries = plan.entries;
      bid.rules = plan.rules;
    }
    if (room.pool.catalogHash) {
      bid.paper = paperBook(room,bid,bid.rival ? entries : null);
      bid.symbols = bid.paper.positions.map(p => p.symbol);
    } else bid.symbols = configure(room, bid, entries);
  }
}

function bases(room) {
  return new Map(room.catalog?.coins.map(c => [c.symbol, c.route?.base]) ?? []);
}

function pairs(room, symbols) {
  if (!room.catalog?.routes) return undefined; // Preserve old seasons.
  const base = bases(room);
  return Object.fromEntries(symbols.map(s => [s, symbols.filter(t => base.get(s) === t || base.get(t) === s)]));
}

// Only executed orders belong in public inspection. Keep previews and
// private strategy events separate, including when saving a trial allocation.
function fill(bid, event) {
  bid.fills ??= [];
  bid.fills.unshift(event);
  if (bid.fills.length > 5) bid.fills.pop();
}

// Read actual token deltas. A quote may be stale or leave input dust.
function execute(room, bid, instruction, from, to, hour) {
  const { pool } = room;
  if (bid.paper) {
    const { amount, minimum, opening } = instruction;
    check(instruction.from === from && instruction.to === to && hour < 720, 'Invalid order.');
    const {received} = quote(room,bid,from,amount,to,hour,opening);
    check(received >= minimum,'Quote expired.');
    bid.paper.positions.find(p=>p.symbol===from).units -= amount;
    bid.paper.positions.find(p=>p.symbol===to).units += received;
    return {hour,from,to,amount:String(amount),received:String(received)};
  }
  const { seat } = seats.addresses(pool.address(bid.player, bid.id));
  const src = seats.asset(seat, market.mintFor(from));
  const dest = seats.asset(seat, market.mintFor(to));
  const balance = key => pool.data(key).readBigUInt64LE(64);
  const before = balance(src), prior = balance(dest);
  pool.send(bid.player, [instruction]);
  return { hour, from, to, amount: String(before - balance(src)), received: String(balance(dest) - prior) };
}

function openSeat(room, bid, symbols, verify = false) {
  const opening = [];
  const { initial, weights } = vault(room, bid);
  const base = bases(room);
  function swap(from, spend, to) {
    const order = quote(room, bid, from, spend, to, 0, true);
    const trade = execute(room, bid, order.instruction, from, to, 0);
    if (!verify) opening.push({ ...trade, opening: true });
    return BigInt(trade.received);
  }
  for (let i = 1; i < symbols.length; i++) {
    const target = symbols[i];
    const from = room.catalog.routes ? base.get(target) : 'SOL';
    const spend = initial * BigInt(weights[i]) / 10000n;
    // Route a USDC-quoted allocation through the screened bridge. Spend
    // only this leg's proceeds, preserving the independently weighted USDC.
    const input = from === 'USDC' ? swap('SOL', spend, 'USDC') : spend;
    swap(from, input, target);
  }
  if (verify) {
    const { seat, positions } = vault(room, bid);
    market.verifyRelease(room.pool, bid, seat, positions, room.chainTime(room.end));
    for (let i = symbols.length - 1; i > 0; i--) {
      const from = symbols[i];
      swap(from, positions[i].units, base.get(from));
    }
  }
  return opening;
}

function save(room, bid, entries) {
  return room.pool.atomic(() => {
    if (bid.paper) {
      bid.paper = paperBook(room,bid,entries);
      return bid.paper.positions.map(p=>p.symbol);
    }
    const symbols = configure(room, bid, entries);
    if (room.catalog.routes) {
      try {
        room.pool.preview(() => {
          room.pool.time(room.chainTime(room.tradingStart));
          openSeat(room, bid, symbols, true);
        });
      } catch {
        check(false, 'The practice vault could not buy and sell this allocation or verify withdrawal. Your previous plan is unchanged.');
      }
    }
    return symbols;
  });
}

function openPositions(room) {
  if (!room.market) return;
  if (room.pool.catalogHash) {
    // Stage all openings on detached ledgers so a failed batch can retry.
    const batch = [...room.winners.values()].map(bid => {
      const paper = structuredClone(bid.paper);
      const trades = openSeat(room, {...bid,paper}, bid.symbols);
      return {bid,paper,trades};
    });
    for (const {bid,paper,trades} of batch) {
      bid.paper = paper;
      for (const trade of trades) fill(bid,trade);
    }
    return;
  }
  const opened = room.pool.atomic(() =>
    [...room.winners.values()].map(bid => [bid, openSeat(room, bid, bid.symbols)]),
  );
  // Publish only after the entire opening batch has committed.
  for (const [bid, trades] of opened) for (const trade of trades) fill(bid, trade);
}
module.exports = { rivalPlan, paperAllocation, paperBook, paperPositions, vault, quote, execute, fill, validate, configure, prepare, openPositions, pairs, save };
