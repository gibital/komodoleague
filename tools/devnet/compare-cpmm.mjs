// Read-only comparison against Raydium's newer devnet CPMM. The app can
// prepare this route, but public-chain swap semantics remain unverified.
import { createRequire } from 'node:module';
import { readComparisonQuote, RAYDIUM_CPMM_COMPARISON } from '../../mobile/src/raydiumQuote.ts';
import { DEVNET_USDC } from '../../mobile/src/devnetTokens.ts';
import { formatTokenAmount } from '../../mobile/src/tokenAmount.ts';
const require = createRequire(new URL('../../mobile/package.json', import.meta.url));
const { Connection, PublicKey, clusterApiUrl } = require('@solana/web3.js');
const [poolText, amount] = process.argv.slice(2);
if (process.argv.length !== 4) throw new Error('Usage: node tools/devnet/compare-cpmm.mjs POOL_ADDRESS TEST_USDC_AMOUNT');
const pool = new PublicKey(poolText);
if (pool.toBase58() !== poolText) throw new Error('Invalid pool address');
const rpc = new Connection(process.env.KOMODO_DEVNET_RPC_URL || clusterApiUrl('devnet'), 'confirmed');
const quote = await readComparisonQuote(rpc, pool, DEVNET_USDC, amount, 100);
console.log(JSON.stringify({ network: 'devnet', program: RAYDIUM_CPMM_COMPARISON.toBase58(), pool: pool.toBase58(), inputMint: DEVNET_USDC.toBase58(), input: formatTokenAmount(quote.amountIn, quote.inputDecimals), outputMint: quote.outputMint.toBase58(), estimatedOutput: formatTokenAmount(quote.estimatedOut, quote.outputDecimals), minimumOutput: formatTokenAmount(quote.minimumOut, quote.outputDecimals), priceImpactBps: quote.priceImpactBps, slot: quote.slot, note: 'Read-only comparison; the app can prepare this route, but public-chain execution remains unverified.' }, null, 2));
