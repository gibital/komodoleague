// Paper trading only. Amounts are millionths of a token and prices use 18 decimal places of USD.
// These units are simulation accounting units, not necessarily on-chain token decimals.
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const UINT = /^(0|[1-9][0-9]{0,29})$/;
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_UNITS = 10n ** 29n;
function amount(value, label, positive = false) {
  if (typeof value !== 'string' || !UINT.test(value)) throw new Error(`Invalid ${label}`);
  const result = BigInt(value);
  if (result > MAX_UNITS || (positive && result === 0n)) throw new Error(`Invalid ${label}`);
  return result;
}
function timestamp(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid ${label}`);
}

export function createPaperPortfolio({ selectedMints, balances }) {
  if (!Array.isArray(selectedMints) || selectedMints.length < 1 || selectedMints.length > 100 || new Set(selectedMints).size !== selectedMints.length || selectedMints.some(m => typeof m !== 'string' || !MINT.test(m))) throw new Error('Invalid token universe');
  if (!balances || typeof balances !== 'object' || Array.isArray(balances) || Object.keys(balances).some(m => !selectedMints.includes(m))) throw new Error('Invalid balances');
  const normalized = Object.fromEntries(selectedMints.map(mint => [mint, amount(balances[mint] ?? '0', 'balance').toString()]));
  return { version: 1, kind: 'paper', selectedMints: [...selectedMints], balances: normalized, trades: [] };
}

export function executePaperTrade(portfolio, order, quote, nowMs) {
  if (!portfolio || portfolio.version !== 1 || portfolio.kind !== 'paper' || !Array.isArray(portfolio.trades)) throw new Error('Invalid portfolio');
  // Revalidate caller-provided portfolio; this pure function is not an authorization boundary.
  const verified = createPaperPortfolio(portfolio);
  if (!order || !ID.test(order.id || '') || portfolio.trades.some(t => t.id === order.id)) throw new Error('Invalid or duplicate order');
  const { inputMint, outputMint } = order;
  if (inputMint === outputMint || !verified.selectedMints.includes(inputMint) || !verified.selectedMints.includes(outputMint)) throw new Error('Pair is outside the selected token universe');
  const input = amount(order.inputUnits, 'input amount', true);
  const minimum = amount(order.minOutputUnits, 'minimum output');
  const available = amount(verified.balances[inputMint], 'balance');
  if (input > available) throw new Error('Insufficient balance');
  if (!quote || !ID.test(quote.id || '') || quote.inputMint !== inputMint || quote.outputMint !== outputMint) throw new Error('Invalid quote pair');
  if (quote.snapshotId !== undefined && !ID.test(quote.snapshotId)) throw new Error('Invalid snapshot ID');
  timestamp(nowMs, 'current time'); timestamp(quote.observedAtMs, 'quote time'); timestamp(quote.expiresAtMs, 'quote expiry');
  if (quote.observedAtMs > nowMs || quote.expiresAtMs <= nowMs || quote.expiresAtMs <= quote.observedAtMs) throw new Error('Quote is expired or not yet valid');
  if (!Number.isInteger(quote.feeBps) || quote.feeBps < 0 || quote.feeBps >= 10000) throw new Error('Invalid fee');
  const inputPrice = amount(quote.inputPriceUsdE18, 'input price', true);
  const outputPrice = amount(quote.outputPriceUsdE18, 'output price', true);
  const output = input * inputPrice * BigInt(10000 - quote.feeBps) / (outputPrice * 10000n);
  if (output <= 0n || output > MAX_UNITS || output < minimum) throw new Error('Output is too small or below the minimum');
  const newOutputBalance = amount(verified.balances[outputMint], 'balance') + output;
  if (newOutputBalance > MAX_UNITS) throw new Error('Output balance exceeds limit');
  return {
    ...portfolio,
    selectedMints: verified.selectedMints,
    balances: { ...verified.balances, [inputMint]: (available - input).toString(), [outputMint]: newOutputBalance.toString() },
    trades: [...portfolio.trades, { id: order.id, quoteId: quote.id, ...(quote.snapshotId ? { snapshotId: quote.snapshotId } : {}), inputMint, outputMint, inputUnits: input.toString(), outputUnits: output.toString(), inputPriceUsdE18: inputPrice.toString(), outputPriceUsdE18: outputPrice.toString(), feeBps: quote.feeBps, observedAtMs: quote.observedAtMs, executedAtMs: nowMs }],
  };
}
