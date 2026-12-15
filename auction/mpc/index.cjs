// Rehearsal only. The three processes share a host and an operator.
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { prove } = require('../proof.cjs');
const python = join(__dirname, '../../artifacts/prize-mpc/bin/python');

function parties() {
  return Array.from({ length: 3 }, () => prove({ op: 'party' }));
}

function verify(parties, { shares, validity }) {
  if (!shares || typeof shares.slope !== 'string' || !/^[a-f0-9]{64}$/.test(shares.slope) ||
      !Array.isArray(shares.boxes) || shares.boxes.length !== 3 ||
      !shares.boxes.every(s => typeof s === 'string' && /^[a-f0-9]{224}$/.test(s)))
    throw Error('Missing prize shares');
  // The verified grouped ciphertext statement starts with two public
  // keys, then the 32-byte commitment to this exact increment.
  const commit = validity.slice(128, 192);
  for (const [i, party] of parties.entries()) {
    prove({ op: 'verify_share', key: party.private, index: i + 1,
      box: shares.boxes[i], slope: shares.slope, commit });
  }
}

function dailyPrize(pool, orders) {
  const { submissions } = pool.economics();
  if (!submissions) return 0;
  const bids = Array.from(orders, bid => {
    const { credits, submissions, priority } = pool.charges(bid);
    if (bid.envelopes?.length !== submissions) throw Error('Incomplete prize shares');
    return { id: bid.id, priority, credits, envelopes: bid.envelopes };
  }).sort((a, b) => a.priority - b.priority);
  if (bids.reduce((n, b) => n + b.envelopes.length, 0) !== submissions)
    throw Error('Incomplete prize ledger');
  const funded = Number(pool.data(pool.season).readBigUInt64LE(176));
  const inputs = pool.parties.map((party, i) => ({
    key: party.private, submissions, funded: Math.max(funded, 16),
    bids: bids.map(b => [b.id, b.credits, b.envelopes.map(boxes => boxes[i])]),
  }));
  const out = execFileSync(python, ['-I', join(__dirname, 'prize.py')], {
    input: JSON.stringify(inputs), encoding: 'utf8', stdio: 'pipe', timeout: 25000,
  });
  const halves = Number(out);
  if (!Number.isSafeInteger(halves) || halves < 4 * submissions)
    throw Error('Invalid prize');
  return halves / 2;
}
module.exports = { parties, verify, dailyPrize };
