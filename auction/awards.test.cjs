const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { example } = require('./example.cjs');
const { Room } = require('./server.cjs');
const { rehearsalStore } = require('./rehearsal-store.cjs');
const { program, metadata } = require('./trophies.cjs');

test('season end pays each qualifying wallet once and preserves its Core trophy on restart', async t => {
  const room = await example();
  const { podium, economics } = room;
  assert.equal(economics.paid, true);
  assert.equal(new Set(podium.map(row => row.owner)).size, 3);
  assert.deepEqual(podium.map(row => row.lamports), [691250000, 246875000, 49375000]);
  assert.equal(new Set(podium.map(row => row.nft.address)).size, 3);
  const directory = mkdtempSync(join(tmpdir(), 'komodo-podium-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const clock = () => room.end + 100;
  rehearsalStore(directory, Room, clock).save(room);
  const saved = rehearsalStore(directory, Room, clock).rooms.get(room.id);
  saved.sync();
  assert.deepEqual(saved.podium, podium);
  for (const row of saved.podium) {
    assert.equal(saved.pool.vm.getAccount(row.nft.address).programAddress, program);
    assert.equal(metadata(saved.id, row).receipt.recipient, row.owner);
  }
  assert.throws(() => saved.issueTrophies(), /Invalid trophy request/);
  assert.throws(() => saved.award([], clock()), /Prize unavailable/);
});
