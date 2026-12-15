const seats = require('./seats.cjs');
const referendum = require('./referendum.cjs');
const { mark, scale } = require('./prices.cjs');
const { stageProgress } = require('../mobile/src/stageProgress.ts');
const { opening, unit: UNIT } = require('./public/weights.mjs');
const LIMIT = 720;

function valueAt(bid, state, hour) {
  const symbols = bid.symbols ?? ['SOL', 'USDC'];
  return state.positions.reduce((sum, p, i) =>
    sum + p.units * mark(hour, symbols[i]) * (UNIT / scale(symbols[i])), 0n);
}
function seasonHour(room, time) {
  return room.podium
    ? LIMIT
    : Math.max(0, Math.min(LIMIT, Math.floor(((time - room.tradingStart) * 24) / room.daySeconds)));
}

// Positions stay constant between swaps. Fill every elapsed hour at its
// own mark, including hours when nobody had the standings page open.
function observe(room, id, hour, state) {
  if (!room.observations.has(id)) room.observations.set(id, [0]);
  const path = room.observations.get(id);
  const initial = state.initial * opening;
  while (path.length <= hour) {
    const value = valueAt(room.winners.get(id), state, path.length);
    path.push(Number(((value - initial) * 10000n) / initial));
  }
  return path;
}

function beforeSwap(room, bid, time) {
  const state = seats.inspect(room.pool, room.pool.address(bid.player, bid.id));
  observe(room, bid.id, seasonHour(room, time), state);
}

function standings(room, time) {
  const hour = seasonHour(room, time);
  const rate = mark(hour);
  const rows = [];
  for (const [id, bid] of room.winners) {
    const state = seats.inspect(room.pool, room.pool.address(bid.player, id));
    const initial = state.initial * opening;
    const current = valueAt(bid, state, hour);
    const path = observe(room, id, hour, state);
    rows.push({
      id,
      growth: stageProgress(path, LIMIT).at(-1) * 50,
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
  const board = rows.map(({ id, value, growth, returnPpm, current, initial }, i) => {
    const prior = rows[i - 1];
    if (!prior || prior.current * initial !== prior.initial * current) rank = i + 1;
    return { id, value, returnPpm, rank, growth };
  });
  return { hour, rate: String(rate), board, tradingStart: room.tradingStart, vote: referendum.view(room),
    preparing: time < room.tradingStart && !room.podium, daySeconds: room.daySeconds };
}

module.exports = { standings, beforeSwap, mark, seasonHour };
