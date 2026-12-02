import nacl from 'tweetnacl';
import bs58 from 'bs58';

export type PendingConnection = { secretKey: Uint8Array; publicKey: Uint8Array; state: string };
export type WalletConnection = { publicKey: string; session: string; sharedSecret: Uint8Array; dappPublicKey: Uint8Array };
const base58 = /^[1-9A-HJ-NP-Za-km-z]+$/;

export function beginConnection(secretKey: Uint8Array, state: string): { pending: PendingConnection; url: string } {
  if (secretKey.length !== 32 || !/^[a-f0-9]{32}$/.test(state)) throw new Error('Invalid connection entropy');
  const pair = nacl.box.keyPair.fromSecretKey(secretKey);
  const pending = { secretKey: pair.secretKey, publicKey: pair.publicKey, state };
  const params = new URLSearchParams({
    app_url: 'https://github.com/gibital/komodo',
    dapp_encryption_public_key: bs58.encode(pair.publicKey),
    redirect_link: `komodo://wallet/connect/${state}`,
    cluster: 'devnet',
  });
  return { pending, url: `https://solflare.com/ul/v1/connect?${params}` };
}

export function finishConnection(callback: string, pending: PendingConnection): WalletConnection {
  const url = new URL(callback);
  if (url.protocol !== 'komodo:' || url.hostname !== 'wallet' || url.pathname !== `/connect/${pending.state}`) throw new Error('Unrecognized wallet callback');
  if (url.searchParams.has('errorCode')) throw new Error('Wallet connection was cancelled or rejected.');
  const key = url.searchParams.get('solflare_encryption_public_key');
  const nonce = url.searchParams.get('nonce');
  const data = url.searchParams.get('data');
  if (!key || !nonce || !data || key.length > 60 || nonce.length > 40 || data.length > 8192 || !base58.test(key) || !base58.test(nonce) || !base58.test(data)) throw new Error('Invalid wallet response');
  const keyBytes = bs58.decode(key);
  const nonceBytes = bs58.decode(nonce);
  if (keyBytes.length !== 32 || nonceBytes.length !== 24) throw new Error('Invalid wallet response');
  const sharedSecret = nacl.box.before(keyBytes, pending.secretKey);
  const plaintext = nacl.box.open.after(bs58.decode(data), nonceBytes, sharedSecret);
  if (!plaintext) throw new Error('Could not authenticate wallet response');
  // The protocol fields we consume are ASCII base58; reject unexpected binary data.
  if (plaintext.some(byte => byte > 127)) throw new Error('Invalid wallet response encoding');
  const payload = JSON.parse(Array.from(plaintext, byte => String.fromCharCode(byte)).join(''));
  if (typeof payload.public_key !== 'string' || !base58.test(payload.public_key) || bs58.decode(payload.public_key).length !== 32 || typeof payload.session !== 'string' || payload.session.length < 1 || payload.session.length > 4096) throw new Error('Invalid wallet session');
  return { publicKey: payload.public_key, session: payload.session, sharedSecret, dappPublicKey: pending.publicKey };
}

export function beginMessageSigning(wallet: WalletConnection, message: string, nonce: Uint8Array, state: string): string {
  if (nonce.length !== 24 || !/^[a-f0-9]{32}$/.test(state) || message.length < 1 || message.length > 2048 || /[^\x20-\x7e\n]/.test(message)) throw new Error('Invalid signing request');
  const encoded = Uint8Array.from(message, ch => ch.charCodeAt(0));
  const payload = JSON.stringify({ message: bs58.encode(encoded), session: wallet.session, display: 'utf8' });
  const bytes = Uint8Array.from(payload, ch => ch.charCodeAt(0));
  const params = new URLSearchParams({ dapp_encryption_public_key: bs58.encode(wallet.dappPublicKey), nonce: bs58.encode(nonce), redirect_link: `komodo://wallet/sign/${state}`, payload: bs58.encode(nacl.box.after(bytes, nonce, wallet.sharedSecret)) });
  return `https://solflare.com/ul/v1/signMessage?${params}`;
}

export function finishMessageSigning(callback: string, wallet: WalletConnection, state: string): string {
  const url = new URL(callback);
  if (url.protocol !== 'komodo:' || url.hostname !== 'wallet' || url.pathname !== `/sign/${state}`) throw new Error('Unrecognized wallet callback');
  if (url.searchParams.has('errorCode')) throw new Error('Signing cancelled');
  const nonce = url.searchParams.get('nonce'), data = url.searchParams.get('data');
  if (!nonce || !data || nonce.length > 40 || data.length > 8192 || !base58.test(nonce) || !base58.test(data)) throw new Error('Invalid signature response');
  const nonceBytes = bs58.decode(nonce);
  if (nonceBytes.length !== 24) throw new Error('Invalid signature response');
  const plaintext = nacl.box.open.after(bs58.decode(data), nonceBytes, wallet.sharedSecret);
  if (!plaintext || plaintext.some(byte => byte > 127)) throw new Error('Invalid signature response');
  const result = JSON.parse(Array.from(plaintext, byte => String.fromCharCode(byte)).join(''));
  if (typeof result.signature !== 'string' || result.signature.length > 90 || !base58.test(result.signature) || bs58.decode(result.signature).length !== 64) throw new Error('Invalid wallet signature');
  return result.signature;
}

// Returns a wallet submission request, not proof of network confirmation.
export function beginTransactionSubmission(wallet: WalletConnection, transaction: Uint8Array, nonce: Uint8Array, state: string): string {
  if (nonce.length !== 24 || !/^[a-f0-9]{32}$/.test(state) || transaction.length < 1 || transaction.length > 1232 || /[^\x20-\x7e]/.test(wallet.session)) throw new Error('Invalid transaction request');
  const payload = JSON.stringify({ transaction: bs58.encode(transaction), session: wallet.session });
  const bytes = Uint8Array.from(payload, ch => ch.charCodeAt(0));
  const params = new URLSearchParams({ dapp_encryption_public_key: bs58.encode(wallet.dappPublicKey), nonce: bs58.encode(nonce), redirect_link: `komodo://wallet/transaction/${state}`, payload: bs58.encode(nacl.box.after(bytes, nonce, wallet.sharedSecret)) });
  return `https://solflare.com/ul/v1/signAndSendTransaction?${params}`;
}
export function finishTransactionSubmission(callback: string, wallet: WalletConnection, state: string): string {
  const url = new URL(callback);
  if (url.protocol !== 'komodo:' || url.hostname !== 'wallet' || url.pathname !== `/transaction/${state}`) throw new Error('Unrecognized wallet callback');
  if (url.searchParams.has('errorCode')) throw new Error('Transaction cancelled or rejected');
  const nonce = url.searchParams.get('nonce'), data = url.searchParams.get('data');
  if (!nonce || !data || nonce.length > 40 || data.length > 8192 || !base58.test(nonce) || !base58.test(data)) throw new Error('Invalid transaction response');
  const nonceBytes = bs58.decode(nonce);
  if (nonceBytes.length !== 24) throw new Error('Invalid transaction response');
  const plaintext = nacl.box.open.after(bs58.decode(data), nonceBytes, wallet.sharedSecret);
  if (!plaintext || plaintext.some(byte => byte > 127)) throw new Error('Invalid transaction response');
  const result = JSON.parse(Array.from(plaintext, byte => String.fromCharCode(byte)).join(''));
  if (typeof result.signature !== 'string' || result.signature.length > 90 || !base58.test(result.signature) || bs58.decode(result.signature).length !== 64) throw new Error('Invalid transaction signature');
  return result.signature;
}
