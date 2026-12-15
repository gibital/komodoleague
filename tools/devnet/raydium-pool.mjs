import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../mobile/package.json', import.meta.url));
const { PublicKey, SYSVAR_CLOCK_PUBKEY } = require('@solana/web3.js');

// Read-only devnet inspection; this is not a swap adapter or a quote.
export const RAYDIUM_CPMM = new PublicKey('CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW');
export const RAYDIUM_CPMM_CURRENT = new PublicKey('DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb');
const DEVNET = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const SYSVAR_OWNER = new PublicKey('Sysvar1111111111111111111111111111111111111');
const TOKEN = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const TOKEN_2022 = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const DISCRIMINATOR = createHash('sha256').update('account:PoolState').digest().subarray(0, 8);
function decodePool(account, programId) {
 if (!account || account.executable || !account.owner.equals(programId) || account.data.length !== 637) throw new Error('Invalid CPMM pool account');
 const data = Buffer.from(account.data);
 if (!data.subarray(0, 8).equals(DISCRIMINATOR)) throw new Error('Invalid CPMM discriminator');
 const key = offset => new PublicKey(data.subarray(offset, offset + 32));
 const pool = { config: key(8), vaults: [key(72), key(104)], mints: [key(168), key(200)], tokenPrograms: [key(232), key(264)], observation: key(296), status: data[329], decimals: [data[331], data[332]], opensAt: data.readBigUInt64LE(373) };
 if (pool.mints[0].equals(pool.mints[1]) || pool.vaults[0].equals(pool.vaults[1]) || pool.mints.some(item => item.equals(PublicKey.default)) || pool.tokenPrograms.some(item => !item.equals(TOKEN) && !item.equals(TOKEN_2022))) throw new Error('Invalid CPMM asset references');
 return pool;
}
function clockValue(account) {
 if (!account || account.executable || !account.owner.equals(SYSVAR_OWNER) || account.data.length !== 40) throw new Error('Invalid chain clock');
 const time = Buffer.from(account.data).readBigInt64LE(32);
 if (time < 0n) throw new Error('Invalid chain clock');
 return time;
}

export async function inspectRaydiumPool(rpc, poolAddress, programId = RAYDIUM_CPMM) {
 if (!(poolAddress instanceof PublicKey)) throw new Error('Invalid pool address');
 if (!(programId instanceof PublicKey) || ![RAYDIUM_CPMM,RAYDIUM_CPMM_CURRENT].some(program => program.equals(programId))) throw new Error('Unsupported CPMM program');
 const authority = PublicKey.findProgramAddressSync([Buffer.from('vault_and_lp_mint_auth_seed')], programId)[0];
 if (await rpc.getGenesisHash() !== DEVNET) throw new Error('RPC is not Solana devnet');
 const first = await rpc.getMultipleAccountsInfoAndContext([programId, poolAddress], 'confirmed');
 if (!Number.isSafeInteger(first.context?.slot) || first.context.slot < 0 || first.value?.length !== 2) throw new Error('Invalid RPC response');
 const [program, poolAccount] = first.value;
 if (!program?.executable || !program.owner.equals(LOADER)) throw new Error('Raydium CPMM program unavailable');
 const pool = decodePool(poolAccount, programId);
 const keys = [poolAddress, ...pool.vaults, ...pool.mints, pool.config, pool.observation, SYSVAR_CLOCK_PUBKEY];
 const second = await rpc.getMultipleAccountsInfoAndContext(keys, { commitment: 'confirmed', minContextSlot: first.context.slot });
 if (!Number.isSafeInteger(second.context?.slot) || second.context.slot < first.context.slot || second.value?.length !== keys.length) throw new Error('Invalid RPC response');
 const [current, ...accounts] = second.value;
 decodePool(current, programId);
 if (!Buffer.from(current.data).equals(Buffer.from(poolAccount.data))) throw new Error('Pool changed during inspection; retry');
 const [vault0, vault1, mint0, mint1, config, observation, clock] = accounts;
 if (!config || config.executable || !config.owner.equals(programId) || !observation || observation.executable || !observation.owner.equals(programId)) throw new Error('Invalid CPMM associated account');
 const chainTime = clockValue(clock);
 const assets = [0, 1].map(index => {
  const vault = [vault0, vault1][index], mint = [mint0, mint1][index], tokenProgram = pool.tokenPrograms[index];
  if (!vault || vault.executable || !vault.owner.equals(tokenProgram) || vault.data.length < 165 || !mint || mint.executable || !mint.owner.equals(tokenProgram) || mint.data.length < 82) throw new Error('Invalid mint or vault account');
  const vaultData = Buffer.from(vault.data), mintData = Buffer.from(mint.data);
  if (!new PublicKey(vaultData.subarray(0, 32)).equals(pool.mints[index]) || !new PublicKey(vaultData.subarray(32, 64)).equals(authority) || vaultData[108] !== 1 || mintData[45] !== 1 || mintData[44] !== pool.decimals[index]) throw new Error('Invalid mint or vault state');
  return { mint: pool.mints[index].toBase58(), vault: pool.vaults[index].toBase58(), tokenProgram: tokenProgram.toBase58(), decimals: pool.decimals[index], rawVaultUnits: vaultData.readBigUInt64LE(64).toString() };
 });
 return { network: 'devnet', program: programId.toBase58(), pool: poolAddress.toBase58(), slot: second.context.slot, chainTime: chainTime.toString(), opensAt: pool.opensAt.toString(), swapStatusEnabled: (pool.status & 4) === 0 && chainTime >= pool.opensAt, assets, note: 'Raw vault balances include accrued fees. This is not a quote, route approval, or guarantee of executable liquidity.' };
}
