// Deterministic hashing. All pseudo-random choices derive from (seed, id), never from call order.

export function hashString(text, seed = 0) {
  let h = (0x811c9dc5 ^ Math.imul(seed | 0, 0x9e3779b1)) >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return mix(h);
}

export function mix(h) {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Uniform number in [-1, 1) for a (seed, id, channel) triple. */
export const signedUnit = (seed, id, channel) => hashString(`${id}#${channel}`, seed) / 2147483648 - 1;

/** 53-bit-ish hex digest of numeric arrays, used for topology IDs. */
export function hashArrays(...arrays) {
  let a = 0x811c9dc5, b = 0x1b873593;
  for (const array of arrays) {
    const words = new Uint32Array(array.buffer, array.byteOffset, array.byteLength >> 2);
    for (let i = 0; i < words.length; i++) {
      a = Math.imul(a ^ words[i], 0x01000193);
      b = Math.imul(b + words[i], 0x85ebca6b) ^ (b >>> 15);
    }
  }
  return mix(a >>> 0).toString(16).padStart(8, '0') + mix(b >>> 0).toString(16).padStart(8, '0');
}
