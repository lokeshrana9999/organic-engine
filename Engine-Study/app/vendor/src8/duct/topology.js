// Connectivity. A mesh is a set of structured patches on a fixed material lattice. The same sampling
// and outlet mode always return the same frozen arrays, so an edit can only move vertices.
// Material IDs come from the lattice, so one ID names the same wall point at every sampling level.
export const LATTICE_S = 5120, LATTICE_M = 1024, LATTICE_COVER = 32, LATTICE_GRID = 256;
export const COVER_ID = 2 ** 24, GRID_ID = 2 ** 25;
export const REGIONS = Object.freeze({ wall: 1, 'cover-collar': 2, 'cover-dome': 3, 'cover-crown-grid': 4 });
export const STATION_SAMPLES = [20, 40, 80, 160, 320], AROUND_SAMPLES = [32, 64, 128, 256];

const cache = new Map();
export function topology(nS, nM, covered) {
  const key = `s${nS}m${nM}${covered ? 'c' : 'o'}`;
  if (cache.has(key)) return cache.get(key);
  const patches = [], ids = [], rest = [];
  let count = 0;
  const ring = (i, j) => i * nM + (j % nM);
  for (let i = 0; i <= nS; i++) for (let j = 0; j < nM; j++) {
    ids.push((i * LATTICE_S / nS) * LATTICE_M + (j * LATTICE_M) / nM); rest.push(i / nS, j / nM);
  }
  count = (nS + 1) * nM;
  patches.push({ region: 'wall', nu: nS, nv: nM, periodic: true, at: ring });
  const nC = nS / 10, k = nM / 4, base = count;
  if (covered) {
    const cov = (i, j) => base + i * nM + (((j % nM) + nM) % nM);
    for (let i = 0; i <= 2 * nC; i++) for (let j = 0; j < nM; j++) {
      ids.push(COVER_ID + (i * LATTICE_COVER / nC) * LATTICE_M + (j * LATTICE_M) / nM); rest.push(1 + i / nC, j / nM);
    }
    count += (2 * nC + 1) * nM;
    const inner = count, e = nM / 8;
    for (let a = 1; a < k; a++) for (let b = 1; b < k; b++) {
      ids.push(GRID_ID + (a * LATTICE_GRID / k) * (LATTICE_GRID + 1) + (b * LATTICE_GRID) / k); rest.push(3 + a / k, b / k);
    }
    count += (k - 1) * (k - 1);
    patches.push({ region: 'cover-collar', nu: nC, nv: nM, periodic: true, at: cov });
    patches.push({ region: 'cover-dome', nu: nC, nv: nM, periodic: true, at: (i, j) => cov(nC + i, j) });
    // The square grid takes its whole border from the last dome ring; its corners sit at m = 1/8 + k/4.
    patches.push({ region: 'cover-crown-grid', nu: k, nv: k, periodic: false, at: (a, b) => {
      if (b === 0) return cov(2 * nC, e + a);
      if (a === k) return cov(2 * nC, e + k + b);
      if (b === k) return cov(2 * nC, e + 2 * k + (k - a));
      if (a === 0) return cov(2 * nC, e + 3 * k + (k - b));
      return inner + (a - 1) * (k - 1) + (b - 1);
    } });
  }
  const indices = [], triRegion = [];
  for (const p of patches) {
    p.firstTriangle = indices.length / 3;
    for (let u = 0; u < p.nu; u++) for (let v = 0; v < p.nv; v++) {
      const a = p.at(u, v), b = p.at(u, v + 1), c = p.at(u + 1, v + 1), d = p.at(u + 1, v);
      // Tube patches: around x along points outward. Grid patch: u x v points along the cover axis.
      if (p.periodic) indices.push(a, b, c, a, c, d); else indices.push(a, d, c, a, c, b);
      triRegion.push(REGIONS[p.region], REGIONS[p.region]);
    }
    p.triangleCount = indices.length / 3 - p.firstTriangle;
  }
  const seq = (f) => Uint32Array.from({ length: nM }, (_, j) => f(j));
  const boundaryLoops = [
    { name: 'inlet', component: 'duct', vertices: seq((j) => ring(0, j)) },
    { name: 'outlet', component: 'duct', vertices: seq((j) => ring(nS, (nM - j) % nM)) },
  ];
  if (covered) boundaryLoops.push({ name: 'cover-rim', component: 'cover', vertices: seq((j) => base + j) });
  const top = {
    key, nS, nM, covered, nC, gridCells: k, coverBase: base, vertexCount: count,
    indices: Uint32Array.from(indices), materialIds: Uint32Array.from(ids), triangleRegions: Uint32Array.from(triRegion),
    rest: Float64Array.from(rest), patches, boundaryLoops,
    declared: {
      components: covered ? 2 : 1, boundaryLoops: covered ? 3 : 2, openApertures: covered ? 1 : 2,
      contacts: covered ? [{ loops: ['outlet', 'cover-rim'], relation: 'coincident, not welded' }] : [],
    },
  };
  cache.set(key, top);
  return top;
}

/** Which old vertices survive, by material ID. */
export function rebindMap(from, to) {
  const old = new Map();
  from.materialIds.forEach((id, i) => old.set(id, i));
  const previousIndex = new Int32Array(to.vertexCount).fill(-1);
  let kept = 0;
  to.materialIds.forEach((id, i) => { if (old.has(id)) { previousIndex[i] = old.get(id); kept++; } });
  return { from: from.key, to: to.key, kept, added: to.vertexCount - kept, removed: from.vertexCount - kept, previousIndex };
}

/** Parent vertices (up to four, with rest-space weights) and parent triangle of a doubled mesh. */
export function parentage(coarse, fine) {
  if (fine.nS !== 2 * coarse.nS || fine.nM !== 2 * coarse.nM || fine.covered !== coarse.covered) throw new Error('parentage needs a mesh with doubled sampling');
  const parents = new Int32Array(4 * fine.vertexCount).fill(-1), weights = new Float64Array(4 * fine.vertexCount);
  const parentTriangle = new Uint32Array(fine.indices.length / 3);
  fine.patches.forEach((p, n) => {
    const q = coarse.patches[n];
    for (let u = 0; u <= p.nu; u++) for (let v = 0; v < p.nv + (p.periodic ? 0 : 1); v++) {
      const i = p.at(u, v);
      if (parents[4 * i] >= 0) continue;
      const u0 = u >> 1, v0 = v >> 1, us = u & 1 ? [u0, u0 + 1] : [u0], vs = v & 1 ? [v0, v0 + 1] : [v0];
      let k = 0;
      for (const a of us) for (const b of vs) { parents[4 * i + k] = q.at(a, b); weights[4 * i + k] = 1 / (us.length * vs.length); k++; }
    }
    // Each quad splits along the same diagonal at both levels, so containment is decided per quad corner.
    for (let u = 0; u < p.nu; u++) for (let v = 0; v < p.nv; v++) for (let t = 0; t < 2; t++) {
      const du = u & 1, dv = v & 1, first = p.periodic ? dv > du : du > dv, second = p.periodic ? du > dv : dv > du;
      const side = first ? 0 : second ? 1 : t;
      parentTriangle[p.firstTriangle + 2 * (u * p.nv + v) + t] = q.firstTriangle + 2 * ((u >> 1) * q.nv + (v >> 1)) + side;
    }
  });
  return { level: 1, parentTopology: coarse.key, parents, weights, parentTriangle };
}
