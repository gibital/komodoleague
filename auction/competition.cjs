// Fixed exercise for the three-wallet devnet rehearsal. Use the game's actual
// quote, fill, rule, hourly growth and ranking code with verified seat records.
const assert = require('node:assert/strict');
const { pickHistory } = require('./history.cjs');
const { catalog } = require('./coins.cjs');
const { paperPositions, paperAllocation, openPositions } = require('./portfolio.cjs');
const { standings, advanceTrades } = require('./standings.cjs');
const { catalogHash } = require('./seats.cjs');
const { TICK } = require('./chain.cjs');

const tick = 1000000n;
const bids = [[0,0,12], [0,0,19], [1,1,14], [2,2,16], [1,0,6]];
const allocations = [[70,20,10], [10,80,10], [15,15,70]].map(weights =>
  weights.map((w,i) => [['SOL','USDC','SKR'][i], w * 100]));
const bankrolls = [12n,13n,15n].map(n=>n*tick);
const strategies = [
  {side:'USDC',to:'SOL',percent:20},
  {side:'SOL',to:'USDC',percent:15},
  {side:'SKR',to:'USDC',percent:10},
];

function markets() {
  const snapshot = pickHistory(catalog(),undefined,n=>n-1);
  assert(snapshot,'No complete CoinGecko replay available');
  return snapshot;
}

function competition({catalog,replay}, records) {
  assert.equal(records.length,3);
  const winners = new Map();
  for (const [id, {allocation,initial:collateral}] of records.entries()) {
    assert.equal(collateral,bankrolls[id]);
    const initial = collateral * TICK / tick;
    const entries = allocation.map(([index,weight])=>[catalog.coins[index].symbol,weight]);
    assert.deepEqual(paperAllocation(catalog,initial,entries),allocations[id]);
    const paper = paperPositions(catalog,initial,collateral,allocation);
    const rules = [{ id:1, trigger:'schedule', interval:120, next:120, runs:5, ...strategies[id] }];
    winners.set(id,{id,paper,symbols:entries.map(([s])=>s),rules});
  }
  const room = {
    winners, catalog, observations:new Map(), market:true, started:true, tradeHour:0,
    tradingStart:0, daySeconds:24, chainTime:t=>t,
    // Only the local VM executor needs clock mutation. Real time is enforced by the vault.
    pool:{replay,catalogHash:catalogHash(catalog),time(){}},
  };
  openPositions(room);
  const start = standings(room,0);
  assert(start.board.every(row=>Math.abs(row.returnPpm)<5),'Incorrect opening valuation');
  advanceTrades(room,720);
  const result = standings(room,720);
  for (const [id,bid] of winners) {
    assert.equal(room.observations.get(id).length,721);
    assert.equal(bid.history.length,5);
    assert.deepEqual(bid.fills.map(f=>f.hour),[600,480,360,240,120]);
  }
  return { ...result, paths:Object.fromEntries(room.observations) };
}
module.exports = { competition, markets, allocations, bankrolls, bids, tick };
