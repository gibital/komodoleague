const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { endpoint } = require('./devnet-rpc.mjs');
const { feeds,decodePrice,markBasket } = require('./oracle.mjs');

test('use the Helius key only on the Helius devnet host and preserve an explicit private endpoint',()=>{
  const env={SOLANA_RPC_URL:'https://api.devnet.solana.com',HELIUS_API_KEY:'sample&value'};
  const url=new URL(endpoint(env));
  assert.equal(url.hostname,'devnet.helius-rpc.com');
  assert.equal(url.searchParams.get('api-key'),env.HELIUS_API_KEY);
  assert.equal(endpoint({...env,SOLANA_RPC_URL:'https://example.com/private'}),'https://example.com/private');
  assert.equal(endpoint({}),'https://api.devnet.solana.com/');
});

test('Pyth marks bind feed, receiver, verification level, confidence and time',()=>{
  const body=Buffer.alloc(134);
  createHash('sha256').update('account:PriceUpdateV2').digest().copy(body,0,0,8);
  body[40]=1;
  Buffer.from(feeds.SOL,'hex').copy(body,41);
  body.writeBigInt64LE(15000000000n,73);
  body.writeBigUInt64LE(250000n,81);
  body.writeInt32LE(-8,89);
  body.writeBigInt64LE(1000n,93);
  const read=(now=1010,symbol='SOL',owner='trusted')=>decodePrice({data:[body.toString('base64'),'base64'],owner},'trusted',symbol,now);
  const snapshot={marks:{SOL:read()}};
  assert.equal(markBasket([{symbol:'SOL',units:2500000000n,decimals:9}],snapshot),375n*10n**18n);
  assert.throws(()=>markBasket([{symbol:'SKR',units:1n,decimals:6}],snapshot));
  assert.throws(()=>read(1061));
  assert.throws(()=>read(999));
  assert.throws(()=>read(1010,'USDC'));
  assert.throws(()=>read(1010,'SOL','untrusted'));
  body[40]=0;assert.throws(()=>read());
  body[40]=1;body.writeBigUInt64LE(150000001n,81);assert.throws(()=>read());
});
