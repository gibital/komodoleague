import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { initialPortfolio, validateAllocations, USDC } from './initial-allocation.mjs';
const sol = 'So11111111111111111111111111111111111111112';
const allocations = [{ mint: USDC, basisPoints: 8000 }, { mint: sol, basisPoints: 2000 }];
const snapshot = { id: 'start-1', source: 'coingecko-solana-paper-v2', fetchedAtMs: 1000000, prices: [{ mint: USDC, priceUsdE18: '1000000000000000000', lastTradeAtMs: 999000 }, { mint: sol, priceUsdE18: '200000000000000000000', lastTradeAtMs: 999000 }] };
test('initial values are allocated at one start snapshot with integer arithmetic', () => {
 const portfolio = initialPortfolio(50, allocations, snapshot, 1000000);
 assert.equal(portfolio.balances[USDC], '40000000');
 assert.equal(portfolio.balances[sol], '50000');
 assert.equal(portfolio.startSnapshotId, snapshot.id);
});
test('validates allocation limits and start snapshot freshness', () => {
 assert.throws(() => validateAllocations(50, [{ mint: USDC, basisPoints: 9900 }, { mint: sol, basisPoints: 100 }]), /minimum/);
 assert.throws(() => validateAllocations(50, [{ mint: sol, basisPoints: 10000 }]), /USDC/);
 assert.throws(() => initialPortfolio(50, allocations, { ...snapshot, fetchedAtMs: 999999 }, 1000000), /snapshot/);
 assert.throws(() => initialPortfolio(50, allocations, { ...snapshot, prices: [snapshot.prices[0]] }, 1000000), /missing/);
 assert.throws(() => initialPortfolio(50, allocations, { ...snapshot, prices: [snapshot.prices[0], { ...snapshot.prices[1], lastTradeAtMs: 0 }] }, 1000000), /stale/);
});
