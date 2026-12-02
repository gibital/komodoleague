import { createHash } from 'node:crypto';
import { createPaperPortfolio, executePaperTrade } from './paper-trading.mjs';
import { USDC } from './initial-allocation.mjs';
import { marketSourceAllowed, priceObservation } from './price-policy.mjs';
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// All arithmetic uses simulation units and a single recorded price snapshot.
export function planRebalance({ portfolio, targets, snapshotId, snapshots, requestId, nowMs }) {
  if (!portfolio || portfolio.kind !== 'paper' || portfolio.version !== 1 || !Array.isArray(portfolio.trades) || !REQUEST_ID.test(requestId || '')) throw new Error('Invalid rebalance request');
  const normalized = createPaperPortfolio(portfolio);
  const mints = [...normalized.selectedMints].sort();
  if (!mints.includes(USDC) || !Array.isArray(targets) || targets.length !== mints.length) throw new Error('Invalid target universe');
  const weights = new Map();
  for (const target of targets) {
    if (!target || !mints.includes(target.mint) || weights.has(target.mint) || !Number.isInteger(target.basisPoints) || target.basisPoints < 0 || target.basisPoints > 10000) throw new Error('Invalid target allocation');
    weights.set(target.mint, target.basisPoints);
  }
  if ([...weights.values()].reduce((a, b) => a + b, 0) !== 10000) throw new Error('Targets must total 100%');
  const snapshot = snapshots.get(snapshotId);
  if (!snapshot || !marketSourceAllowed(snapshot.source) || !Array.isArray(snapshot.prices) || !Number.isSafeInteger(snapshot.fetchedAtMs) || !Number.isSafeInteger(nowMs) || nowMs < 0) throw new Error('Invalid snapshot');
  const prices = new Map();
  for (const mint of mints) {
    const matches = snapshot.prices.filter(p => p.mint === mint), price = matches[0];
    const observedAt = priceObservation(price).time;
    if (matches.length !== 1 || typeof price.priceUsdE18 !== 'string' || !/^[1-9][0-9]{0,28}$/.test(price.priceUsdE18) || !Number.isSafeInteger(observedAt) || observedAt > snapshot.fetchedAtMs || nowMs - observedAt > 900000 || snapshot.fetchedAtMs > nowMs || nowMs - snapshot.fetchedAtMs >= 30000) throw new Error('Snapshot price missing or stale');
    prices.set(mint, BigInt(price.priceUsdE18));
  }
  const total = mints.reduce((sum, mint) => sum + BigInt(normalized.balances[mint]) * prices.get(mint), 0n);
  if (total <= 0n) throw new Error('Portfolio has no value');
  let result = { ...portfolio, selectedMints: normalized.selectedMints, balances: normalized.balances, trades: [...portfolio.trades] };
  const planned = [];
  function execute(inputMint, outputMint, inputAmount) {
    if (inputAmount <= 0n) return;
    const quote = snapshots.paperQuote(snapshotId, inputMint, outputMint, nowMs);
    const expected = inputAmount * BigInt(quote.inputPriceUsdE18) * BigInt(10000 - quote.feeBps) / (BigInt(quote.outputPriceUsdE18) * 10000n);
    if (expected === 0n) return;
    const order = { id: `${requestId}-${planned.length}`, inputMint, outputMint, inputUnits: inputAmount.toString(), minOutputUnits: expected.toString() };
    result = executePaperTrade(result, order, quote, nowMs);
    planned.push(result.trades.at(-1));
  }
  for (const mint of mints) {
    if (mint === USDC) continue;
    const current = BigInt(result.balances[mint]) * prices.get(mint);
    const target = total * BigInt(weights.get(mint)) / 10000n;
    if (current > target) execute(mint, USDC, (current - target) / prices.get(mint));
  }
  const cashTarget = total * BigInt(weights.get(USDC)) / 10000n;
  const reserveUnits = (cashTarget + prices.get(USDC) - 1n) / prices.get(USDC);
  const cashBalance = BigInt(result.balances[USDC]);
  const available = cashBalance > reserveUnits ? cashBalance - reserveUnits : 0n;
  const deficits = mints.filter(m => m !== USDC).map(mint => {
    const target = total * BigInt(weights.get(mint)) / 10000n;
    const current = BigInt(result.balances[mint]) * prices.get(mint);
    return { mint, deficit: target > current ? target - current : 0n };
  });
  const totalDeficit = deficits.reduce((sum, item) => sum + item.deficit, 0n);
  if (totalDeficit > 0n) for (const item of deficits) execute(USDC, item.mint, available * item.deficit / totalDeficit);
  const digestPayload = { requestId, snapshotId, selectedMints: mints, initialBalances: mints.map(m => [m, normalized.balances[m]]), targets: mints.map(m => [m, weights.get(m)]), projectedBalances: mints.map(m => [m, result.balances[m]]), tradeCount: portfolio.trades.length };
  const digest = createHash('sha256').update(JSON.stringify(digestPayload)).digest('hex');
  return { requestId, snapshotId, digest, totalValueUsdE24: total.toString(), targetBasisPoints: Object.fromEntries(weights), projectedBalances: result.balances, plannedTrades: planned, portfolio: result };
}
