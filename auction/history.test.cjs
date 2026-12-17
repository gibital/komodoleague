const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pickHistory, hourly } = require('./history.cjs');
const { rivalPlan, validate } = require('./portfolio.cjs');
const { raw, mark } = require('./prices.cjs');
const { Room } = require('./server.cjs');
const { rehearsalStore } = require('./rehearsal-store.cjs');

function fixture() {
  const series = {};
  const prices = { SOL: 80, USDC: 1, SKR: 0.00823, BONK: 0.00000164, BTC: 86000 };
  const coins = Object.entries(prices).map(([symbol, price]) => {
    series[symbol] = {
      prices: Array.from({length:913}, (_, i) => price * (symbol === 'USDC' ? 1 : 1 + (i - 168) / 1000)),
      caps: [], volumes: [],
    };
    return { id:symbol, symbol, price:999, route:{base:symbol === 'USDC' ? 'SOL' : 'USDC'} };
  });
  const archive = { start: Date.UTC(2026, 0, 1), series };
  const catalog = { coins, routes:true, asOf:'2026-03-01', limit:30 };
  return { archive, catalog };
}

test('a single complete UTC window supplies research and all 720 hours without exposing future marks', () => {
  const { catalog, archive } = fixture();
  assert.deepEqual(hourly([[12000, 10], [4800000, 20]], 0, 2), [10, null]);
  const first = pickHistory(catalog, archive, n => { assert.equal(n, 2); return 0; });
  assert.equal(first.catalog.asOf, '2026-01-08T00:00:00.000Z');
  assert.equal(first.catalog.openingRate, '80000000');
  assert.equal(first.catalog.coins[0].trend.at(-1), 80);
  assert.equal(first.catalog.coins[0].trend.length, 57);
  assert.ok(!JSON.stringify(first.catalog).includes('"prices"'));
  assert.equal(raw(0, 'BONK', first.replay), 1640000n);
  assert.equal(mark(720, 'SOL', first.replay), 137600000n);
  archive.series.SOL.prices[0] = null;
  const last = pickHistory(catalog, archive, n => { assert.equal(n, 1); return 0; });
  assert.equal(last.catalog.asOf, '2026-01-09T00:00:00.000Z');
  archive.series.SOL.prices[720] = null;
  assert.equal(pickHistory(catalog, archive), null);
});

test('rival draws vary rules and weights while respecting eligible pairs and minimum allocations', () => {
  const { catalog, archive } = fixture();
  const season = pickHistory(catalog, archive);
  let seed = 409;
  const draw = n => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) % n);
  const types = new Set();
  for (let i = 0; i < 150; i++) {
    const { entries, rules } = rivalPlan(season.catalog, 100000000n, draw);
    const weights = validate(season.catalog, 100000000n, entries);
    const rule = rules[0];
    types.add(rule?.trigger ?? 'hold');
    if (rule) {
      assert.ok(weights.has(rule.side) && weights.has(rule.to));
      assert.ok([rule.side, rule.to].includes('USDC'));
    }
  }
  assert.equal(types.size, 5);
});

test('replayed vault opens across denominations and yields identical results on a jump or daily polling', {
  skip: !require('./market.cjs').defaultDirectory(),
}, () => {
  const { catalog, archive } = fixture();
  const season = pickHistory(catalog, archive, () => 0);
  const clock = () => 1800000000;
  let room = new Room({clock, bots:false});
  room.guided = true;
  room.catalog = season.catalog;
  room.pool.replay = season.replay;
  const handle = (action, body) => room.handle('a', action, body);
  handle('join');
  const p = room.players.get('a');
  p.latest = 'submitted';
  room.orders.set('a:0', room.pool.bid(p, 0, 50));
  room.offset = room.close - room.start;
  handle('practice');
  handle('portfolio', {id:0,revision:0,allocations:catalog.coins.map(c => [c.symbol,2000])});
  const bid = room.winners.get(0);
  bid.rules = [{id:1,side:'USDC',to:'BONK',percent:10,trigger:'rise',threshold:100,
    lookback:24,interval:24,runs:3,next:24}];
  room.offset = room.tradingStart - room.start;
  const initial = handle('state');
  const opening = initial.mine[0];
  assert.equal(opening.hatchedAt,clock());
  assert.equal(initial.league.rate, '80000000');
  assert.equal(initial.league.board[0].growthDelta, 0);
  assert.ok(BigInt(initial.mine[0].holdings.BONK) > 0n);
  const path = mkdtempSync(join(tmpdir(),'league-history-'));
  const store = rehearsalStore(path,Room,clock);
  store.save(room);
  try {
    room.offset += room.daySeconds * 30;
    const final = handle('state').league;
    const path = room.observations.get(0);
    assert.equal(final.rate, '137600000');
    assert.equal(path.length, 721);
    const growth = require('../mobile/src/stageProgress.ts').stageProgress(path, 720);
    assert.equal(final.board[0].growthDelta, growth.at(-1) * 50 - growth.at(-2) * 50);
    assert.deepEqual(final.vaults[0].trades.slice(0,3).map(t=>t.hour),[72,48,24]);
    store.reload(room.id);
    room = store.rooms.get(room.id);
    for (let i = 0; i < 30; i++) {
      room.offset += room.daySeconds;
      handle('state');
    }
    // A restart restores the season but requires the owner to reconnect.
    assert.equal(handle('state').mine[0].allocations,undefined);
    const saved = handle('practice');
    assert.deepEqual(saved.league.board, final.board);
    assert.equal(saved.mine[0].hatchedAt, opening.hatchedAt);
    assert.equal(saved.mine[0].initial, opening.initial);
    assert.deepEqual(saved.mine[0].allocations, opening.allocations);
    assert.notDeepEqual(saved.mine[0].holdings, opening.holdings);
    assert.deepEqual(room.observations.get(0), path);
  } finally { store.remove(room.id); rmdirSync(path); }
});

test('replay equities require the exact issuer mint, full price history and matching archive', () => {
  const { instrument,extend }=require('./equities.cjs');
  const { catalog,archive }=fixture();
  const mint='XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp';
  const issuer={symbol:'AAPLx',name:'Apple xStock',deployments:[{network:'Solana',address:mint}],isTradingHalted:false};
  const list=[{symbol:'aaplx',platforms:{solana:mint},id:'apple-xstock'}];
  assert.throws(()=>instrument('AAPLx',issuer,[]));
  assert.throws(()=>instrument('AAPLx',{...issuer,isTradingHalted:true},list));
  const stock=instrument('AAPLx',issuer,list);
  archive.series.solana=archive.series.SOL;
  const data={start:archive.start,length:913,coins:[stock],series:{[stock.id]:{prices:Array(913).fill(85),caps:[],volumes:[]}}};
  assert.equal(extend(catalog,archive,{...data,start:0}),undefined);
  const args=extend(catalog,archive,data);
  const result=pickHistory(...args,()=>0);
  assert.equal(result.catalog.coins.at(-1).equity,true);
  assert.equal(result.catalog.coins.at(-1).route.simulated,true);
  assert.equal(mark(720,'AAPLx',result.replay),85000000n);
  assert.equal(catalog.coins.some(c=>c.equity),false);
  data.series[stock.id].prices[700]=null;
  assert.equal(pickHistory(...args),null);
});
