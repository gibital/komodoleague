import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createMarketClient, decimalUsdToE18 } from './market.mjs';
import { priceObservation } from './price-policy.mjs';

const mint = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
test('converts decimal price strings without floating point rounding', () => {
  assert.equal(decimalUsdToE18('0.0000000012345678919'), '1234567891');
  assert.equal(decimalUsdToE18('1e-9'), '1000000000');
  for (const value of ['0', '-1', '1e-99', 'NaN']) assert.throws(() => decimalUsdToE18(value));
});
test('fetches address-scoped prices and preserves original price and last trade time', async () => {
  const client = createMarketClient({ apiKey: 'x', fetchImpl: async url => {
    assert.ok(url.pathname.endsWith(`/solana/token_price/${mint}`));
    assert.equal(url.searchParams.get('include_inactive_source'), 'true');
    return { ok: true, json: async () => ({ data: { attributes: { token_prices: { [mint]: '0.00000000123' }, last_trade_timestamp: { [mint]: '1000' } } } }) };
  } });
  const data = await client.prices([mint]);
  assert.equal(data.prices[0].priceUsdE18, '1230000000');
  assert.equal(data.prices[0].lastTradeAtMs, 1000000);
  assert.equal(data.prices[0].rawUsd, '0.00000000123');
});
test('uses explicit aggregate coin updates for SOL and USDC alongside onchain token prices', async () => {
 const sol = 'So11111111111111111111111111111111111111112', usd = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
 const client = createMarketClient({ apiKey: 'x', fetchImpl: async url => {
  if (url.pathname.endsWith('/simple/price')) {
   assert.equal(url.searchParams.get('ids'), 'usd-coin,solana');
   return { ok: true, json: async () => ({ 'usd-coin': { usd: 0.99956, last_updated_at: 1000 }, solana: { usd: 72.22, last_updated_at: 1001 } }) };
  }
  assert.ok(url.pathname.endsWith(`/solana/token_price/${mint}`));
  return { ok: true, json: async () => ({ data: { attributes: { token_prices: { [mint]: '0.01' }, last_trade_timestamp: { [mint]: '999' } } } }) };
 } });
 const data = await client.prices([usd, sol, mint]);
 assert.equal(data.source, 'coingecko-solana-paper-v2');
 assert.equal(data.prices[0].lastUpdatedAtMs, 1000000);
 assert.equal(data.prices[0].lastTradeAtMs, undefined);
 assert.equal(data.prices[1].priceUsdE18, '72220000000000000000');
 assert.equal(data.prices[2].lastTradeAtMs, 999000);
 assert.deepEqual(priceObservation(data.prices[0]), { time: 1000000, kind: 'aggregate-update' });
 assert.deepEqual(priceObservation({ ...data.prices[0], coinId: 'solana' }), { time: null, kind: 'invalid' });
 assert.deepEqual(priceObservation({ ...data.prices[0], mint }), { time: null, kind: 'invalid' });
});
test('search sends credentials server-side, scopes to Solana and only returns pool-linked unique tokens', async () => {
  let called = false;
  const client = createMarketClient({ apiKey: 'private', fetchImpl: async (url, options) => {
    called = true;
    assert.equal(url.searchParams.get('network'), 'solana');
    assert.equal(url.searchParams.get('query'), 'sol');
    assert.equal(options.headers['x-cg-pro-api-key'], 'private');
    const token = { id: `solana_${mint}`, type: 'token', attributes: { address: mint, name: 'Wrapped SOL', symbol: 'SOL' } };
    return { ok: true, json: async () => ({ data: [{ relationships: { base_token: { data: { id: token.id } } } }], included: [token, token, { ...token, id: 'eth_other' }] }) };
  } });
  const result = await client.search(' sol ');
  assert.equal(called, true);
  assert.deepEqual(result.tokens, [{ mint, name: 'Wrapped SOL', symbol: 'SOL' }]);
  assert.ok(!JSON.stringify(result).includes('private'));
});
test('validates query and handles upstream failure', async () => {
  const client = createMarketClient({ apiKey: 'x', fetchImpl: async () => ({ ok: false, status: 429 }) });
  await assert.rejects(client.search('a'), RangeError);
  await assert.rejects(client.search('sol'), /HTTP 429/);
});
