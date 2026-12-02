import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { validateWinner } from './render.mjs';

// Produces a local draft only. The supplied URI is not uploaded or verified here.
export function makeMetadata(artifact, render, png, imageUri) {
  validateWinner(artifact);
  if (!render || render.schema !== 1 || render.kind !== 'paper-winner-render' || render.winnerCommitmentSha256 !== artifact.commitmentSha256 || render.tournamentId !== artifact.tournamentId || render.wallet !== artifact.wallet || render.rank !== artifact.rank || JSON.stringify(render.traits) !== JSON.stringify(artifact.evolution.traits) || !Buffer.isBuffer(png) || png.length < 24 || png.length > 20000000 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || png.readUInt32BE(16) !== 768 || png.readUInt32BE(20) !== 768 || createHash('sha256').update(png).digest('hex') !== render.imageSha256) throw new Error('Render does not match the winner artifact');
  try { const decoded = PNG.sync.read(png, { checkCRC: true }); if (decoded.width !== 768 || decoded.height !== 768) throw new Error(); }
  catch { throw new Error('Render does not match the winner artifact'); }
  let uri;
  try { uri = new URL(imageUri); } catch { throw new Error('Invalid image URI'); }
  if (!['https:', 'ipfs:', 'ar:'].includes(uri.protocol) || !uri.hostname || uri.username || uri.password || uri.hostname === 'localhost' || uri.hostname === '127.0.0.1' || uri.hostname === '[::1]') throw new Error('Image URI must be HTTPS, IPFS or Arweave and cannot be localhost');
  return {
    name: `Komodo #${artifact.rank}`,
    description: `Prototype winner of paper tournament ${artifact.tournamentId}. Trading and results were simulated.`,
    image: uri.href,
    attributes: [{ trait_type: 'Rank', value: String(artifact.rank) }, ...artifact.evolution.traits.map(trait => { const [trait_type, value] = trait.split(':'); return { trait_type, value }; })],
    properties: { category: 'image', files: [{ uri: uri.href, type: 'image/png' }], komodo: { mode: 'paper', winner_commitment_sha256: artifact.commitmentSha256, image_sha256: render.imageSha256, scene_sha256: render.sceneSha256 } },
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , artifactPath, renderPath, imagePath, imageUri, output] = process.argv;
  if (!artifactPath || !renderPath || !imagePath || !imageUri || !output || process.argv.length !== 7) throw new Error('Usage: node metadata.mjs winner.json render.json image.png image-uri output.json');
  const [artifact, render, png] = await Promise.all([readFile(artifactPath, 'utf8').then(JSON.parse), readFile(renderPath, 'utf8').then(JSON.parse), readFile(imagePath)]);
  await writeFile(output, `${JSON.stringify(makeMetadata(artifact, render, png, imageUri), null, 2)}\n`, { flag: 'wx' });
  console.log(`Wrote local metadata draft: ${output}`);
}
