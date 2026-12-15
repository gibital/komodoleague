import { Buffer } from 'buffer';
import { PublicKey } from '@solana/web3.js';
import { isManualCpmm, RAYDIUM_CPMM_CURRENT_DEVNET, RAYDIUM_CPMM_DEVNET } from './devnetTokens.ts';
import { parseTokenAmount } from './tokenAmount.ts';

// Estimate based on Raydium CPMM source revision 3d691227; no liquidity is reserved.
type Account = { owner: PublicKey; executable: boolean; data: Uint8Array };
type Snapshot = { pool: PublicKey; poolAccount: Account; configAddress: PublicKey; config: Account; vaultAddresses: [PublicKey, PublicKey]; vaults: [Account, Account]; mintAddresses: [PublicKey, PublicKey]; mints: [Account, Account]; chainTime: bigint; slot: number };
const TOKEN = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const RAYDIUM_CPMM_COMPARISON = RAYDIUM_CPMM_CURRENT_DEVNET;
const MAX_U64 = (1n << 64n) - 1n, DENOMINATOR = 1000000n;
const u64 = (data: Uint8Array, offset: number) => { let value = 0n; for (let i = 7; i >= 0; i--) value = (value << 8n) | BigInt(data[offset + i]); return value; };
const address = (data: Uint8Array, offset: number) => new PublicKey(data.subarray(offset, offset + 32));
const ceilFee = (amount: bigint, rate: bigint) => (amount * rate + DENOMINATOR - 1n) / DENOMINATOR;
function owned(account: Account, owner: PublicKey, size: number, discriminator?: string) {
  if (!account || account.executable || !account.owner.equals(owner) || account.data.length !== size || (discriminator && Buffer.from(account.data.subarray(0, 8)).toString('hex') !== discriminator)) throw new Error('Invalid pool account');
}
export function quoteRaydiumSnapshot(snapshot: Snapshot, inputMint: PublicKey, amountIn: bigint, slippageBps: number, programId = RAYDIUM_CPMM_DEVNET) {
  if (!programId.equals(RAYDIUM_CPMM_DEVNET) && !programId.equals(RAYDIUM_CPMM_COMPARISON)) throw new Error('Unsupported CPMM program');
  const authority = PublicKey.findProgramAddressSync([Buffer.from('vault_and_lp_mint_auth_seed')], programId)[0];
  if (!snapshot.pool || snapshot.pool.equals(PublicKey.default) || !Number.isSafeInteger(snapshot.slot) || snapshot.slot < 0 || typeof snapshot.chainTime !== 'bigint' || snapshot.chainTime < 0n || typeof amountIn !== 'bigint' || amountIn < 1n || amountIn > MAX_U64 || !Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 5000) throw new Error('Invalid quote request');
  if (snapshot.vaults.length !== 2 || snapshot.mints.length !== 2 || snapshot.vaultAddresses.length !== 2 || snapshot.mintAddresses.length !== 2) throw new Error('Invalid pool account count');
  owned(snapshot.poolAccount, programId, 637, 'f7ede3f5d7c3de46');
  owned(snapshot.config, programId, 236, 'daf42168cbcb2b6f');
  const pool = snapshot.poolAccount.data, config = snapshot.config.data;
  if ((pool[329] & 4) !== 0 || snapshot.chainTime < u64(pool, 373)) throw new Error('Pool is not open');
  if (!snapshot.configAddress.equals(address(pool,8))) throw new Error('Invalid config address');
  const mintAddresses = [address(pool,168), address(pool,200)];
  const vaultAddresses = [address(pool,72), address(pool,104)];
  if (mintAddresses[0].equals(mintAddresses[1]) || vaultAddresses[0].equals(vaultAddresses[1]) || !address(pool,232).equals(TOKEN) || !address(pool,264).equals(TOKEN)) throw new Error('Unsupported pool');
  const inputIndex = mintAddresses.findIndex(mint => mint.equals(inputMint));
  if (inputIndex < 0) throw new Error('Input mint not in pool');
  const balances = snapshot.vaults.map((account, i) => {
    if (!snapshot.mintAddresses[i].equals(mintAddresses[i]) || !snapshot.vaultAddresses[i].equals(vaultAddresses[i])) throw new Error('Invalid pool account address');
    owned(account, TOKEN, 165); owned(snapshot.mints[i], TOKEN, 82);
    if (!address(account.data,0).equals(mintAddresses[i]) || !address(account.data,32).equals(authority) || account.data[108] !== 1 || snapshot.mints[i].data[45] !== 1 || snapshot.mints[i].data[44] !== pool[331 + i]) throw new Error('Invalid pool token account');
    const total = u64(account.data,64);
    const fees = u64(pool,341 + i * 8) + u64(pool,357 + i * 8) + u64(pool,397 + i * 8);
    if (fees >= total) throw new Error('Insufficient pool reserves');
    return total - fees;
  });
  // Captured devnet bytecode did not match newer creator-fee source in an
  // execution test. Fail closed until its deployed version is established.
  if (pool[389] !== 0 || pool[390] !== 0 || u64(pool,397) !== 0n || u64(pool,405) !== 0n) throw new Error('Unsupported creator fee configuration');
  if (pool[331] > 18 || pool[332] > 18) throw new Error('Unsupported token precision');
  const tradeRate = u64(config,12);
  if (tradeRate >= DENOMINATOR) throw new Error('Unsupported pool fees');
  const fee = ceilFee(amountIn, tradeRate);
  if (fee >= amountIn) throw new Error('Trade too small');
  const netInput = amountIn - fee, outputIndex = 1 - inputIndex;
  const grossOutput = netInput * balances[outputIndex] / (balances[inputIndex] + netInput);
  const output = grossOutput;
  const minimum = output * BigInt(10000 - slippageBps) / 10000n;
  if (output <= 0n || output > MAX_U64 || minimum <= 0n) throw new Error('Trade output too small');
  // Compare output to the pre-trade marginal pool ratio after the trade fee.
  // Integer rounding is included; round impact up to avoid understating it.
  const spotNumerator = netInput * balances[outputIndex];
  const impactNumerator = spotNumerator - output * balances[inputIndex];
  const priceImpactBps = Number((impactNumerator * 10000n + spotNumerator - 1n) / spotNumerator);
  return { programId, pool: snapshot.pool, config: address(pool,8), observation: address(pool,296), inputMint, outputMint: mintAddresses[outputIndex], inputVault: vaultAddresses[inputIndex], outputVault: vaultAddresses[outputIndex], inputDecimals: pool[331 + inputIndex], outputDecimals: pool[331 + outputIndex], amountIn, estimatedOut: output, minimumOut: minimum, priceImpactBps, slot: snapshot.slot, chainTime: snapshot.chainTime };
}

