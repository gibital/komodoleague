// The local operator is trusted. Only the winning seat's session can
// retrieve its choice. Discard individual ballots once the result is final.
const { generateKeyPairSync, privateDecrypt, publicEncrypt, randomInt } = require('node:crypto');
const { check } = require('./identity.cjs');
const { label } = require('./public/ballot.mjs');

const options = [2, 5, 10, 25, 50];
function tally(votes) {
  const cast = votes.filter(v => v !== null).sort((a, b) => a - b);
  if (!cast.every(v => options.includes(v))) throw Error('Invalid leverage choice');
  return { cap: cast.length ? cast[Math.floor((cast.length - 1) / 2)] : 10, turnout: cast.length };
}

function open(room) {
  if (!room.catalog || !room.winners.size) return; // Legacy rooms have no preparation phase.
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const poll = {
    deadline: room.close + Math.floor((room.tradingStart - room.close) * 2 / 3),
    key: publicKey.toString('base64'), privateKey, ballots: new Map(),
  };
  for (const [id, bid] of room.winners) {
    if (!bid.rival) continue;
    // Each simulated winning egg draws independently and sits out 1 in 6 times.
    const choice = options[randomInt(options.length + 1)];
    if (choice === undefined) continue;
    const box = publicEncrypt({
      key: publicKey, type: 'spki', format: 'der', oaepHash: 'sha256', oaepLabel: label(room.id, id, 0),
    }, Buffer.of(choice));
    poll.ballots.set(id, { box, revision: 1 });
  }
  room.poll = poll;
}

function read(room, id, { box, revision }) {
  const bytes = privateDecrypt({
    key: room.poll.privateKey, oaepHash: 'sha256', oaepLabel: label(room.id, id, revision - 1),
  }, box);
  if (bytes.length !== 1 || (bytes[0] !== 0 && !options.includes(bytes[0]))) throw Error('Invalid vote');
  return bytes[0] || null;
}

function cast(room, time, { id, revision, ballot }) {
  const poll = room.poll;
  check(poll && !poll.result && time < poll.deadline, 'Voting is closed.');
  check(revision === (poll.ballots.get(id)?.revision ?? 0), 'Your vote changed. Refresh and try again.');
  check(typeof ballot === 'string' && /^[A-Za-z0-9+/]{342}==$/.test(ballot), 'Invalid sealed vote.');
  const entry = { box: Buffer.from(ballot, 'base64'), revision: revision + 1 };
  // Reject malformed, copied or stale ballots now so they cannot block the reveal.
  try { read(room, id, entry); } catch { check(false, 'Invalid sealed vote.'); }
  poll.ballots.set(id, entry);
}

function receipt(room, id) {
  const poll = room.poll;
  if (!poll || poll.result) return;
  const entry = poll.ballots.get(id);
  return { choice: entry ? read(room, id, entry) : null, revision: entry?.revision ?? 0 };
}

function finalize(room, time) {
  const poll = room.poll;
  if (!poll || poll.result || time < poll.deadline) return;
  const result = tally(Array.from(poll.ballots, ([id, entry]) => read(room, id, entry)));
  room.poll = { deadline: poll.deadline, result };
}

function view(room) {
  const poll = room.poll;
  if (!poll) return;
  const { deadline, result } = poll;
  return result ? { deadline, ...result } : { deadline, options: [...options], key: poll.key };
}

module.exports = { open, cast, receipt, finalize, view, tally };
