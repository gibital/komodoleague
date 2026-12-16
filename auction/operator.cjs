// One writer per local store. All transitions are synchronous with the HTTP
// handler, so a timer and an incoming request cannot settle the same bid twice.
const { seasonHour } = require('./standings.cjs');

function due(room, time) {
  if (room.guided || !room.format || room.finalLeague) return false;
  if (!room.results) return time >= room.close || time >= room.checked + room.interval;
  if (time >= room.end) return true;
  if (!room.started)
    return time >= room.tradingStart || (room.poll && !room.poll.result && time >= room.poll.deadline);
  return room.tradeHour < seasonHour(room,time) &&
    [...room.winners.values()].some(b=>b.position || b.rules?.length);
}

function runOperator(store, clock, onError = (id)=>console.error('Season update failed. Retrying',id)) {
  let saved = 0;
  for (const room of store.rooms.values()) {
    if (!due(room,clock()+room.offset)) continue;
    try {
      room.sync();
      store.save(room);
      saved++;
    } catch (error) {
      // Recover all references, proof openings, VM balances and award receipts
      // together. Never expose a partially advanced ledger to the next request.
      try { store.reload(room.id); }
      catch { store.rooms.delete(room.id); }
      onError(room.id,error);
    }
  }
  return saved;
}

function startOperator(store,clock,interval=1000) {
  const tick = ()=>runOperator(store,clock);
  const timer = setInterval(tick,interval);
  timer.unref();
  tick();
  return ()=>clearInterval(timer);
}
module.exports = {runOperator,startOperator};
