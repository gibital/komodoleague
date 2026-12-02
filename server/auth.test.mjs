import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import { WalletAuth, decodeBase58 } from './auth.mjs';
const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(bytes) {
 let n = BigInt(`0x${Buffer.from(bytes).toString('hex') || '0'}`), result = '';
 while (n) { result = alphabet[Number(n % 58n)] + result; n /= 58n; }
 for (const byte of bytes) { if (byte !== 0) break; result = `1${result}`; }
 return result;
}
function keys() { const pair = generateKeyPairSync('ed25519'); return { ...pair, wallet: b58(pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)) }; }
test('signed challenges produce revocable sessions and cannot be replayed', () => {
 const auth = new WalletAuth(':memory:', 'komodo.example');
 try {
  const user = keys(), challenge = auth.challenge(user.wallet, 1000);
  const signature = b58(sign(null, Buffer.from(challenge.message), user.privateKey));
  const session = auth.authenticate(challenge.id, signature, 2000);
  assert.equal(auth.resolve(session.token, 2001), user.wallet);
  assert.equal(auth.resolve(session.token, session.expiresAtMs), null);
  assert.throws(() => auth.authenticate(challenge.id, signature, 2000), /used/);
  auth.revoke(session.token); assert.equal(auth.resolve(session.token, 2001), null);
 } finally { auth.close(); }
});
test('rejects wrong signer, expired challenges and malformed keys', () => {
 const auth = new WalletAuth(':memory:', 'komodo.example');
 try {
  const user = keys(), other = keys(), challenge = auth.challenge(user.wallet, 1000);
  assert.throws(() => auth.authenticate(challenge.id, b58(sign(null, Buffer.from(challenge.message), other.privateKey)), 2000), /signature/);
  assert.throws(() => auth.authenticate(challenge.id, b58(sign(null, Buffer.from(challenge.message), user.privateKey)), challenge.expiresAtMs), /expired/);
  assert.throws(() => decodeBase58('0OIl', 32));
  assert.deepEqual(decodeBase58('11111111111111111111111111111111', 32), Buffer.alloc(32));
 } finally { auth.close(); }
});
