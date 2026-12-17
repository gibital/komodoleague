// The coordinator simulates derivatives. Spot orders use the paper ledger
// or the practice Jupiter adapter. Cash, fees and prices are micro-USDC.
const { check } = require('./identity.cjs');
const { mark, raw } = require('./prices.cjs');
const { pairs, execute, fill, vault, quote: spotQuote } = require('./portfolio.cjs');

const perps = require('./perps.cjs');
const { randomUUID } = require('node:crypto');
// Deliberately ephemeral. Never serialize a pending quote in a room snapshot.
const pending = new WeakMap();


const cash = (bid) => bid.cash ?? 0n;
const margin = (bid) => bid.position?.margin ?? 0n;
function available(bid, balance) {
  // Gains can fund another contract. They aren't SPL tokens, so a spot
  // debit can never exceed the actual token balance.
  const free = balance + cash(bid) - margin(bid);
  return free < balance ? free : balance;
}
function pnl(p, hour, replay) {
  if (!p) return 0n;
  const direction = p.side === 'long' ? 1n : -1n;
  const gross = (direction * p.size * (perps.price(p, hour, replay) - p.entry)) / p.entry;
  const fees = perps.fees(p, hour);
  return gross - fees < -p.margin ? -p.margin : gross - fees;
}
function adjustment(bid, hour, replay) {
  return cash(bid) + pnl(bid.position, hour, replay);
}
function record(bid, hour, text) {
  bid.history ??= [];
  bid.history.unshift({ hour, text });
  bid.history.length = Math.min(bid.history.length, 20);
  bid.tradeRevision = (bid.tradeRevision ?? 0) + 1;
}
function close(bid, hour, reason, replay) {
  const net = pnl(bid.position, hour, replay);
  fill(bid, { hour, action: 'Closed', market: bid.position.jupiter?.market ?? 'SOL',
    side: bid.position.side, net: String(net) });
  bid.cash = cash(bid) + net;
  record(bid, hour, reason + ' · ' + (net > 0n ? '+' : '') + (Number(net) / 1e6).toFixed(4) + ' USDC');
  delete bid.position;
}
const integer = (n, low, high) => Number.isInteger(n) && n >= low && n <= high;
function terms(room, bid, body) {
  const symbols = bid.symbols ?? ['SOL', 'USDC'];
  check(perps.allowed(bid).includes(body.market ?? 'SOL'), 'Choose a perpetual market locked at hatch.');
  const { side, leverage, collateral, stop, take } = body;
  const cap = room.poll?.result?.cap;
  check(cap !== 0, 'Spot only. Perpetuals are disabled for this season.');
  check(
    cap && symbols.includes('SOL') && symbols.includes('USDC') && !bid.position,
    'Perpetual unavailable or already open.',
  );
  check(
    ['long', 'short'].includes(side) && integer(leverage, 1, cap),
    'Choose a direction and stay within the season cap.',
  );
  check(typeof collateral === 'string' && /^[1-9]\d{0,14}$/.test(collateral), 'Enter USDC margin.');
  const amount = BigInt(collateral);
  const balance = vault(room, bid).positions[symbols.indexOf('USDC')].units + cash(bid);
  check(amount >= 1000000n && amount <= balance, 'Use at least 1 USDC within your free margin.');
  check(integer(stop, 0, 89) && integer(take, 0, 1000), 'Check the exit percentages.');

  return { side, leverage, amount, stop, take };
}
const fingerprint = (b) =>
  JSON.stringify([b.market, b.side, b.leverage, b.collateral, b.stop, b.take, b.revision]);
