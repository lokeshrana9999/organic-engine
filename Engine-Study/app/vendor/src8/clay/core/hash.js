// Content hash over the exact bits of arrays and canonical JSON. Two independent 32-bit lanes (murmur3 mixing):
// an integrity and equality check, not a cryptographic one.
export class Hasher {
  constructor() { this.a = 0x9747b28c | 0; this.b = 0x3c6ef372 | 0; this.n = 0; }
  word(k) {
    let x = Math.imul(k, 0xcc9e2d51); x = (x << 15) | (x >>> 17); x = Math.imul(x, 0x1b873593);
    let a = this.a ^ x; a = (a << 13) | (a >>> 19); this.a = (Math.imul(a, 5) + 0xe6546b64) | 0;
    let y = Math.imul(k, 0x239b961b); y = (y << 16) | (y >>> 16); y = Math.imul(y, 0xab0e9789);
    let b = this.b ^ y; b = (b << 17) | (b >>> 15); this.b = (Math.imul(b, 5) + 0x561ccd1b) | 0;
    this.n++;
  }
  array(t) {
    const BYTES = t.BYTES_PER_ELEMENT;
    this.word(t.length); this.word(BYTES);
    if (BYTES === 2) { for (let i = 0; i < t.length; i++) this.word(t[i]); return this; }
    const w = new Int32Array(t.buffer, t.byteOffset, t.byteLength / 4);
    const wide = BYTES === 8;
    let a = this.a, b = this.b;
    for (let i = 0; i < w.length; i++) {
      let k = w[i];
      if (k === -2147483648 && wide && (i & 1) && w[i - 1] === 0) k = 0; // -0 hashes as 0: JSON cannot carry the sign
      let x = Math.imul(k, 0xcc9e2d51); x = (x << 15) | (x >>> 17);
      a ^= Math.imul(x, 0x1b873593); a = (a << 13) | (a >>> 19); a = (Math.imul(a, 5) + 0xe6546b64) | 0;
      let y = Math.imul(k, 0x239b961b); y = (y << 16) | (y >>> 16);
      b ^= Math.imul(y, 0xab0e9789); b = (b << 17) | (b >>> 15); b = (Math.imul(b, 5) + 0x561ccd1b) | 0;
    }
    this.a = a; this.b = b; this.n += w.length;
    return this;
  }
  text(s) { this.word(s.length); for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i)); return this; }
  hex() {
    const fin = (h) => { h ^= this.n; h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0).toString(16).padStart(8, '0'); };
    return fin(this.a) + fin(this.b);
  }
}

// Key order must not matter, so objects are serialised with sorted keys.
export function canonicalJSON(x) {
  if (Array.isArray(x)) return `[${x.map(canonicalJSON).join()}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJSON(x[k])}`).join()}}`;
  return JSON.stringify(x);
}
export const hashText = (s) => new Hasher().text(s).hex();
export const hashJSON = (x) => hashText(canonicalJSON(x));

export const MESH_ARRAYS = {
  positions: 3, rest: 3, restNormals: 3, normals: 3, height: 1, anchorFace: 1, anchorBary: 3, anchorId: 1,
  indices: 3, cornerBary: 9, faceId: 1, faceParent: 1, faceRoot: 1, faceDepth: 1, faceMaterial: 1, faceRegion: 1, faceComponent: 1,
  protectedEdges: 2, cornerUV: 6, faceError: 1,
};

export function hashMesh(mesh) {
  const h = new Hasher();
  for (const k of Object.keys(MESH_ARRAYS)) if (mesh[k]) { h.text(k); h.array(mesh[k]); }
  for (const L of mesh.boundaryLoops ?? []) { h.word(L.id); h.word(L.component); h.word(L.protected ? 1 : 0); h.word(L.vertices.length); for (const v of L.vertices) h.word(v); }
  return h.hex();
}
