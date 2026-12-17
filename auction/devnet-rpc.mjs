import { createSolanaRpc } from '@solana/kit';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = fileURLToPath(new URL('../.env',import.meta.url));
if (existsSync(path)) process.loadEnvFile(path);
const shared = 'https://api.devnet.solana.com';
export function endpoint(env = process.env) {
  const configured = new URL(env.SOLANA_RPC_URL || shared);
  if (configured.protocol !== 'https:' || configured.username || configured.password)
    throw Error('Use an HTTPS devnet RPC endpoint.');
  // Prefer an explicit private endpoint. The stock example URL is public.
  if (configured.origin === shared && env.HELIUS_API_KEY?.trim()) {
    const helius = new URL('https://devnet.helius-rpc.com/');
    helius.searchParams.set('api-key',env.HELIUS_API_KEY.trim());
    return helius.href;
  }
  return configured.href;
}
export function devnetRpc() {
  const url = endpoint();
  console.log('Devnet RPC ·',new URL(url).hostname);
  return createSolanaRpc(url);
}
