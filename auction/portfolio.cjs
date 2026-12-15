const seats = require('./seats.cjs');
const market = require('./market.cjs');
const { core } = require('./coins.cjs');
const { check } = require('./identity.cjs');
const { split, limits } = require('./public/weights.mjs');

function vault(room, bid) {
  return seats.inspect(room.pool, room.pool.address(bid.player, bid.id));
}

function validate(catalog, initial, entries) {
  const { minimum, maximum } = limits(initial, catalog.limit);
  const available = new Set(catalog.coins.map(c => c.symbol));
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
    if (!weights.has(symbol)) submit(seats.remove(owner, seat, market.mintFor(symbol)));
  for (const symbol of weights.keys()) {
    if (symbols.includes(symbol)) continue;
    const mint = market.register(pool.vm, symbol);
    submit(seats.select(owner, seat, mint));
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

function openPositions(room) {
  if (!room.market) return;
  room.pool.atomic(() => {
    for (const bid of room.winners.values()) {
      const { initial, weights } = vault(room, bid);
      for (let i = 1; i < bid.symbols.length; i++) {
        const spend = initial * BigInt(weights[i]) / 10000n;
        const order = market.quote(room.pool, bid, 'SOL', spend, bid.symbols[i], 0, true);
        room.pool.send(bid.player, [order.instruction]);
      }
    }
  });
}
module.exports = { validate, configure, prepare, openPositions };
