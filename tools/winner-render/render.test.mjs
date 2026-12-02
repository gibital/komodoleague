import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderWinner, validateWinner } from './render.mjs';
import { makeMetadata } from './metadata.mjs';
const hash = value => createHash('sha256').update(value).digest('hex');
function fixture() {
 const payload = { schema: 1, kind: 'paper-winner-artifact', tournamentId: 'test-50', entryId: 'fixture', wallet: 'So11111111111111111111111111111111111111112', rank: 1, evolution: { version: 2, traits: ['palette:teal', 'pattern:mosaic', 'armor:jade'] } };
 return { ...payload, commitmentSha256: hash(JSON.stringify(payload)), status: 'awaiting-render' };
}
test('rejects modified or invalid winner manifests before rendering', () => {
 const winner = fixture(); assert.equal(validateWinner(winner), winner);
 assert.throws(() => validateWinner({ ...winner, rank: 2 }), /commitment/);
 assert.throws(() => validateWinner({ ...winner, status: 'minted' }), /Invalid/);
});
test('renders the same frozen traits to a repeatable PNG and records provenance', { timeout: 60000 }, async () => {
 const dir = await mkdtemp(join(tmpdir(), 'komodo-render-'));
 try {
  const winner = fixture(), a = join(dir, 'a'), b = join(dir, 'b');
  const first = await renderWinner(winner, a), second = await renderWinner(winner, b);
  const png = await readFile(`${a}.png`), manifest = JSON.parse(await readFile(`${a}.render.json`, 'utf8'));
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 768); assert.equal(png.readUInt32BE(20), 768);
  assert.equal(manifest.imageSha256, hash(png)); assert.equal(first.imageSha256, second.imageSha256);
  assert.equal(manifest.winnerCommitmentSha256, winner.commitmentSha256);
  assert.match(manifest.sceneSha256, /^[a-f0-9]{64}$/);
  const metadata = makeMetadata(winner, manifest, png, 'https://example.com/komodo.png');
  assert.equal(metadata.image, 'https://example.com/komodo.png');
  assert.ok(metadata.attributes.some(attribute => attribute.trait_type === 'armor' && attribute.value === 'jade'));
  assert.throws(() => makeMetadata(winner, manifest, Buffer.from('not an image'), 'https://example.com/komodo.png'), /does not match/);
  assert.throws(() => makeMetadata(winner, manifest, png, 'http://localhost/image.png'), /Image URI/);
  await assert.rejects(renderWinner(winner, a), /EEXIST/);
 } finally { await rm(dir, { recursive: true, force: true }); }
});
