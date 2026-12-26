// Finds the triangle that covers an address (u, v), so any per-vertex quantity can be read there.
// Depends only on connectivity and addresses, so one index serves a whole frozen edit.
const NU = 160, NV = 64;
const cell = (x, n) => Math.min(n - 1, Math.max(0, Math.floor(x * n)));

export class AddressIndex {
  constructor(mesh) {
    this.topologyId = mesh.topologyId;
    this.addresses = mesh.addresses;
    this.indices = mesh.indices;
    const { addresses: a, indices } = mesh;
    const count = new Uint32Array(NU * NV + 1);
    const visit = (fn) => {
      for (let t = 0; t < indices.length; t += 3) {
        const i = indices[t] * 2, j = indices[t + 1] * 2, k = indices[t + 2] * 2;
        const u1 = Math.max(a[i], a[j], a[k]);
        if (u1 < 0) continue; // stem
        const c0 = cell(Math.min(a[i], a[j], a[k]), NU), c1 = cell(u1, NU);
        const r0 = cell((Math.min(a[i + 1], a[j + 1], a[k + 1]) + 1) / 2, NV);
        const r1 = cell((Math.max(a[i + 1], a[j + 1], a[k + 1]) + 1) / 2, NV);
        for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) fn(c * NV + r, t / 3);
      }
    };
    visit((b) => { count[b + 1]++; });
    for (let b = 0; b < NU * NV; b++) count[b + 1] += count[b];
    const fill = count.slice();
    const items = new Uint32Array(count[NU * NV]);
    visit((b, t) => { items[fill[b]++] = t; });
    this.start = count;
    this.items = items;
  }

  /** @returns {{triangle:number, weights:[number,number,number]}|null} */
  find(u, v) {
    const b = cell(u, NU) * NV + cell((v + 1) / 2, NV);
    const { addresses: a, indices } = this;
    let best = null, bestMin = -Infinity;
    for (let n = this.start[b]; n < this.start[b + 1]; n++) {
      const t = this.items[n];
      const i = indices[3 * t] * 2, j = indices[3 * t + 1] * 2, k = indices[3 * t + 2] * 2;
      const x0 = a[i], y0 = a[i + 1], x1 = a[j] - x0, y1 = a[j + 1] - y0, x2 = a[k] - x0, y2 = a[k + 1] - y0;
      const det = x1 * y2 - x2 * y1;
      if (Math.abs(det) < 1e-14) continue;
      const px = u - x0, py = v - y0;
      const w1 = (px * y2 - x2 * py) / det, w2 = (x1 * py - px * y1) / det, w0 = 1 - w1 - w2;
      const min = Math.min(w0, w1, w2);
      if (min > bestMin) { bestMin = min; best = { triangle: t, weights: [w0, w1, w2] }; if (min >= -1e-9) break; }
    }
    return best;
  }

  /** Interpolate a per-vertex array at an address. */
  read(u, v, array, size) {
    const hit = this.find(u, v);
    if (!hit) return null;
    const out = new Array(size).fill(0);
    for (let c = 0; c < 3; c++) {
      const k = this.indices[3 * hit.triangle + c] * size;
      for (let s = 0; s < size; s++) out[s] += hit.weights[c] * array[k + s];
    }
    return out;
  }
}
