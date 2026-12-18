const { createHash, randomBytes } = require('node:crypto');
const { confirmation, mailer, settings } = require('./waitlist-mail.cjs');
const { normalizeEmail, createDomainCheck } = require('./waitlist-domain.cjs');
const { mkdirSync, readFileSync, openSync, closeSync } = require('node:fs');
const { join } = require('node:path');
const { isIP } = require('node:net');
const { isAddress } = require('@solana/kit');

function storageDirectory(hosted) {
  if (!hosted) return join(__dirname, '../artifacts/beta-waitlist');
  // Never accept a public signup into the container's ephemeral filesystem.
  if (process.env.RAILWAY_VOLUME_MOUNT_PATH === '/data') return '/data/beta-waitlist';
}

function openList(directory, readOnly = false) {
  if (!directory) throw Error('Waitlist storage is not configured.');
  const { DatabaseSync } = require('node:sqlite');
  const file = join(directory, 'signups.sqlite');
  if (!readOnly) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    closeSync(openSync(file, 'a', 0o600));
  }
  const db = new DatabaseSync(file, { readOnly });
  try {
    db.exec('PRAGMA busy_timeout = 2000');
    if (!readOnly) db.exec(`
      CREATE TABLE IF NOT EXISTS pending (
        digest TEXT PRIMARY KEY NOT NULL, email TEXT NOT NULL, handle TEXT NOT NULL, wallet TEXT, requested INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS pending_email ON pending(email);
      CREATE INDEX IF NOT EXISTS pending_time ON pending(requested);
      CREATE TABLE IF NOT EXISTS confirmed (
        email TEXT PRIMARY KEY NOT NULL, handle TEXT NOT NULL, wallet TEXT, requested INTEGER NOT NULL, confirmed INTEGER NOT NULL
      ) STRICT;
      CREATE TRIGGER IF NOT EXISTS consume AFTER INSERT ON confirmed
      BEGIN DELETE FROM pending WHERE email = NEW.email; END;
    `);
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

function parseSignup(body) {
  const field = key => typeof body?.[key] === 'string' ? body[key].trim() : '';
  const handle = field('handle').match(/^(?:@|(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/)?([a-z0-9_]{1,15})\/?$/i)?.[1];
  if (!handle) return { field: 'handle', error: 'Enter your X handle or a link to your X profile.' };
  const email = normalizeEmail(field('email'));
  if (!email) return { field: 'email', error: 'Enter a valid email address.' };
  const wallet = field('wallet');
  if ((body.wallet != null && typeof body.wallet !== 'string') || (wallet && !isAddress(wallet)))
    return { field: 'wallet', error: 'Enter a public Solana address or leave this blank.' };
  return { email, handle, wallet: wallet || null };
}

const hash = token => createHash('sha256').update(token).digest('hex');
const day = 86400;
function createWaitlist(directory, clock, hosted, transport = mailer(settings(hosted)), resolveMx) {
  const checkDomain = createDomainCheck(clock, resolveMx);
  let db, timer;
  function expire() {
    db.prepare('DELETE FROM pending WHERE requested <= ?').run(clock() - day);
  }
  function start() {
    db = openList(directory);
    expire();
    timer = setInterval(() => {
      try { expire(); } catch { console.error('Waitlist cleanup failed.'); }
    }, 3600000).unref();
  }
  const attempts = new Map();
  function limited(req) {
    const ip = hosted && isIP(req.headers['x-real-ip']) ? req.headers['x-real-ip'] : req.socket.remoteAddress;
    const now = clock();
    // Fixed five-minute windows. Keep only a bounded, in-memory list of recent clients.
    for (const [key, value] of attempts) {
      if (value.until > now) break;
      attempts.delete(key);
    }
    if (!attempts.has(ip)) {
      if (attempts.size >= 10000) return true;
      attempts.set(ip, { count: 0, until: now + 300 });
    }
    return ++attempts.get(ip).count > 12;
  }
  return {
    configured: Boolean(directory && transport),
    close() { clearInterval(timer); db?.close(); },
    async submit(req, send, origin, verify) {
      if (limited(req)) return send(429, { error: 'Too many attempts. Please try again in five minutes.' });
      let body;
      try {
        let raw = '';
        req.setEncoding('utf8');
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 2048) return send(413, { error: 'Submission too large.' });
        }
        body = JSON.parse(raw);
      } catch {
        return send(400, { error: 'Invalid signup request.' });
      }
      if (!verify && body?.website) return send(200, { ok: true });
      const signup = !verify && parseSignup(body);
      if (signup.error) return send(400, signup);
      const unavailable = () => send(503, { error: 'Email verification is temporarily unavailable. Please try again later.' });
      if (!directory || (!transport && !verify)) return unavailable();
      if (!verify) {
        const answer = await checkDomain(signup.email.split('@')[1]);
        if (answer === 'disposable')
          return send(400, { field: 'email', error: 'Please use a permanent email address so we can reach you at launch.' });
        if (answer === 'refuses')
          return send(400, { field: 'email', error: 'This domain doesn’t accept email. Check the spelling or use another address.' });
        if (answer !== 'accepts')
          return send(503, { field: 'email', error: 'We couldn’t check your email domain just now. Please try again in a moment.' });
      }
      try {
        if (!db) start();
        const now = clock();
        expire();
        if (verify) {
          const token = typeof body?.token === 'string' ? body.token : '';
          const confirmed = /^[a-f0-9]{64}$/.test(token) && db.prepare(`
            INSERT INTO confirmed (email, handle, wallet, requested, confirmed)
            SELECT email, handle, wallet, requested, ? FROM pending WHERE digest = ? AND requested > ?
          `).run(now, hash(token), now - day).changes;
          if (!confirmed) return send(400, { error: 'This link has expired or was already used.' });
          return send(200, { ok: true });
        }
        // Keep older links valid until one is confirmed. A stranger cannot replace
        // the details tied to an existing email link or to a confirmed signup.
        const recent = db.prepare('SELECT count(*) AS n, max(requested) AS last FROM pending WHERE email = ?').get(signup.email);
        if (recent.n >= 3 || (recent.n && recent.last > now - 60) ||
            db.prepare('SELECT 1 FROM confirmed WHERE email = ?').get(signup.email))
          return send(200, { ok: true });
        const token = randomBytes(32).toString('hex');
        const digest = hash(token);
        db.prepare('INSERT INTO pending (digest, email, handle, wallet, requested) VALUES (?, ?, ?, ?, ?)')
          .run(digest, signup.email, signup.handle, signup.wallet, now);
        // Fragments stay out of HTTP requests, access logs and referrers.
        const link = (hosted ? 'https://komodoleague.com' : origin) + '/waitlist#confirm=' + token;
        try {
          await transport.send(confirmation(signup, link));
        } catch {
          db.prepare('DELETE FROM pending WHERE digest = ?').run(digest);
          console.error('Waitlist email could not be delivered to the SMTP server.');
          return unavailable();
        }
        return send(200, { ok: true });
      } catch {
        console.error('Waitlist write failed. Check persistent storage.');
        return send(503, { error: 'We couldn’t save your spot. Please try again later.' });
      }
    },
  };
}

if (require.main === module) {
  const command = process.argv[2];
  if (!['count', 'export', 'remove'].includes(command)) throw Error('Use count, export or remove.');
  const db = openList(storageDirectory(process.env.KOMODO_DEMO_DOMAIN || process.env.RAILWAY_PUBLIC_DOMAIN), command !== 'remove');
  try {
    if (command === 'count') console.log(db.prepare('SELECT count(*) AS n FROM confirmed').get().n);
    if (command === 'export') {
      for (const row of db.prepare('SELECT * FROM confirmed ORDER BY confirmed').iterate()) console.log(JSON.stringify(row));
    }
    if (command === 'remove') {
      const email = normalizeEmail(readFileSync(0, 'utf8'));
      if (!email) throw Error('Enter a valid email address.');
      db.prepare('DELETE FROM pending WHERE email = ?').run(email);
      console.log(db.prepare('DELETE FROM confirmed WHERE email = ?').run(email).changes, 'removed');
    }
  } finally { db.close(); }
}

module.exports = { createWaitlist, storageDirectory };
