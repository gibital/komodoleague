const seats = require('./seats.cjs');
const market = require('./market.cjs');
const UNIT = 1000000000n;
const LIMIT = 720;
const opening = 150000000n; // USDC base units for one SOL
function mark(hour) {
  // A common synthetic benchmark, independent of user trades and pool depth.
  return (
    opening +
    BigInt(Math.round(10500000 * Math.sin(hour / 31) + 3400000 * Math.sin(hour / 7) + hour * 11000))
  );
}
function standings(room, time) {
  const hour = room.podium
    ? LIMIT
    : Math.max(0, Math.min(LIMIT, Math.floor(((time - room.close) * 24) / room.daySeconds)));
  const rate = mark(hour);
  const rows = [];
  for (const [id, bid] of room.winners) {
    const state = seats.inspect(room.pool, room.pool.address(bid.player, id));
    const [sol, usdc] = state.positions;
    const initial = state.initial * opening;
    const current = sol.units * rate + usdc.units * UNIT;
    rows.push({
      id,
      initial,
      current,
      returnPpm: Number(((current - initial) * 1000000n) / initial),
      value: String(current / UNIT),
    });
  }
  rows.sort((a, b) => {
    const delta = b.current * a.initial - a.current * b.initial;
    return delta === 0n ? a.id - b.id : delta > 0n ? 1 : -1;
  });
  let rank = 0;
  const board = rows.map(({ id, value, returnPpm, current, initial }, i) => {
    const prior = rows[i - 1];
    if (!prior || prior.current * initial !== prior.initial * current) rank = i + 1;
    return { id, value, returnPpm, rank };
  });
  return { hour, rate: String(rate), board };
}

// Give each simulated winner a different opening allocation. Real players
// keep full control over their own seats. Run once, in lot order.
function openRivalPositions(room) {
  if (!room.market || !room.rivals) return;
  for (const [id, bid] of room.winners) {
    if (!bid.rival) continue;
    const seat = seats.inspect(room.pool, room.pool.address(bid.player, id));
    const pct = (id * 37 + 11) % 91;
    if (!pct) continue;
    try {
      const order = market.quote(room.pool, bid, 'SOL', (seat.initial * BigInt(pct)) / 100n);
      room.pool.send(bid.player, [order.instruction]);
    } catch (error) {
      // An unfilled rival stays in SOL.
      console.warn('Rival opening swap unavailable for seat', id, error.message);
    }
  }
}
module.exports = { standings, openRivalPositions, mark };
