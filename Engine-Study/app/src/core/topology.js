// Frozen connectivity: a single closed surface. Skin, shelters, bed, passage, leaves and germ share
// vertices wherever they join. A leaf grows out of a slit: a chain of grid edges opened into two lips.
import { gridSizes, gridAddress } from './body.js';
import { INNER, LEAF, GERM, MAT } from './leafspec.js';

const cache = new Map();
export function topology(f) {
  if (cache.has(f)) return cache.get(f);
  const G = gridSizes(f), M = G.M, tri = [], mat = []; let nV = 0;
  const T = (a, b, c, m) => { tri.push(a, b, c); mat.push(m); };
  /** Quad a-b-c-d counter-clockwise from outside; the diagonal alternates by parity to avoid grain. */
  const Q = (a, b, c, d, m, flip = false) => { if (flip) { T(a, b, d, m); T(b, c, d, m); } else { T(a, b, c, m); T(a, c, d, m); } };
  const block = (n) => { const o = nV; nV += n; return o; };

  // --- skin grid with the shelter opening
  const skin = new Int32Array((G.rows + 1) * G.nTheta).fill(-1), at = (i, j) => skin[i * G.nTheta + ((j % G.nTheta) + G.nTheta) % G.nTheta];
  const inHole = (i, j) => i > G.iA && i < G.iB && j > G.jLo && j < G.jHi, skinList = [];
  for (let i = 0; i <= G.rows; i++) for (let j = 0; j < G.nTheta; j++) if (!inHole(i, j)) { skin[i * G.nTheta + j] = block(1); skinList.push([i, j]); }
  // Hood slit: a column line just below the front of the opening.
  const hood = LEAF['S-H'], hn = 2 * Math.round((hood.base * f) / 2), ic = G.iA + G.ni / 2, hj = G.jLo - Math.round(2 * f), hi0 = ic - hn / 2, slits = {};
  const hoodFront = Array.from({ length: hn + 1 }, (_, k) => at(hi0 + k, hj)), hoodBack = hoodFront.map((v, k) => (k === 0 || k === hn ? v : block(1)));
  const below = new Map(hoodFront.map((v, k) => [v, hoodBack[k]]));
  slits['S-H'] = { front: hoodFront, back: hoodBack, chart: 'skin', i0: hi0, j: hj };
  for (let i = 0; i < G.rows; i++) for (let j = 0; j < G.nTheta; j++) {
    if (i >= G.iA && i < G.iB && j >= G.jLo && j < G.jHi) continue;
    let q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
    if (j === hj - 1 && i >= hi0 - 1 && i <= hi0 + hn) q = q.map((v, k) => (k > 1 && below.has(v) ? below.get(v) : v));
    Q(...q, MAT.skin, (i < G.rows / 2) !== (((j + G.nTheta / 4) % G.nTheta) < G.nTheta / 2));
  }
  // --- soles
  const nS = Math.round(7 * f), soles = [0, G.rows].map((i) => {
    const rings = [Array.from({ length: G.nTheta }, (_, j) => at(i, j))]; for (let r = 1; r < nS; r++) { const o = block(G.nTheta); rings.push(Array.from({ length: G.nTheta }, (_, j) => o + j)); }
    const c = block(1), rev = i !== 0;
    for (let r = 0; r + 1 < nS; r++) for (let j = 0; j < G.nTheta; j++) { const k = (j + 1) % G.nTheta, q = [rings[r][j], rings[r][k], rings[r + 1][k], rings[r + 1][j]]; rev ? Q(q[0], q[3], q[2], q[1], MAT.skin) : Q(...q, MAT.skin); }
    for (let j = 0; j < G.nTheta; j++) { const k = (j + 1) % G.nTheta; rev ? T(rings[nS - 1][j], c, rings[nS - 1][k], MAT.skin) : T(rings[nS - 1][j], rings[nS - 1][k], c, MAT.skin); }
    return { rings, centre: c };
  });
  // --- shelter base loop, counter-clockwise from +X
  const loopIJ = [], jm = G.nTheta / 2;
  for (let j = jm; j < G.jHi; j++) loopIJ.push([G.iB, j]);
  for (let i = G.iB; i > G.iA; i--) loopIJ.push([i, G.jHi]);
  for (let j = G.jHi; j > G.jLo; j--) loopIJ.push([G.iA, j]);
  for (let i = G.iA; i < G.iB; i++) loopIJ.push([i, G.jLo]);
  for (let j = G.jLo; j < jm; j++) loopIJ.push([G.iB, j]);
  const loop = loopIJ.map(([i, j]) => at(i, j)), rear = M / 4, front = (3 * M) / 4;
  // --- shelters: one periodic grid, columns = loop, rows = outer face, lip, contact band, lip, inner face
  const nf = Math.round(28 * f), nl = Math.round(3 * f), nb = Math.round(4 * f), SR = 2 * nf + 2 * nl + nb, sh = [loop];
  for (let r = 1; r <= SR; r++) { const o = block(M); sh.push(Array.from({ length: M }, (_, k) => o + k)); }
  // Opposing columns k and M/2-k carry the two margins as separate vertices; only the two hinge columns are shared.
  const rowsOf = { nf, nl, nb, SR };
  const right = (k) => k < rear || k >= front; // cell k..k+1 belongs to S-R
  for (let r = 0; r < SR; r++) for (let k = 0; k < M; k++) {
    const l = (k + 1) % M, R = right(k), z = r < nf ? 0 : r < nf + nl ? 1 : r < nf + nl + nb ? 2 : r < nf + 2 * nl + nb ? 3 : 4;
    const m = R ? [MAT['S-R'], MAT.srLipOut, MAT.srBand, MAT.srLipIn, MAT.srIn][z] : [MAT['S-L'], MAT.slLipOut, MAT.slBand, MAT.slLipIn, MAT.slIn][z];
    Q(sh[r][k], sh[r][l], sh[r + 1][l], sh[r + 1][k], m, (k < M / 2) === (((k + M / 4) % M) < M / 2));
  }
  // --- bed ring with slits for the inner leaves and ports for the germ
  const nBed = Math.round(18 * f), bed = [sh[SR]]; for (let r = 1; r <= nBed; r++) { const o = block(M); bed.push(Array.from({ length: M }, (_, k) => o + k)); }
  const slitRow = Math.round(5 * f), outer = new Map();
  for (const id of INNER) {
    const n = 2 * Math.round((LEAF[id].base * f) / 2), c = f * Math.round((LEAF[id].at / 360) * (M / f) - LEAF[id].base / 2);
    const fr = Array.from({ length: n + 1 }, (_, k) => bed[slitRow][(c + k + M) % M]), bk = fr.map((v, k) => (k === 0 || k === n ? v : block(1)));
    for (let k = 1; k < n; k++) { if (outer.has(fr[k])) throw new Error(`slits overlap at ${id}`); outer.set(fr[k], bk[k]); }
    slits[id] = { front: fr, back: bk, chart: 'bed', k0: c, row: slitRow };
  }
  const port = Math.max(2, 2 * Math.round(f)), germRow = nBed - port - Math.round(1.5 * f), holes = GERM.map((g) => ({ k0: Math.round((g.at / 360) * M - port / 2), r0: germRow }));
  const inPort = (r, k) => holes.some((h) => r >= h.r0 && r < h.r0 + port && ((k - h.k0 + M) % M) < port);
  for (let r = 0; r < nBed; r++) for (let k = 0; k < M; k++) {
    if (inPort(r, k)) continue;
    const l = (k + 1) % M; let q = [bed[r][k], bed[r][l], bed[r + 1][l], bed[r + 1][k]];
    if (r === slitRow - 1) q = q.map((v, i) => (i > 1 && outer.has(v) ? outer.get(v) : v));
    Q(...q, MAT.bed, (k + r) % 2 === 0);
  }
  // --- germ
  const germs = holes.map((h) => {
    const L = []; const b = (r, k) => bed[h.r0 + r][(h.k0 + k + M) % M];
    for (let k = 0; k < port; k++) L.push(b(0, k)); for (let r = 0; r < port; r++) L.push(b(r, port)); for (let k = port; k > 0; k--) L.push(b(port, k)); for (let r = port; r > 0; r--) L.push(b(r, 0));
    const rows = [L], n = L.length, nr = 14; for (let r = 1; r < nr; r++) { const o = block(n); rows.push(Array.from({ length: n }, (_, k) => o + k)); }
    const tip = block(1); for (let r = 0; r + 1 < nr; r++) for (let k = 0; k < n; k++) { const l = (k + 1) % n; Q(rows[r][k], rows[r][l], rows[r + 1][l], rows[r + 1][k], MAT.germ); }
    for (let k = 0; k < n; k++) T(rows[nr - 1][k], rows[nr - 1][(k + 1) % n], tip, MAT.germ);
    return { rows, tip, interior: portInterior(h, port, bed, M) };
  });
  const orphan = new Set(germs.flatMap((g) => g.interior));
  // --- rim, passage, end patch
  const nR = Math.round(9 * f), rim = [bed[nBed]]; for (let r = 1; r <= nR; r++) { const o = block(M); rim.push(Array.from({ length: M }, (_, k) => o + k)); }
  for (let r = 0; r < nR; r++) for (let k = 0; k < M; k++) { const l = (k + 1) % M; Q(rim[r][k], rim[r][l], rim[r + 1][l], rim[r + 1][k], MAT.rim, (k + r) % 2 === 0); }
  const nW = Math.round(56 * f), wall = [rim[nR]]; for (let r = 1; r <= nW; r++) { const o = block(M); wall.push(Array.from({ length: M }, (_, k) => o + k)); }
  for (let r = 0; r < nW; r++) for (let k = 0; k < M; k++) { const l = (k + 1) % M; Q(wall[r][k], wall[r][l], wall[r + 1][l], wall[r + 1][k], MAT.well, (k + r) % 2 === 0); }
  const m = M / 4, patch = Array.from({ length: m + 1 }, () => new Int32Array(m + 1));
  for (let a = 0; a <= m; a++) for (let b = 0; b <= m; b++) patch[a][b] = a > 0 && a < m && b > 0 && b < m ? block(1) : wall[nW][(b === 0 ? a : a === m ? m + b : b === m ? 2 * m + (m - a) : 3 * m + (m - b)) % M];
  for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) Q(patch[a][b], patch[a + 1][b], patch[a + 1][b + 1], patch[a][b + 1], MAT.end, (a < m / 2) !== (b < m / 2));
  // --- leaves: two sheets that share their outline, on a slit base
  const leaves = {};
  for (const id of [...INNER, 'S-H']) {
    const s = LEAF[id], slit = slits[id], rows = Math.round(s.rows * f), n0 = slit.front.length - 1, m0 = MAT[id], fr = [slit.front], bk = [slit.back], cols = [n0], halves = s.split, first = 2;
    for (let r = 1; r <= rows; r++) {
      const n = n0 * 2 ** Math.min(halves, Math.max(0, Math.floor((r - 1) / first))), o = block(n + 1), F = Array.from({ length: n + 1 }, (_, k) => o + k), tip = r === rows;
      let B = F; if (!tip) { const p = block(n - 1); B = F.map((v, k) => (k === 0 || k === n ? v : p + k - 1)); }
      const a = fr[r - 1], b = bk[r - 1], pn = cols[r - 1];
      if (n === pn) for (let k = 0; k < n; k++) { const x = (k < n / 2) === (k % 2 === 0); Q(a[k], F[k], F[k + 1], a[k + 1], m0, x); Q(b[k + 1], B[k + 1], B[k], b[k], m0, x); }
      else for (let k = 0; k < pn; k++) { const c = 2 * k; T(a[k], F[c], F[c + 1], m0); T(a[k], F[c + 1], a[k + 1], m0); T(a[k + 1], F[c + 1], F[c + 2], m0); T(b[k], B[c + 1], B[c], m0); T(b[k + 1], B[c + 1], b[k], m0); T(b[k + 1], B[c + 2], B[c + 1], m0); }
      fr.push(F); bk.push(B); cols.push(n);
    }
    leaves[id] = { front: fr, back: bk, cols, rows, n: cols[rows], slit };
  }
  // Drop the unused vertices inside the germ ports.
  const keep = new Int32Array(nV).fill(-1); let n = 0; for (let v = 0; v < nV; v++) if (!orphan.has(v)) keep[v] = n++;
  const map = (x) => (typeof x === 'number' ? keep[x] : ArrayBuffer.isView(x) ? x.map((v) => keep[v]) : Array.isArray(x) ? x.map(map) : x);
  const triangles = Uint32Array.from(tri, (v) => keep[v]);
  const out = {
    f, G, M, nV: n, triangles, materials: Uint8Array.from(mat), skin: skinList.map(([i, j]) => [keep[at(i, j)], i, j]), soles: soles.map((s) => ({ rings: map(s.rings), centre: keep[s.centre] })),
    loop: map(loop), rear, front, shelter: map(sh), rowsOf, bed: map(bed), slitRow, nBed, rim: map(rim), wall: map(wall), nW, patch: patch.map((r) => Array.from(r, (v) => keep[v])), m,
    germs: germs.map((g) => ({ rows: map(g.rows), tip: keep[g.tip] })),
    leaves: Object.fromEntries(Object.entries(leaves).map(([k, l]) => [k, { ...l, front: map(l.front), back: map(l.back), slit: { ...l.slit, front: map(l.slit.front), back: map(l.slit.back) } }])),
    address: (i, j) => gridAddress(G, i, j),
  };
  cache.set(f, out); return out;
}
function portInterior(h, port, bed, M) { const o = []; for (let r = 1; r < port; r++) for (let k = 1; k < port; k++) o.push(bed[h.r0 + r][(h.k0 + k + M) % M]); return o; }

/** Independent-of-construction audit of the index buffer: edge fans, components, Euler number. */
export function auditTopology(nV, tri) {
  const edges = new Map(), parent = Int32Array.from({ length: nV }, (_, i) => i), find = (x) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
  let degenerate = 0;
  for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < 3; k++) { const a = tri[t + k], b = tri[t + ((k + 1) % 3)]; if (a === b) degenerate++; const key = a < b ? a * nV + b : b * nV + a, e = edges.get(key) ?? [0, 0]; e[a < b ? 0 : 1]++; edges.set(key, e); parent[find(a)] = find(b); }
  let boundary = 0, nonManifold = 0, misWound = 0; for (const [p, q] of edges.values()) { if (p + q === 1) boundary++; else if (p + q > 2) nonManifold++; else if (p !== 1) misWound++; }
  const used = new Set(tri), comps = new Set([...used].map(find)).size;
  return { vertices: nV, used: used.size, triangles: tri.length / 3, edges: edges.size, boundary, nonManifold, misWound, degenerate, components: comps, euler: used.size - edges.size + tri.length / 3 };
}
