import { createRequire } from 'node:module';
import { inspectRaydiumPool, RAYDIUM_CPMM, RAYDIUM_CPMM_CURRENT } from './raydium-pool.mjs';
const require = createRequire(new URL('../../mobile/package.json', import.meta.url));
const { Connection, PublicKey, clusterApiUrl } = require('@solana/web3.js');
if (process.argv.length < 3 || process.argv.length > 4 || (process.argv[3] && !['legacy','current'].includes(process.argv[3]))) throw new Error('Usage: node tools/devnet/inspect-raydium-pool.mjs POOL_ADDRESS [legacy|current]');
const program = process.argv[3] === 'current' ? RAYDIUM_CPMM_CURRENT : RAYDIUM_CPMM;
console.log(JSON.stringify(await inspectRaydiumPool(new Connection(clusterApiUrl('devnet'), 'confirmed'), new PublicKey(process.argv[2]), program), null, 2));
