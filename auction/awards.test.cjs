const test = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { example } = require('./example.cjs');
const { Room, createServer } = require('./server.cjs');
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

  const built = podium.every(row => existsSync(join(__dirname, 'review/build', row.name.toLowerCase() + '.js')));
  await t.test('the minted URIs resolve to the winning Komodos and their downloadable portraits', {
    skip: built ? false : 'Run the game build to generate the rigs',
  }, async t => {
    const server = createServer({ directory, clock });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const origin = 'http://127.0.0.1:' + server.address().port;
    const sharp = require('sharp');
    for (const row of saved.podium) {
      const asset = await (await fetch(origin + row.nft.uri)).json();
      assert.equal(asset.receipt.asset, row.nft.address);
      assert.equal(asset.image, '/awards/' + room.id + '/' + row.rank + '.png');
      const traits = Object.fromEntries(asset.attributes.map(a => [a.trait_type, a.value]));
      assert.equal(traits.Komodo, row.name);
      assert.equal(traits['Growth (%)'], row.growth);
      const response = await fetch(origin + asset.image);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/png');
      const { width, height, format } = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
      assert.deepEqual([width, height, format], [900, 900, 'png']);
    }
  });
});
