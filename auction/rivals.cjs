const { randomInt } = require('node:crypto');

// All ranges are inclusive, except the upper bound passed to randomInt.
// Choose a tier first, then draw uniformly in integer 0.1 SOL ticks.
function popularity(draw) {
  const roll = draw(100);
  if (roll < 65) return 2 + draw(3);
  if (roll < 95) return 5 + draw(3);
  return 8 + draw(5);
}
function maximum(draw) {
  const roll = draw(100);
  if (roll < 60) return 1 + draw(20);
  if (roll < 90) return 21 + draw(40);
  if (roll < 99) return 61 + draw(90);
  return 151 + draw(150);
}
function shuffle(list, draw) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Plan before any human bids. The plan stays server-side and has no access
// to a participant's wallet, sealed amount or current rank.
function planRivals(lots, seconds, draw = randomInt) {
  const seats = Array.from({ length: lots }, (_, id) => ({ id, count: popularity(draw) }));
  const count = Math.min(
    36 + draw(19),
    seats.reduce((sum, e) => sum + e.count, 0),
  );
  const wallets = Array.from({ length: count }, () => ({ funding: 0, eggs: [] }));
  const events = [];
  const firstWindow = Math.max(1, Math.floor(seconds * 0.9));
  // Deal each wallet one position before reusing any. A wallet can compete
  // on several eggs but never appears twice on the same egg.
  const unused = shuffle(wallets.slice(), draw);
  for (const egg of shuffle(seats, draw)) {
    const used = new Set();
    while (used.size < egg.count) {
      const remaining = wallets.filter((w) => !used.has(w));
      const wallet = unused.pop() ?? remaining[draw(remaining.length)];
      used.add(wallet);
      const ticks = maximum(draw),
        at = draw(firstWindow);
      const raise = ticks > 1 && at < seconds - 1 && draw(100) < 25;
      const position = { wallet, id: egg.id };
      wallet.funding += ticks + (raise ? 2 : 1);
      events.push({ position, at, ticks: raise ? 1 + draw(ticks - 1) : ticks });
      if (raise) events.push({ position, at: at + 1 + draw(seconds - at - 1), ticks, raise: true });
    }
  }
  events.sort((a, b) => a.at - b.at);
  const active = [];
  for (const { position, raise } of events) {
    if (raise) continue;
    const { wallet } = position;
    if (!wallet.eggs.length) {
      if (active.length && draw(100) < 35) {
        const inviter = active[draw(active.length)];
        wallet.target = inviter.eggs[draw(inviter.eggs.length)];
      }
      wallet.index = active.length;
      active.push(wallet);
    }
    wallet.eggs.push(position);
  }
  return { events, wallets };
}

class Rivals {
  constructor(lots, seconds, draw) {
    const { events, wallets } = planRivals(lots, seconds, draw);
    this.events = events;
    this.cursor = 0;
    const positions = wallets.reduce((sum, w) => sum + w.eggs.length, 0);
    this.stats = {
      wallets: wallets.length,
      referred: wallets.filter((w) => w.target).length,
      positions,
      raises: events.length - positions,
    };
  }
  // Execute each scheduled action exactly once through the same escrow,
  // proof verification, fee and referral paths as the rehearsal wallets.
  playThrough(room, elapsed) {
    while (this.cursor < this.events.length) {
      const event = this.events[this.cursor];
      if (event.at > elapsed) break;
      const { position, ticks, at } = event;
      const { wallet, id } = position;
      room.pool.time(room.chainTime(room.start + at));
      if (!wallet.player) {
        const player = room.pool.player();
        room.pool.fund(player, wallet.funding, wallet.target?.bid);
        wallet.player = player;
      }
      position.bid = room.pool.bid(wallet.player, id, ticks, position.bid);
      position.bid.rival = true;
      room.orders.set('rival:' + wallet.index + ':' + id, position.bid);
      this.cursor++;
    }
  }
}
module.exports = { planRivals, Rivals };
