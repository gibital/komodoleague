// Each envelope is valid only for this room, egg and version. Zero withdraws a vote.
export const label = (room, id, revision) =>
  new TextEncoder().encode('komodo/leverage/v1/' + room + '/' + id + '/' + revision);

export async function sealVote(room, key, id, revision, choice) {
  const publicKey = await crypto.subtle.importKey('spki', Uint8Array.from(atob(key), c => c.charCodeAt(0)),
    { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const bytes = await crypto.subtle.encrypt({ name: 'RSA-OAEP', label: label(room, id, revision) },
    publicKey, Uint8Array.of(choice ?? 0));
  return { id, revision, ballot: btoa(String.fromCharCode(...new Uint8Array(bytes))) };
}
