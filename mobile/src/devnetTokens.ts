import { Buffer } from 'buffer';
import { PublicKey } from '@solana/web3.js';
export const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
export const DEVNET_USDC = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
export const RAYDIUM_CPMM_DEVNET = new PublicKey('CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW');
export const RAYDIUM_CPMM_CURRENT_DEVNET = new PublicKey('DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb');
export function isManualCpmm(program: PublicKey) {
  try {
    const bytes = Buffer.from(program.toBytes());
    return bytes.length === 32 && (bytes.equals(RAYDIUM_CPMM_DEVNET.toBuffer()) || bytes.equals(RAYDIUM_CPMM_CURRENT_DEVNET.toBuffer()));
  } catch { return false; }
}
