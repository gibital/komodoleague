import { createHash } from 'node:crypto';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
function checkedUrl(value, allowedOrigins) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Invalid upload URL'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || !allowedOrigins.has(url.origin)) throw new Error('Upload URL is not an allowed HTTPS origin');
  return url.href;
}
async function readBounded(url, limit, fetchImpl) {
  const response = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(15000), headers: { accept: '*/*' } });
  if (!response.ok || response.redirected || !response.body) throw new Error('Upload readback failed');
  const declared = response.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) throw new Error('Upload exceeds size limit');
  const chunks = []; let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > limit) { await response.body.cancel?.().catch(() => {}); throw new Error('Upload exceeds size limit'); }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks, total);
}
// Internal operator workflow only. Origin allowlists must be trusted configuration,
// and outbound network policy must prevent DNS rebinding/private-network access.
export async function verifyUploadedWinner({ reservation, allowedOrigins, fetchImpl = fetch }) {
  if (!reservation || reservation.status !== 'prepared' || !Array.isArray(allowedOrigins) || !allowedOrigins.length || allowedOrigins.length > 10) throw new Error('Invalid upload verification');
  const origins = new Set(allowedOrigins.map(value => {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Invalid allowed origin');
    return url.origin;
  }));
  const metadataUrl = checkedUrl(reservation.metadataUri, origins);
  const metadataBytes = await readBounded(metadataUrl, 100000, fetchImpl);
  if (sha256(metadataBytes) !== reservation.metadataSha256) throw new Error('Uploaded metadata hash mismatch');
  let metadata;
  try { metadata = JSON.parse(metadataBytes.toString('utf8')); } catch { throw new Error('Invalid uploaded metadata'); }
  if (metadata?.properties?.komodo?.mode !== 'paper' || metadata.properties.komodo.winner_commitment_sha256 !== reservation.winnerCommitment || metadata.properties.komodo.image_sha256 !== reservation.imageSha256) throw new Error('Uploaded metadata does not match reservation');
  const imageUrl = checkedUrl(metadata.image, origins);
  const imageBytes = await readBounded(imageUrl, 20000000, fetchImpl);
  if (sha256(imageBytes) !== reservation.imageSha256) throw new Error('Uploaded image hash mismatch');
  return { metadataUrl, imageUrl, metadataSha256: reservation.metadataSha256, imageSha256: reservation.imageSha256 };
}
