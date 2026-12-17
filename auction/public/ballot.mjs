// Each envelope is valid only for this room, egg and version. Keep byte zero for existing withdrawals.
export const maxLeverage = 100;
const spotByte = 255;
export const capLabel = cap => cap === 0 ? 'Spot only' : cap + '×';
export function encodeChoice(choice) {
  if (choice === null) return 0;
  if (!Number.isInteger(choice) || choice < 0 || choice > maxLeverage) throw Error('Invalid leverage choice');
  return choice === 0 ? spotByte : choice;
}
export function decodeChoice(byte) {
  if (byte === 0) return null;
  if (byte === spotByte) return 0;
  if (byte > maxLeverage) throw Error('Invalid vote');
  return byte;
}

export const label = (room, id, revision) =>
  new TextEncoder().encode('komodo/leverage/v1/' + room + '/' + id + '/' + revision);

export async function sealVote(room, key, id, revision, choice) {
  const encoded = encodeChoice(choice);
  const publicKey = await crypto.subtle.importKey('spki', Uint8Array.from(atob(key), c => c.charCodeAt(0)),
    { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const bytes = await crypto.subtle.encrypt({ name: 'RSA-OAEP', label: label(room, id, revision) },
    publicKey, Uint8Array.of(encoded));
  return { id, revision, ballot: btoa(String.fromCharCode(...new Uint8Array(bytes))) };
}
