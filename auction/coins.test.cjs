const test = require('node:test');
const assert = require('node:assert/strict');
const { screen, core } = require('./coins.cjs');
const { limits, split, distribute, rebalance, preset } = require('./public/weights.mjs');

test('screen on Solana token reserves, daily Solana volume and a 30d comparison, fail closed on missing defaults', () => {
  const coins = [...core,'LOW','QUIET','NEW','MISSING','OK'].map(symbol =>
    ({ symbol, mint: symbol, price: 1, month: symbol === 'NEW' ? null : 0, volume: 1e10 }));
  const tokens = coins.filter(c => c.symbol !== 'MISSING').map(c => ({
    attributes: { address: c.mint, total_reserve_in_usd: c.symbol === 'LOW' ? '99999.99' : '100000',
      volume_usd: { h24: c.symbol === 'QUIET' ? '49999' : '50000' } },
  }));
  const kept = screen(coins,tokens);
  assert.deepEqual(kept.map(c => c.symbol),[...core,'OK']);
  assert.equal(kept.at(-1).volume,50000);
  assert.throws(() => screen(coins,tokens.slice(1)), /Default/);
});

test('season limits include required coins and small seats still respect the dollar floor', () => {
  assert.equal(limits(1000000000n).maximum,30);
  assert.equal(limits(100000000n).maximum,14);
  assert.equal(limits(1000000000n,100).maximum,100);
});

test('Halo mixes follow season eligibility, minimums, locked weights and the seat cap', () => {
  const symbols = [...core,'JUP','BONK','PYTH','RAY','JITOSOL','RENDER',
    ...Array.from({length:25}, (_,i) => 'TOKEN'+i)];
  const inputs = new Map([['SOL',2300],['USDC',6600],['TOKEN24',1100]]);
  const mix = (count, locks = [], seat = limits(1000000000n), eligible = symbols) =>
    preset(count, eligible, seat, inputs, new Set(locks));
  assert.deepEqual(mix(3), [['SOL',5000],['USDC',3000],['SKR',2000]]);
  assert.deepEqual(mix(9).map(([,w])=>w), [2700,1800,1300,1100,900,800,600,500,300]);
  assert.deepEqual(mix(30), split(symbols.slice(0,30)));
  const small = limits(100000000n);
  assert.equal(mix(30, [], small), null);
  assert.equal(mix(30, [], undefined, symbols.slice(0,29)), null);
  assert.equal(mix(30, ['USDC','SOL']), null);
  const eligible = symbols.filter(s=>s!=='BONK');
  for (const count of [9,30]) {
    const seat = count===9 ? small : limits(1000000000n);
    const weights = new Map(mix(count, ['SOL','TOKEN24'], seat, eligible));
    assert.equal(weights.size, count);
    assert.equal(weights.get('SOL'), 2300);
    assert.equal(weights.get('TOKEN24'), 1100);
    assert.equal(weights.has('BONK'), false);
    assert([...weights.values()].every(w=>w>=seat.minimum));
    assert.equal([...weights.values()].reduce((a,b)=>a+b),10000);
  }
});

test('slider edits redistribute only the unlocked balance, even after repeated changes', () => {
  const locked = new Set(['SOL', 'JUP']);
  let mix = [['SOL', 2500], ['JUP', 2500], ['USDC', 2000], ['SKR', 2000], ['RAY', 1000]];
  assert.equal(distribute(mix, 100, locked, ['SOL', 3100]), null);
  mix = distribute(mix, 100, locked, ['USDC', 3500]);
  assert.deepEqual(mix, [['SOL', 2500], ['JUP', 2500], ['USDC', 3500], ['SKR', 1000], ['RAY', 500]]);
  for (const value of [101, 3099, 4800, 1379, 100]) {
    mix = distribute(mix, 100, locked, ['SKR', value]);
    assert.deepEqual(mix.slice(0, 2), [['SOL', 2500], ['JUP', 2500]]);
    assert.equal(mix[3][1], value);
    assert.equal(mix.reduce((sum, [,w]) => sum + w, 0), 10000);
    assert.ok(mix.every(([,w]) => w >= 100));
  }
  assert.equal(distribute(mix, 100, locked, ['SKR', 4801]), null);
  locked.add('USDC');
  locked.add('RAY');
  assert.equal(distribute(mix, 100, locked, ['SKR', 101]), null);
});

