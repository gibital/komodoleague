const { randomBytes } = require('node:crypto');
const { ed25519 } = require('@noble/curves/ed25519');
const { address, getAddressEncoder } = require('@solana/kit');
class Invalid extends Error {}
function check(ok, message) {
  if (!ok) throw new Invalid(message);
}

// Wallet Standard signs only a login challenge. The simulated chain still
// uses a disposable signer per player. Never accept an address as proof.
class Identity {
  constructor() {
    this.challenges = new Map();
    this.sessions = new Map();
    this.bound = new Map();
  }
  challenge(user, room, origin, key, now) {
    try {
      if (typeof key !== 'string' || key.length > 44) throw new Invalid();
      address(key);
      const point = ed25519.Point.fromHex(getAddressEncoder().encode(key));
      if (point.isSmallOrder() || !point.isTorsionFree()) throw new Invalid();
    } catch {
      throw new Invalid('Invalid Solana address.');
    }

    for (const [id, item] of this.challenges) if (item.until <= now) this.challenges.delete(id);
    check(this.challenges.size < 128, 'Please retry sign-in shortly.');
    const until = now + 120;
    const text = [
      new URL(origin).host + ' wants you to sign in with your Solana account:',
      key,
      '',
      'Sign in to Komodo League for this simulated auction. No transfer or transaction.',
      '',
      'URI: ' + origin + '/?season=' + room,
      'Version: 1',
      'Chain ID: solana:devnet',
      'Nonce: ' + randomBytes(24).toString('hex'),
      'Issued At: ' + new Date(now * 1000).toISOString(),
      'Expiration Time: ' + new Date(until * 1000).toISOString(),
    ].join('\n');
    this.challenges.set(user, { key, origin, until, text });
    return { message: text };
  }
  verify(user, origin, signature, now) {
    const item = this.challenges.get(user);
    this.challenges.delete(user);
    const error = 'Wallet signature invalid or expired. Connect again.';
    check(
      item &&
        item.origin === origin &&
        now < item.until &&
        typeof signature === 'string' &&
        /^[a-f0-9]{128}$/.test(signature),
      error,
    );
    const key = Buffer.from(getAddressEncoder().encode(item.key));
    check(
      ed25519.verify(Buffer.from(signature, 'hex'), Buffer.from(item.text), key, { zip215: false }),
      error,
    );
    return item.key;
  }
  connect(user, player, key, practice, now) {
    for (const [id, item] of this.sessions) if (item.until <= now) this.sessions.delete(id);
    this.sessions.set(user, {
      player,
      key,
      practice,
      until: now + 3600,
      nonce: randomBytes(16).toString('hex'),
    });
  }
  current(user, now) {
    const session = this.sessions.get(user);
    if (session?.until <= now) this.disconnect(user);
    return this.sessions.get(user);
  }
  disconnect(user) {
    this.sessions.delete(user);
    this.challenges.delete(user);
  }
}
module.exports = { Identity, Invalid, check };
