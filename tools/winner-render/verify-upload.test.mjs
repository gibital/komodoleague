import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { verifyUploadedWinner } from './verify-upload.mjs';
const hash = data => createHash('sha256').update(data).digest('hex');
function fixture() {
 const image = Buffer.from('test image bytes'), commitment = 'a'.repeat(64);
 const metadata = Buffer.from(JSON.stringify({ image: 'https://storage.example/image.png', properties: { komodo: { mode: 'paper', winner_commitment_sha256: commitment, image_sha256: hash(image) } } }));
 const reservation = { status: 'prepared', metadataUri: 'https://storage.example/metadata.json', winnerCommitment: commitment, metadataSha256: hash(metadata), imageSha256: hash(image) };
 return { image, metadata, reservation, allowedOrigins: ['https://storage.example'] };
}
test('verifies exact uploaded metadata and image bytes with an operator allowlist', async () => {
 const f = fixture();
 const fetchImpl = async (url, options) => { assert.equal(options.redirect, 'error'); return new Response(url.endsWith('metadata.json') ? f.metadata : f.image); };
 const result = await verifyUploadedWinner({ ...f, fetchImpl });
 assert.equal(result.imageSha256, f.reservation.imageSha256);
 assert.equal(result.metadataSha256, f.reservation.metadataSha256);
});
test('rejects tampering, redirects, unapproved origins and oversized responses', async () => {
 const f = fixture();
 await assert.rejects(verifyUploadedWinner({ ...f, fetchImpl: async () => new Response('bad') }), /metadata hash mismatch/);
 await assert.rejects(verifyUploadedWinner({ ...f, fetchImpl: async url => new Response(url.endsWith('metadata.json') ? f.metadata : 'bad') }), /image hash mismatch/);
 await assert.rejects(verifyUploadedWinner({ ...f, fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://example.com/' } }) }), /readback failed/);
 await assert.rejects(verifyUploadedWinner({ ...f, allowedOrigins: ['https://other.example'], fetchImpl: async () => new Response('') }), /allowed HTTPS origin/);
 await assert.rejects(verifyUploadedWinner({ ...f, fetchImpl: async () => new Response(Buffer.alloc(100001)) }), /size limit/);
});
