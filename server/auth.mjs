import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');
const SESSION = /^[a-f0-9]{64}$/;
const hash = value => createHash('sha256').update(value).digest('hex');

export function decodeBase58(value, expectedLength) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 100) throw new Error('Invalid base58');
  let number = 0n;
  for (const c of value) {
    const digit = ALPHABET.indexOf(c);
    if (digit < 0) throw new Error('Invalid base58');
    number = number * 58n + BigInt(digit);
  }
  const bytes = [];
  while (number > 0n) { bytes.push(Number(number & 255n)); number >>= 8n; }
  bytes.reverse();
  let zeros = 0;
  while (zeros < value.length && value[zeros] === '1') zeros++;
  const result = Buffer.concat([Buffer.alloc(zeros), Buffer.from(bytes)]);
  if (result.length !== expectedLength) throw new Error('Invalid base58 length');
  return result;
}

// Internal service. Injected time is for server-side use and tests; clients must not choose it.
export class WalletAuth {
  constructor(path, domain) {
    if (typeof domain !== 'string' || !/^[a-zA-Z0-9.-]{1,253}$/.test(domain)) throw new Error('Invalid authentication domain');
    this.domain = domain;
    this.db = new DatabaseSync(path);
    this.db.exec(`CREATE TABLE IF NOT EXISTS wallet_challenges (id TEXT PRIMARY KEY, wallet TEXT NOT NULL, message TEXT NOT NULL, expires_at_ms INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0) STRICT;
      CREATE TABLE IF NOT EXISTS wallet_sessions (token_hash TEXT PRIMARY KEY, wallet TEXT NOT NULL, expires_at_ms INTEGER NOT NULL) STRICT;`);
  }
  close() { this.db.close(); }
  challenge(wallet, nowMs) {
    decodeBase58(wallet, 32);
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new Error('Invalid time');
    const id = randomUUID(), nonce = randomBytes(32).toString('hex'), expiresAtMs = nowMs + 300000;
    const message = `Komodo wallet sign-in\nDomain: ${this.domain}\nNetwork: solana:devnet\nWallet: ${wallet}\nNonce: ${nonce}\nExpires: ${new Date(expiresAtMs).toISOString()}`;
    this.db.prepare('INSERT INTO wallet_challenges (id, wallet, message, expires_at_ms) VALUES (?, ?, ?, ?)').run(id, wallet, message, expiresAtMs);
    return { id, message, expiresAtMs };
  }
  authenticate(id, signature, nowMs) {
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || !Number.isSafeInteger(nowMs) || nowMs < 0) throw new Error('Invalid authentication');
    const sig = decodeBase58(signature, 64);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT * FROM wallet_challenges WHERE id = ?').get(id);
      if (!row || row.used || nowMs >= row.expires_at_ms) throw new Error('Challenge expired or used');
      const pubkey = createPublicKey({ key: Buffer.concat([SPKI_ED25519, decodeBase58(row.wallet, 32)]), format: 'der', type: 'spki' });
      if (!verify(null, Buffer.from(row.message, 'utf8'), pubkey, sig)) throw new Error('Invalid wallet signature');
      const token = randomBytes(32).toString('hex');
      const expiresAtMs = nowMs + 3600000;
      this.db.prepare('UPDATE wallet_challenges SET used = 1 WHERE id = ?').run(id);
      this.db.prepare('INSERT INTO wallet_sessions VALUES (?, ?, ?)').run(hash(token), row.wallet, expiresAtMs);
      this.db.exec('COMMIT');
      return { token, wallet: row.wallet, expiresAtMs };
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  resolve(token, nowMs) {
    if (typeof token !== 'string' || !SESSION.test(token) || !Number.isSafeInteger(nowMs) || nowMs < 0) return null;
    const row = this.db.prepare('SELECT wallet, expires_at_ms FROM wallet_sessions WHERE token_hash = ?').get(hash(token));
    return row && row.expires_at_ms > nowMs ? row.wallet : null;
  }
  revoke(token) {
    if (typeof token === 'string' && SESSION.test(token)) this.db.prepare('DELETE FROM wallet_sessions WHERE token_hash = ?').run(hash(token));
  }
}