// Read pool references first, then all quote inputs and the chain clock from one
// confirmed bank. An untrusted RPC can still misreport its network or data.
type QuoteReader = {
  getGenesisHash(): Promise<string>;
  getMultipleAccountsInfoAndContext(keys: PublicKey[], config: 'confirmed' | { commitment: 'confirmed'; minContextSlot: number }): Promise<{ context: { slot: number }; value: (Account | null)[] }>;
};
async function readQuote(rpc: QuoteReader, poolAddress: PublicKey, inputMint: PublicKey, amountIn: bigint | string, slippageBps: number, programId: PublicKey) {
  if (await rpc.getGenesisHash() !== 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG') throw new Error('RPC is not Solana devnet');
  const first = await rpc.getMultipleAccountsInfoAndContext([programId, poolAddress], 'confirmed');
  if (!Number.isSafeInteger(first.context?.slot) || first.context.slot < 0 || first.value.length !== 2) throw new Error('Invalid RPC response');
  const [program, pool] = first.value;
  const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
  if (!program?.executable || !program.owner.equals(loader)) throw new Error('Raydium program unavailable');
  if (!pool) throw new Error('Pool unavailable');
  owned(pool, programId, 637, 'f7ede3f5d7c3de46');
  const configAddress = address(pool.data,8), vaultAddresses: [PublicKey, PublicKey] = [address(pool.data,72), address(pool.data,104)], mintAddresses: [PublicKey, PublicKey] = [address(pool.data,168), address(pool.data,200)];
  const clockKey = new PublicKey('SysvarC1ock11111111111111111111111111111111');
  const response = await rpc.getMultipleAccountsInfoAndContext([poolAddress, configAddress, ...vaultAddresses, ...mintAddresses, clockKey], { commitment: 'confirmed', minContextSlot: first.context.slot });
  if (!Number.isSafeInteger(response.context?.slot) || response.context.slot < first.context.slot || response.value.length !== 7 || response.value.some(account => !account)) throw new Error('Invalid RPC response');
  const [current, config, vault0, vault1, mint0, mint1, clock] = response.value as Account[];
  if (!current.owner.equals(pool.owner) || current.executable || !Buffer.from(current.data).equals(Buffer.from(pool.data))) throw new Error('Pool changed; retry');
  owned(clock, new PublicKey('Sysvar1111111111111111111111111111111111111'), 40);
  const rawTime = u64(clock.data,32), chainTime = rawTime >= (1n << 63n) ? rawTime - (1n << 64n) : rawTime;
  const inputIndex = mintAddresses.findIndex(mint => mint.equals(inputMint));
  if (inputIndex < 0) throw new Error('Input mint not in pool');
  const units = typeof amountIn === 'string' ? parseTokenAmount(amountIn, current.data[331 + inputIndex]) : amountIn;
  return quoteRaydiumSnapshot({ pool:poolAddress, poolAccount:current, configAddress, config, vaultAddresses, vaults:[vault0,vault1], mintAddresses, mints:[mint0,mint1], chainTime, slot:response.context.slot }, inputMint, units, slippageBps, programId);
}
export async function readRaydiumQuote(rpc: QuoteReader, poolAddress: PublicKey, inputMint: PublicKey, amountIn: bigint | string, slippageBps: number) { return readQuote(rpc, poolAddress, inputMint, amountIn, slippageBps, RAYDIUM_CPMM_DEVNET); }
// Local execution checks cover a limited captured pool and do not prove all program behavior.
export async function readComparisonQuote(rpc: QuoteReader, poolAddress: PublicKey, inputMint: PublicKey, amountIn: bigint | string, slippageBps: number) { return readQuote(rpc, poolAddress, inputMint, amountIn, slippageBps, RAYDIUM_CPMM_COMPARISON); }
export async function readManualRaydiumQuote(rpc: QuoteReader, poolAddress: PublicKey, inputMint: PublicKey, amountIn: bigint | string, slippageBps: number, programId: PublicKey) {
  if (!isManualCpmm(programId)) throw new Error('Unsupported CPMM program');
  return readQuote(rpc, poolAddress, inputMint, amountIn, slippageBps, programId);
}