async function quotePerp(room, bid, body, session, transport) {
  check(body.revision === (bid.tradeRevision ?? 0), 'This seat changed. Check the latest position.');
  terms(room, bid, body);
  const start = room.clock();
  const previous = pending.get(bid);
  check(!previous || start >= previous.start + 2, 'Wait two seconds before refreshing.');
  const offer = {
    session,
    start,
    offset: room.offset,
    terms: fingerprint(body),
    key: randomUUID(),
    until: start + 30,
  };
  pending.set(bid, offer);
  const quote = await perps.preview(body, transport);
  check(
    pending.get(bid) === offer &&
      room.offset === offer.offset &&
      !bid.position &&
      room.clock() < offer.until &&
      body.revision === (bid.tradeRevision ?? 0) &&
      room.clock() + room.offset < room.end,
    'Seat changed. Request a new quote.',
  );
  offer.quote = quote;
  return { quote, quoteKey: offer.key, validSeconds: offer.until - room.clock() };
}
function control(room, bid, hour, body, session) {
  check(body.revision === (bid.tradeRevision ?? 0), 'This seat changed. Check the latest position.');
  const symbols = bid.symbols ?? ['SOL', 'USDC'];

  switch (body.command) {
    case 'open': {
      const { side, leverage, amount, stop, take } = terms(room, bid, body);
      const jupiter = body.quoteKey !== undefined;
      let quote;
      if (jupiter) {
        const offer = pending.get(bid);
        check(
          offer?.quote &&
            offer.key === body.quoteKey &&
            offer.session === session &&
            offer.offset === room.offset &&
            offer.until > room.clock() &&
            offer.terms === fingerprint(body),
          'Jupiter preview expired or changed. Request a fresh quote.',
        );
        quote = offer.quote;
      } else check((body.market ?? 'SOL') === 'SOL', 'Request a Jupiter quote for that market.');
      pending.delete(bid);
      bid.position = {
        side,
        leverage,
        margin: amount,
        size: quote ? BigInt(quote.size) : amount * BigInt(leverage),
        entry: quote ? BigInt(quote.entry) : mark(hour, 'SOL', room.pool.replay),
        ...(quote ? { jupiter: quote } : {}),
        hour,
        stop,
        take,
      };
      fill(bid, { hour, action: 'Opened', market: quote?.market ?? 'SOL', side, leverage });
      record(
        bid,
        hour,
        'Opened ' + (quote ? 'Jupiter ' + quote.market : 'SOL') + ' ' + side + ' · ' + leverage + '×',
      );
      break;
    }
    case 'close':
      check(bid.position, 'No open position.');
      close(bid, hour, 'Closed ' + (bid.position.jupiter?.market ?? 'SOL') + ' ' + bid.position.side, room.pool.replay);
      break;
    case 'remove':
      check(
        bid.rules?.some((r) => r.id === body.rule),
        'Rule no longer active.',
      );
      bid.rules = bid.rules.filter((r) => r.id !== body.rule);
      record(bid, hour, 'Removed rule ' + body.rule);
      break;
    case 'add': {
      const { side, to, percent, interval, runs, trigger, threshold, lookback } = body;
      const allowed = pairs(room, symbols);
      check(
        symbols.includes(side) &&
          symbols.includes(to) &&
          side !== to &&
          (!allowed || allowed[side].includes(to)),
        'Choose a selected, screened pair.',
      );
      check(
        ['schedule', 'rise', 'fall', 'above', 'below'].includes(trigger) &&
          integer(percent, 1, 100) &&
          integer(interval, 1, 719 - hour) &&
          integer(runs, 1, 120),
        'Check size, interval and fill count.',
      );
      check(
        integer(lookback, 1, 168) &&
          integer(threshold, 0, 10000) &&
          (trigger === 'schedule' || threshold > 0),
        'Check the trigger and lookback.',
      );
      bid.rules ??= [];
      check(bid.rules.length < 6, 'A seat supports six active rules.');
      const id = (bid.tradeRevision ?? 0) + 1;
      bid.rules.push({
        id,
        side,
        to,
        percent,
        interval,
        runs,
        trigger,
        threshold,
        lookback,
        next: hour + interval,
      });
      record(bid, hour, 'Added rule ' + id + ' · ' + side + ' → ' + to);
      break;
    }
    default:
      check(false, 'Unknown trading action.');
  }
  delete bid.player.order;
}

function test(rule, hour, replay) {
  if (rule.trigger === 'schedule') return true;
  if (hour < rule.lookback) return false;
  const symbol = rule.side === 'USDC' ? rule.to : rule.side;
  const current = raw(hour, symbol, replay);
  if (rule.trigger === 'above' || rule.trigger === 'below') {
    let sum = 0n;
    for (let i = 1; i <= rule.lookback; i++) sum += raw(hour - i, symbol, replay);
    const delta = current * BigInt(rule.lookback) - sum;
    return (rule.trigger === 'above' ? delta : -delta) * 10000n >= BigInt(rule.threshold) * sum;
  }
  const past = raw(hour - rule.lookback, symbol, replay);
  return (
    (rule.trigger === 'rise' ? current - past : past - current) * 10000n >= BigInt(rule.threshold) * past
  );
}

function settleHour(room, bid, hour) {
  const { replay } = room.pool;
  const p = bid.position;
  if (p) {
    const net = pnl(p, hour, replay);
    const reason = (p.jupiter ? perps.liquidated(p, hour) || net <= -p.margin : net * 100n <= -90n * p.margin)
      ? 'Liquidated'
      : p.stop && net * 100n <= -BigInt(p.stop) * p.margin
        ? 'Stop loss'
        : p.take && net * 100n >= BigInt(p.take) * p.margin
          ? 'Take profit'
          : hour === 720
            ? 'Season close'
            : null;
    if (reason) close(bid, hour, reason, replay);
  }
  for (const rule of bid.rules ?? []) {
    if (hour === 720 || rule.next > hour) continue;
    rule.next = hour + rule.interval;
    if (!test(rule, hour, replay)) continue;
    const units = vault(room, bid).positions[bid.symbols.indexOf(rule.side)].units;
    const free = rule.side === 'USDC' ? available(bid, units) : units;
    const amount = (free * BigInt(rule.percent)) / 100n;
    try {
      const order = spotQuote(room, bid, rule.side, amount, rule.to, hour);
      fill(bid, execute(room, bid, order.instruction, rule.side, rule.to, hour));
      rule.runs--;
      record(bid, hour, 'Rule ' + rule.id + ' · ' + rule.percent + '% ' + rule.side + ' → ' + rule.to);
    } catch {
      const reason = free <= 0n ? 'No spendable ' + rule.side
        : !amount ? 'Order rounds to zero ' + rule.side
        : 'Could not quote or execute ' + rule.side + ' → ' + rule.to + ' at this size';
      record(bid, hour, 'Rule ' + rule.id + ' skipped · ' + reason);
    }
  }
  if (bid.rules?.length) bid.rules = bid.rules.filter((r) => r.runs && r.next < 720);
}

function view(bid, hour, units, replay) {
  const p = bid.position;
  return {
    revision: bid.tradeRevision ?? 0,
    rules: bid.rules ?? [],
    history: bid.history ?? [],
    free: String(units + cash(bid) - margin(bid)),
    realized: String(cash(bid)),
    spot: String(available(bid, units)),
    position: p
      ? {
          ...p,
          margin: String(p.margin),
          size: String(p.size),
          entry: String(p.entry),
          net: String(pnl(p, hour, replay)),
          mark: String(perps.price(p, hour, replay)),
          fees: String(perps.fees(p, hour)),
        }
      : null,
  };
}
module.exports = { quotePerp, control, settleHour, adjustment, view, available };
