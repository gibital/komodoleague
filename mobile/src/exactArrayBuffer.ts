// File APIs can return a view into a larger allocation. GLTFLoader expects the
// exact GLB bytes, not unrelated data before or after that view.
export function exactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
 if (bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) return bytes.buffer;
 return Uint8Array.from(bytes).buffer;
}
