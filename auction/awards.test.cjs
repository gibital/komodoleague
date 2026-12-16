const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { example } = require('./example.cjs');
const { Room } = require('./server.cjs');
const { rehearsalStore } = require('./rehearsal-store.cjs');
const { program, metadata } = require('./trophies.cjs');
const { OrthographicCamera, Vector3 } = require('../mobile/node_modules/three');
const { podiumLayout } = require('../tools/mesh-lab/podium.mjs');

test('champions face the audience and stand on their own plinths at both aspect ratios', () => {
  const camera = new OrthographicCamera();
  for (const [w, h] of [[1200, 570], [660, 390], [365, 402], [305, 375]]) {
    const slots = podiumLayout(camera, w, h);
    const [silver, gold, bronze] = slots;
    assert.ok(gold.y < silver.y && gold.y < bronze.y);
    assert.ok(gold.size > silver.size && gold.size > bronze.size);
    for (const slot of slots) {
      const point = slot.origin.clone().project(camera);
      assert.ok(Math.abs((1 + point.x) * w / 2 - slot.x) < 0.01);
      assert.ok(Math.abs((1 - point.y) * h / 2 - slot.y) < 0.01);
      const snout = new Vector3(1, 0, 0).applyAxisAngle(new Vector3(0, 1, 0), slot.yaw);
      assert.ok(snout.z > 0);
      assert.ok(slot.x >= slot.width / 2 && slot.x + slot.width / 2 <= w);
      assert.ok(slot.y > slot.rise && slot.y + slot.drop <= h);
    }
  }
});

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
