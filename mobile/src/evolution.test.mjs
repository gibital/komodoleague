import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { evolve } from './evolution.ts';
const tokens = ['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'];
const snapshot = (time, valueCents) => ({ time, valueCents });
test('all entrants begin without unlocked traits', () => {
  assert.deepEqual(evolve({ snapshots: [snapshot(1, 10000)], tokenMints: tokens, bracketPercentileBps: 10000 }).traits, []);
});
test('replay is stable regardless of token order and derives metrics', () => {
  const input = { snapshots: [snapshot(1, 10000), snapshot(2, 12000), snapshot(3, 9000)], tokenMints: tokens, bracketPercentileBps: 9000 };
  const result = evolve(input);
  assert.deepEqual(result, evolve({ ...input, tokenMints: [...tokens].reverse() }));
  assert.equal(result.returnBps, -1000);
  assert.equal(result.maxDrawdownBps, 2500);
  assert.equal(result.volatilityBps, 2250);
  for (const trait of ['skin:obsidian-fissures', 'spines:lightning', 'mark:scar', 'crest:crown']) assert.ok(result.traits.includes(trait));
});
test('rejects missing values, duplicate timestamps and duplicate tokens', () => {
  assert.throws(() => evolve({ snapshots: [], tokenMints: tokens, bracketPercentileBps: 0 }));
  assert.throws(() => evolve({ snapshots: [snapshot(1, 100), snapshot(1, 50)], tokenMints: tokens, bracketPercentileBps: 0 }));
  assert.throws(() => evolve({ snapshots: [snapshot(1, 100)], tokenMints: [tokens[0], tokens[0]], bracketPercentileBps: 0 }));
});
test('unlocked traits persist when subsequent performance or rank changes', () => {
  const snapshots = [{ time: 1, valueCents: 10000 }, { time: 2, valueCents: 12000, percentileBps: 9500 }, { time: 3, valueCents: 10000, percentileBps: 1000 }];
  const result = evolve({ snapshots, tokenMints: tokens, bracketPercentileBps: 1000 });
  assert.equal(result.version, 2);
  assert.ok(result.traits.includes('armor:jade'));
  assert.ok(result.traits.includes('crest:crown'));
});
