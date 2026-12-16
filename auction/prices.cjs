// Simulated marks in millionths of a dollar. No mainnet price is a quote.
const { createHash } = require('node:crypto');
const { opening } = require('./public/weights.mjs');
const seeds = new Map();
// Accounting uses micro-USDC. Retain another six decimals internally so
// low-priced coins have the same returns in swaps, rules and standings.
const precision = 1000000n;
function raw(hour, symbol, replay) {
  return replay ? replay.prices[symbol][hour] : synthetic(hour, symbol) * precision;
}
function mark(hour, symbol = 'SOL', replay) {
  return raw(hour, symbol, replay) / precision;
}
function synthetic(hour, symbol) {
  if (symbol === 'SOL')
    return opening + BigInt(Math.round(10500000 * Math.sin(hour / 31) +
      3400000 * Math.sin(hour / 7) + hour * 11000));
  if (symbol === 'USDC') return 1000000n;
  if (!seeds.has(symbol)) seeds.set(symbol, createHash('sha256').update(symbol).digest());
  const [a,b,c,d] = seeds.get(symbol);
  const start = 1800000 + a * 15000;
  return BigInt(Math.round(start * (1 + (b / 255 - .5) * hour / 1200 +
    .12 * Math.sin(hour / (9 + c / 9)) + .045 * Math.sin(hour / (2 + d / 35)))));
}
function scale(symbol) {
  return symbol === 'SOL' ? 1000000000n : symbol === 'USDC' ? 1000000n : 10000000n;
}
module.exports = { mark, scale, raw, precision };
