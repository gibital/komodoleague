// Public, read-only discovery. No participant, keypair, signing or submission.
// Both directions must pass the same decoder that builds our vault instruction.
const { readFileSync, writeFileSync, renameSync } = require('node:fs');
const { join } = require('node:path');
const { randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const local = require('node:module').createRequire(join(__dirname, '../tests/vault/package.json'));
const { PublicKey } = local('@solana/web3.js');
const { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, unpackMint, getExtensionTypes, ExtensionType } = local('@solana/spl-token');
const seats = require('./seats.cjs');
const {metadataOnly} = require('./token-policy.cjs');
const { buildSwap } = require('./jupiter.cjs');
const file = join(__dirname, '../artifacts/auction-coins.json');
const dest = join(__dirname, '../artifacts/auction-routes.json');
const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const sol = seats.NATIVE_MINT.toString();

async function mintData(coins) {
  const info = new Map();
  for (let i = 0; i < coins.length; i += 100) {
    const batch = coins.slice(i, i + 100);
    const r = await fetch('https://api.mainnet-beta.solana.com', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: {'content-type':'application/json'},
      body: JSON.stringify({jsonrpc:'2.0',id:1,method:'getMultipleAccounts',
        params:[batch.map(c=>c.mint),{encoding:'base64', commitment:'confirmed'}]}),
    });
    if (!r.ok) throw Error('Solana mint lookup HTTP ' + r.status);
    const values = (await r.json()).result?.value;
    if (values?.length !== batch.length) throw Error('Missing mint response');
    for (const [index, account] of values.entries()) {
      const mint = batch[index].mint;
      if (!account || account.executable) continue;
      const owner = new PublicKey(account.owner);
      if (!owner.equals(TOKEN_PROGRAM_ID) && !owner.equals(TOKEN_2022_PROGRAM_ID)) continue;
      const data = Buffer.from(account.data[0], 'base64');
      const meta = unpackMint(new PublicKey(mint), { owner, data }, owner);
      if (!meta.isInitialized) continue;
      info.set(mint, {
        classic: owner.equals(TOKEN_PROGRAM_ID), decimals: meta.decimals,
        extensions: getExtensionTypes(meta.tlvData).map(id => ExtensionType[id] ?? ('Extension ' + id)),
      });
    }
  }
  return info;
}

// Sequential requests respect the anonymous build endpoint's reset window.
function pacedFetch() {
  let next = 0;
  return async (url, opts) => {
    for (let retry = 0; retry < 4; retry++) {
      if (next > Date.now()) await delay(next - Date.now());
      const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(10000) });
      const left = r.headers.get('x-ratelimit-remaining');
      const reset = Number(r.headers.get('x-ratelimit-reset')) * 1000;
      if (left === '0' || r.status === 429) next = Math.max(Date.now()+1000,reset+500);
      if (r.status !== 429 && r.status < 500) return r;
      await r.body?.cancel();
      next = Math.max(next,Date.now()+3000*(retry+1));
    }
    throw Error('Jupiter quote unavailable');
  };
}

async function roundTrip(base, coin, amount, build) {
  const buy = await build(base,coin,amount);
  const sell = await build(coin,base,buy.received);
  if (sell.received * 100n < amount * 98n) throw Error('Round trip loss above 2%');
  return { base:base.symbol, buyPool:String(buy.pool), sellPool:String(sell.pool),
    buyVenue:String(buy.venue), sellVenue:String(sell.venue), checkedAt:new Date().toISOString() };
}
async function scan() {
  const catalog = JSON.parse(readFileSync(file,'utf8'));
  const {coins,asOf} = catalog;
  const [native,usd] = coins;
  if (native.mint !== sol || usd.mint !== usdc || !(native.price > 0)) throw Error('Wrong base assets');
  const data = await mintData(coins);
  if (!data.get(sol)?.classic || !data.get(usdc)?.classic) throw Error('Unsupported base mint');
  const seed = randomBytes(32);
  const {seat} = seats.addresses({toBuffer:()=>seed});
  const config = { transport:pacedFetch(), apiKey:process.env.JUPITER_API_KEY, maxAccounts:14, impactLimit:0.01 };
  const program = coin => data.get(coin.mint).classic ? TOKEN_PROGRAM_ID : TOKEN_2022_PROGRAM_ID;
  const build = (a,b,amount) => buildSwap({seat,signer:seat,input:new PublicKey(a.mint),
    output:new PublicKey(b.mint),inputProgram:program(a),outputProgram:program(b),amount},config);
  let entries = {}, started = Date.now();
  try {
    const prior = JSON.parse(readFileSync(dest+'.pending','utf8'));
    if (prior.version === 2 && prior.asOf === asOf && Date.now() - prior.started < 3600000) {
      entries = prior.entries;
      started = prior.started;
    }
  } catch (err) { if (err.code !== 'ENOENT') throw err; }
  for (const c of coins) {
    const metadata = data.get(c.mint);
    if (!metadata || (!metadata.classic && !metadataOnly(metadata.extensions)))
      entries[c.mint] = {reason:metadata ? 'Unsupported Token-2022 extension' : 'Unknown mint', extensions:metadata?.extensions};
  }
  const report = {asOf,started,entries,version:2};
  function checkpoint() {
    writeFileSync(dest+'.tmp', JSON.stringify(report));
    renameSync(dest+'.tmp',dest+'.pending');
  }
  checkpoint();
  console.log('Mints checked or excluded',Object.keys(entries).length);
  const expected = new Set(['No routes found','Insufficient liquidity','Price impact too high','Unsupported Jupiter route','Round trip loss above 2%']);
  let failures = 0;
  for (const c of coins) {
    if (entries[c.mint] && !entries[c.mint].reason?.includes('unavailable')) continue;
    if (c.mint === sol) continue;
    const errors = [];
    const bases = c.symbol === 'SKR' ? [usd,native] : [native,usd];
    for (const base of bases) {
      if (base.mint === c.mint) continue;
      const amount = base === native ? BigInt(Math.round(1e12 / native.price)) : 1000000000n;
      try {
        const route = await roundTrip(base,c,amount,build);
        const metadata = data.get(c.mint);
        entries[c.mint] = metadata.classic ? route : {...route,token2022:true,extensions:metadata.extensions};
        break;
      } catch (err) {
        if (!expected.has(err.message)) {
          console.log('Inconclusive', c.symbol,base.symbol,err.message);
          if (++failures >= 5) throw err;
          errors.push(base.symbol+' unavailable');
          continue;
        }
        errors.push(base.symbol+' '+err.message);
      }
    }
    if (!entries[c.mint]?.base) entries[c.mint] = {reason:errors.join(', ')};
    if (c === usd) {
      if (!entries[c.mint].base) throw Error('No SOL/USDC bridge');
      const bridge = entries[c.mint];
      entries[sol] = {base:'USDC', checkedAt:bridge.checkedAt, buyPool:bridge.sellPool,
        sellPool:bridge.buyPool, buyVenue:bridge.sellVenue, sellVenue:bridge.buyVenue};
    }
    checkpoint();
    console.log(Object.keys(entries).length,c.symbol,entries[c.mint].base || entries[c.mint].reason);
  }
  if (JSON.parse(readFileSync(file,'utf8')).asOf !== asOf) throw Error('Catalog changed during scan');
  renameSync(dest+'.pending',dest);
  console.log('Passed',require('./coins.cjs').publish(catalog,report),'of',coins.length);
}
if (require.main === module) scan().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports = {roundTrip, mintData};