test('edits, presets and list changes preserve locked coins, floors and exactly 10,000 basis points', () => {
  const locked = new Set(['SOL']);
  const coins = [['SOL',3500],['USDC',3500],['SKR',3000]];
  const next = rebalance(coins,100,'JUP',locked);
  assert.equal(next[0][1],3500);
  assert.deepEqual(distribute(coins,100,locked,['USDC',6400]),[['SOL',3500],['USDC',6400],['SKR',100]]);
  assert.equal(distribute(coins,100,locked,['USDC',6401]),null);
  assert.equal(rebalance([['SOL',9900],['USDC',100]],100,'JUP',locked),null);
  const caps = [['SOL',3500],['USDC',1e9],['SKR',20]];
  assert.deepEqual(distribute(caps,100,locked),[['SOL',3500],['USDC',6400],['SKR',100]]);
  for (let n=2;n<=30;n++) {
    const names = Array.from({length:n},(_,i)=>'T'+i);
    for (const value of [100,350,10000-100*(n-1)]) {
      const adjusted = distribute(split(names),100,new Set(),['T0',value]);
      assert.equal(adjusted[0][1],value);
      assert.ok(adjusted.every(([,w]) => Number.isInteger(w) && w>=100));
      assert.equal(adjusted.reduce((sum,[,w])=>sum+w,0),10000);
    }
  }
});

test('stablecoin and hourly volatility filters compose and keep both endpoints inclusive', () => {
  const { accepts, bounds } = require('./public/market-filter.mjs');
  const stable = { groups: ['Stablecoin'], risk: 0.5 };
  const volatile = { symbol: 'SOL', risk: 2 };
  const range = bounds('0.5', '2');
  assert.ok(accepts(stable, 'Stablecoins', range));
  assert.ok(!accepts(stable, 'Non-stable', range));
  assert.ok(accepts(volatile, 'Non-stable', range));
  assert.ok(!accepts(volatile, 'Any', bounds('', '1.99')));
  assert.ok(!accepts({ risk: null }, 'Any', bounds('0', '')));
  assert.ok(accepts({ symbol: 'USDC' }, 'Stablecoins', bounds('', '')));
  assert.equal(bounds('3', '2'), null);
  assert.equal(bounds('-1', ''), null);
});

test('publish only complete, matching two-way routes by mint, never fall back on an unchecked default', () => {
  const { eligible } = require('./coins.cjs');
  const asOf = '2026-12-11T14:00:00Z';
  const coins = [...core,'NEW','EXCLUDED','ONEWAY'].map(symbol => ({symbol,mint:'mint'+symbol}));
  const data = {asOf,coins,screening:{}};
  const evidence = {base:'USDC', checkedAt:asOf, buyPool:'p', sellPool:'q', buyVenue:'v', sellVenue:'v'};
  const entries = {mintSOL:evidence, mintUSDC:{...evidence,base:'SOL'}, mintSKR:evidence,
    NEW:evidence, mintEXCLUDED:{reason:'Token-2022'}, mintONEWAY:{...evidence,sellVenue:null}};
  const result = eligible(data,{asOf,entries});
  assert.deepEqual(result.coins.map(c=>c.symbol),core);
  assert.equal(result.coins[2].route.base, 'USDC');
  assert.throws(() => eligible(data,{asOf:'old',entries}), /Mismatched/);
  assert.throws(() => eligible(data,{asOf,entries:{...entries,mintSKR:null}}), /default/);
});

test('Token-2022 needs safe metadata and two direct Whirlpool routes', () => {
  const { eligible } = require('./coins.cjs');
  const venue = String(require('./seats.cjs').WHIRLPOOL);
  const asOf = '2026-12-14T10:00:00Z';
  const coins = [...core, 'SAFE', 'HOOK', 'FEE', 'UNKNOWN', 'ONEWAY'].map(symbol => ({ symbol, mint:symbol }));
  const entries = Object.fromEntries(coins.map(({symbol}) => [symbol, {
    base: symbol === 'USDC' ? 'SOL' : 'USDC', checkedAt:asOf,
    buyPool:'p', sellPool:'q', buyVenue:venue, sellVenue:venue,
    token2022: !core.includes(symbol), extensions:['MetadataPointer', 'TokenMetadata'],
  }]));
  entries.HOOK.extensions = ['TransferHook'];
  entries.FEE.extensions = ['TransferFeeConfig'];
  delete entries.UNKNOWN.extensions;
  entries.ONEWAY.sellVenue = 'other';
  const passed = eligible({asOf,coins,screening:{}},{asOf,entries}).coins;
  assert.deepEqual(passed.map(c => c.symbol), [...core, 'SAFE']);
  assert.equal(passed.at(-1).token2022, true);
});
