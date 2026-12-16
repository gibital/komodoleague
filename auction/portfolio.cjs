const seats = require('./seats.cjs');
const market = require('./market.cjs');
const { metadataOnly } = require('./token-policy.cjs');
const { core } = require('./coins.cjs');
const { check } = require('./identity.cjs');
const { split, limits } = require('./public/weights.mjs');

function vault(room, bid) {
  return seats.inspect(room.pool, room.pool.address(bid.player, bid.id));
}

function validate(catalog, initial, entries) {
  const { minimum, maximum } = limits(initial, catalog.limit);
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

// Configure immediately on settlement. Missed deadlines retain these targets.
function prepare(room) {
  if (!room.market) return;
  const optional = room.catalog.coins.slice(core.length);
  for (const [id, bid] of room.winners) {
    const symbols = [...core];
    if (bid.rival && optional.length)
      symbols.push(optional[(id * 17) % optional.length].symbol);
    const entries = split(symbols);
    if (bid.rival && symbols.length === 4) {
      const tilt = (id * 173) % 1400;
      entries[0][1] -= tilt;
      entries[3][1] += tilt;
    }
    bid.symbols = configure(room, bid, entries);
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
    const order = market.quote(room.pool, bid, from, spend, to, 0, true);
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
  const opened = room.pool.atomic(() =>
    [...room.winners.values()].map(bid => [bid, openSeat(room, bid, bid.symbols)]),
  );
  // Publish only after the entire opening batch has committed.
  for (const [bid, trades] of opened) for (const trade of trades) fill(bid, trade);
}
module.exports = { execute, fill, validate, configure, prepare, openPositions, pairs, save };
