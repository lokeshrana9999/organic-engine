// Bind: everything that is decided once per fixture + bind fields and then frozen while editing.
// Connectivity is chosen on the fixture's own default shape, so it never depends on the edit that happened to come first.
import { CoreError } from './errors.js';
import { add, at, cross, dist, dot, len, loopMetrics, mad, mul, sub, unit, smooth } from './math.js';
import { analyse, chain } from './topology.js';
import { arcFractions, evalPairs, matchLoops } from './correspondence.js';
import { columnPoint, measureRing, solveColumn } from './shape.js';
import { ringCentroids } from './parts.js';

const FILLET_RINGS = 12;
export const MAT = { panel: 1, dimple: 2, lid: 3, fillet: 10, wall: 11, transition: 12, tube: 20 };

/** Loop vertex indices, counter-clockwise, starting at the seam marker. */
const fromSeam = (part, name) => { const l = part.loops[name], k = l.vertexIds.indexOf(l.seamId); return [...l.vertexIds.slice(k), ...l.vertexIds.slice(0, k)].map((id) => part.ix.get(id)); };
/** Angle-weighted normals of selected vertices. */
export function vertexNormals(P, T, wanted, offset = 0) {
  const map = new Map(Array.from(wanted, (v, i) => [v, i])), N = Array.from(wanted, () => [0, 0, 0]);
  for (let t = 0; t < T.length; t += 3) for (let k = 0; k < 3; k++) { const i = map.get(T[t + k]); if (i === undefined) continue; const p = at(P, T[t + k] + offset), a = sub(at(P, T[t + ((k + 1) % 3)] + offset), p), b = sub(at(P, T[t + ((k + 2) % 3)] + offset), p), c = cross(a, b), l = len(c); if (l > 0) N[i] = mad(N[i], c, Math.atan2(l, dot(a, b)) / l); }
  return N.map(unit);
}
/** In-surface direction square to the loop, pointing downstream along the flow side. */
export function conormals(P, loop, normals, sign) {
  const n = loop.length; return loop.map((v, i) => { const p = at(P, v), a = at(P, loop[(i + n - 1) % n]), b = at(P, loop[(i + 1) % n]), la = dist(p, a), lb = dist(p, b), d = unit(add(mul(sub(p, a), lb / la), mul(sub(b, p), la / lb))); return mul(unit(cross(normals[i], d)), sign); });
}
/** Harmonic weight on the panel graph: 1 on the aperture, 0 on the perimeter, one shared value on the whole dimple. */
function panelWeights(panel, topo, aperture, perimeter, dimpleVerts) {
  const n = panel.ids.length, node = new Int32Array(n), fixed = [1, 0]; let count = 2; node.fill(-1); for (const v of aperture) node[v] = 0; for (const v of perimeter) node[v] = 1;
  if (dimpleVerts.length) { for (const v of dimpleVerts) node[v] = count; count++; } for (let v = 0; v < n; v++) if (node[v] < 0) node[v] = count++;
  const I = [], J = [], W = []; for (let e = 0; e < topo.nE; e++) { const a = node[topo.a[e]], b = node[topo.b[e]]; if (a === b) continue; const w = 1 / dist(at(panel.P, topo.a[e]), at(panel.P, topo.b[e])); I.push(a); J.push(b); W.push(w); }
  const mulA = (x, y) => { y.fill(0); for (let k = 0; k < I.length; k++) { const d = W[k] * (x[I[k]] - x[J[k]]); y[I[k]] += d; y[J[k]] -= d; } y[0] = y[1] = 0; };
  const diag = new Float64Array(count); for (let k = 0; k < I.length; k++) { diag[I[k]] += W[k]; diag[J[k]] += W[k]; }
  const x = new Float64Array(count); x[0] = fixed[0]; const r = new Float64Array(count), z = new Float64Array(count), p = new Float64Array(count), q = new Float64Array(count); mulA(x, r); let rz = 0, norm0 = 0;
  for (let i = 2; i < count; i++) { r[i] = -r[i]; z[i] = r[i] / diag[i]; p[i] = z[i]; rz += r[i] * z[i]; norm0 += r[i] * r[i]; } r[0] = r[1] = 0;
  let it = 0, norm = norm0; for (; it < 4 * count && norm > 1e-26 * norm0; it++) { mulA(p, q); let pq = 0; for (let i = 2; i < count; i++) pq += p[i] * q[i]; const a = rz / pq; norm = 0; let next = 0; for (let i = 2; i < count; i++) { x[i] += a * p[i]; r[i] -= a * q[i]; z[i] = r[i] / diag[i]; next += r[i] * z[i]; norm += r[i] * r[i]; } const b = next / rz; rz = next; for (let i = 2; i < count; i++) p[i] = z[i] + b * p[i]; }
  if (!(norm <= 1e-20 * norm0)) throw new CoreError('SOLVER', 'The panel weight solve did not converge.', { status: 'numerical_failure', expected: 1e-10, observed: Math.sqrt(norm / norm0) });
  return Float64Array.from(node, (k) => (k === 0 ? 1 : k === 1 ? 0 : smooth(x[k])));
}
/** Weights of a periodic cubic through a closed loop, at arc fraction f. Exactly one vertex when f is a vertex. */
function stencil(fr, f) {
  const n = fr.length; let k = 0; { let lo = 0, hi = n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (fr[m] <= f) lo = m; else hi = m; } k = lo; }
  const F = (i) => fr[((i % n) + n) % n] + Math.floor(i / n), a = F(k - 1), b = F(k), c = F(k + 1), d = F(k + 2), h = c - b, x = (f - b) / h, i = [k - 1, k, k + 1, k + 2].map((v) => ((v % n) + n) % n);
  if (x === 0) return { i, w: [0, 1, 0, 0] };
  const h0 = b - a, h2 = d - c, H10 = x * (1 - x) ** 2 * h, H11 = x * x * (x - 1) * h, H01 = x * x * (3 - 2 * x), H00 = 1 - H01;
  const m1 = [-h / (h0 * (h0 + h)), (h - h0) / (h0 * h), h0 / (h * (h0 + h))], m2 = [-h2 / (h * (h + h2)), (h2 - h) / (h * h2), h / (h2 * (h + h2))]; // three-point slopes
  return { i, w: [H10 * m1[0], H00 + H10 * m1[1] + H11 * m2[0], H01 + H10 * m1[2] + H11 * m2[1], H11 * m2[2]] };
}
const blend = (list, s) => { const o = [0, 0, 0]; for (let k = 0; k < 4; k++) if (s.w[k] !== 0) { const p = list[s.i[k]]; o[0] += s.w[k] * p[0]; o[1] += s.w[k] * p[1]; o[2] += s.w[k] * p[2]; } return o; };
/** Resolve the four end values of a column from the current loops. */
export const columnEnds = (c, L) => [blend(L.aP, c.sa), unit(blend(L.aT, c.sa)), blend(L.bP, c.sb), unit(blend(L.bT, c.sb)), blend(L.aB, c.sa)];

/** Which sample counts the rings take between the two loops. */
function transitionCounts(m, n) { const strips = m === n ? 0 : Math.max(1, Math.ceil(Math.abs(n - m) / (0.1 * Math.max(m, n)))); return Array.from({ length: strips + 1 }, (_, i) => Math.round(m + ((n - m) * i) / Math.max(1, strips))); }
/** Triangulate between two closed rings that both start at the seam; every edge of either ring is used exactly once. */
function zipper(up, down, pos) {
  const m = up.length, n = down.length, out = [], U = (i) => up[i % m], D = (j) => down[j % n];
  if (m === n) { for (let i = 0; i < m; i++) out.push([U(i), D(i), U(i + 1)], [U(i + 1), D(i), D(i + 1)]); return out; }
  // cheapest monotone path; the cost of a step is the badness of the triangle it adds
  const bad = (a, b, c) => { const p = pos(a), q = pos(b), r = pos(c), A = len(cross(sub(q, p), sub(r, p))); return ((dist(p, q) ** 2 + dist(q, r) ** 2 + dist(r, p) ** 2) / A) ** 2; };
  const W = n + 1, best = new Float64Array((m + 1) * W).fill(Infinity), from = new Uint8Array((m + 1) * W); best[0] = 0;
  for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) { if (Math.abs(i / m - j / n) > 0.12) continue; const k = i * W + j; if (i && best[k - W] < Infinity) { const c = best[k - W] + bad(U(i - 1), D(j), U(i)); if (c < best[k]) { best[k] = c; from[k] = 1; } } if (j && best[k - 1] < Infinity) { const c = best[k - 1] + bad(U(i), D(j - 1), D(j)); if (c < best[k]) { best[k] = c; from[k] = 2; } } }
  for (let i = m, j = n; i || j;) { if (from[i * W + j] === 1) { out.push([U(i - 1), D(j), U(i)]); i--; } else { out.push([U(i), D(j - 1), D(j)]); j--; } }
  return out.reverse();
}

/** Largest default fillet (0.5 mm steps) that every rest column accepts with some room to spare. */
export function restColumns(L, map) { const m = L.fa.length; return Array.from({ length: m }, (_, i) => ({ sa: stencil(L.fa, L.fa[i]), sb: stencil(L.fb, evalPairs(map, L.fa[i])) })); }
export function defaultRadius(L, map, length) {
  const cols = restColumns(L, map).map((c) => columnEnds(c, L)), gap = Math.min(...cols.map(([P, T, Q]) => dot(sub(Q, P), T)));
  const start = Math.max(1, Math.floor(2 * Math.min(0.31 * length, 0.95 * Math.max(gap, 0.12 * length))) / 2); for (let r = start; r >= 0.5; r -= 0.5) if (cols.every((c) => solveColumn(...c, r).ok)) return r; return start;
}

/** Loops, tangents and the rest measurement; shared by defaultRequest and bind. */
export function readRest(parts) {
  const { panel, tube } = parts, ap = fromSeam(panel, 'aperture'), mo = fromSeam(tube, 'mount'), aP = ap.map((v) => at(panel.P, v)), aN = vertexNormals(panel.P, panel.T, ap), bP = mo.map((v) => at(tube.P, v));
  const aT = conormals(panel.P, ap, aN, 1), bT = conormals(tube.P, mo, vertexNormals(tube.P, tube.T, mo), 1);
  // the conormal must run from the sheet into the opening, and from the mount ring down the tube
  const inward = sub(loopMetrics(aP).centroid, aP[0]); if (dot(aT[0], inward) < 0) aT.forEach((t, i) => { aT[i] = mul(t, -1); });
  if (dot(bT[0], tube.incoming.axis) < 0) bT.forEach((t, i) => { bT[i] = mul(t, -1); });
  const ring = measureRing(bP, panel.frame); ring.points = bP;
  return { ap, mo, L: { aP, bP, aT, bT, aB: aN.map((n) => mul(n, -1)), fa: arcFractions(aP).fractions, fb: arcFractions(bP).fractions }, ring };
}

export function bind(parts, request, defaults) {
  const { panel, tube } = parts, rest = parts.rest ?? readRest(parts), { ap, mo, L, ring } = rest, np = panel.ids.length, nt = tube.ids.length, m = ap.length, n = mo.length;
  const match = matchLoops(L.aP, L.bP, panel.frame, request.correspondence), phi = (t) => evalPairs(match.pairs, t), inv = (b) => evalPairs(match.pairs, b, 1);
  if (!match.monotonic) throw new CoreError('SOLVER', 'No strictly increasing correspondence was found.', { status: 'numerical_failure' });

  // ---- rings
  const testCols = restColumns(L, match.pairs).map((c) => solveColumn(...columnEnds(c, L), defaults.adapterRadius)), bad = testCols.findIndex((c) => !c.ok);
  if (bad >= 0) throw new CoreError(testCols[bad].code, `The supplied parts cannot be joined in their rest position: ${testCols[bad].what} is ${testCols[bad].observed}.`, { status: 'infeasible', expected: testCols[bad].expected, observed: testCols[bad].observed, witnessIds: [panel.ids[ap[bad]]] });
  const edge = arcFractions(L.bP).length / n, wallLength = testCols.reduce((s, c) => s + c.l, 0) / m, counts = transitionCounts(m, n), strips = counts.length - 1, wallRings = Math.max(strips + 3, 6, Math.min(16, Math.round(wallLength / (1.2 * edge))));
  const firstStrip = strips ? Math.max(1, Math.round(wallRings / 3 - strips / 2)) : wallRings; // centred on the inflection of the wall, where it is flattest
  const at01 = (list, x) => { const N = list.length, i = Math.floor(x * N), a = list[i % N] + Math.floor(i / N), b = list[(i + 1) % N] + Math.floor((i + 1) / N); return a + (b - a) * (x * N - i); };
  const tA = L.fa, tB = L.fb.map((b, j) => (j === 0 ? 0 : inv(b)));
  const columns = [], V = []; // V: { zone, x, col }
  const addColumn = (t, b) => { columns.push({ t, b, sa: stencil(L.fa, t), sb: stencil(L.fb, b) }); return columns.length - 1; };
  const colA = tA.map((t, i) => addColumn(t, i === 0 ? 0 : phi(t))), colB = m === n && match.selected === 'arc' && tB.every((t, j) => Math.abs(t - tA[j]) < 1e-12) ? colA : tB.map((t, j) => addColumn(t, L.fb[j]));
  const base = np + nt, rings = [{ indices: ap.slice(), cols: colA, zone: 0, x: 0, count: m, kind: 'fillet' }];
  const newRing = (cols, zone, x, kind) => { const indices = cols.map((col) => { V.push({ zone, x, col }); return base + V.length - 1; }); rings.push({ indices, cols, zone, x, count: cols.length, kind }); };
  for (let k = 1; k <= FILLET_RINGS; k++) newRing(colA, 0, k / FILLET_RINGS, 'fillet');
  for (let j = 1; j <= wallRings; j++) {
    const s = j - firstStrip, x = j / wallRings, kind = strips && s >= 0 && s <= strips ? 'transition' : 'wall';
    const cols = s <= 0 ? colA : s >= strips ? colB : Array.from({ length: counts[s] }, (_, k) => { const w = s / strips, q = k / counts[s], t = k === 0 ? 0 : at01(tA, q) * (1 - w) + at01(tB, q) * w; return addColumn(t, k === 0 ? 0 : phi(t)); });
    if (j === wallRings) rings.push({ indices: mo.map((v) => v + np), cols: colB, zone: 1, x: 1, count: n, kind: 'wall' }); else newRing(cols, 1, x, kind);
  }
  // equal counts matched by a warped map: hand over between the two column sets without changing the count
  if (!strips && colA !== colB) { const L0 = rings.length - 1; for (let r = FILLET_RINGS + 1; r < L0; r++) { const w = (r - FILLET_RINGS) / (L0 - FILLET_RINGS), cols = colA.map((_, k) => { const t = k === 0 ? 0 : tA[k] * (1 - w) + tB[k] * w; return addColumn(t, k === 0 ? 0 : phi(t)); }); rings[r].cols = cols; rings[r].indices.forEach((i, k) => { V[i - base].col = cols[k]; }); } }

  // ---- positions of the bind shape, needed to choose diagonals
  const solved = columns.map((c) => solveColumn(...columnEnds(c, L), defaults.adapterRadius)), odd = solved.find((c) => !c.ok); if (odd) throw new CoreError(odd.code, `The supplied parts cannot be joined in their rest position: ${odd.what} is ${odd.observed}.`, { status: 'infeasible', expected: odd.expected, observed: odd.observed });
  const posOf = (i) => (i < np ? at(panel.P, i) : i < base ? at(tube.P, i - np) : columnPoint(solved[V[i - base].col], V[i - base].zone, V[i - base].x));
  const T = [], mats = []; panel.T.forEach((v) => T.push(v)); panel.mats.forEach((x) => mats.push(x)); tube.T.forEach((v) => T.push(v + np)); tube.mats.forEach((x) => mats.push(x));
  for (let r = 0; r + 1 < rings.length; r++) { const mat = r < FILLET_RINGS ? MAT.fillet : rings[r].count !== rings[r + 1].count ? MAT.transition : MAT.wall; for (const t of zipper(rings[r].indices, rings[r + 1].indices, posOf)) { T.push(...t); mats.push(mat); } }

  // ---- IDs: originals untouched, new ones above both ranges
  let idMap = null, tubeIds = Array.from(tube.ids); const panelSet = new Set(panel.ids);
  if (tubeIds.some((id) => panelSet.has(id))) { let next = [...panel.ids, ...tubeIds].reduce((a, b) => Math.max(a, b), 0) + 1; idMap = tubeIds.map((id) => ['tube', id, next++]); tubeIds = idMap.map((r) => r[2]); }
  const ids = [...panel.ids, ...tubeIds]; let nextId = ids.reduce((a, b) => Math.max(a, b), 0) + 1; for (let i = 0; i < V.length; i++) ids.push(nextId++);
  const adapterParent = V.map((v, i) => [ids[base + i], v.zone === 0 ? Math.round(v.x * FILLET_RINGS) : FILLET_RINGS + Math.round(v.x * wallRings), columns[v.col].t]);

  // ---- panel field
  const A0 = panel.topology, perimeter = panel.loops.perimeter.vertexIds.map((id) => panel.ix.get(id)), dimpleTris = []; if (panel.dimple) panel.mats.forEach((x, t) => { if (x === panel.dimple.materialId) dimpleTris.push(t); });
  const dimpleVerts = [...new Set(dimpleTris.flatMap((t) => [panel.T[3 * t], panel.T[3 * t + 1], panel.T[3 * t + 2]]))], pw = panelWeights(panel, A0.topo, ap, perimeter, dimpleVerts);

  // ---- vertex programme: how each output vertex is computed
  const panelV = { rest: Array.from(panel.P), w: Array.from(pw), out: Array.from({ length: np }, (_, i) => i) }, tubeV = { rest: Array.from(tube.P), s: Array.from(tube.stations), out: Array.from({ length: nt }, (_, i) => np + i) }, generated = [];
  let finalT = T, finalMats = mats; const baseCount = base + V.length;
  const baseTopo = analyse(Uint32Array.from(T), baseCount);
  if (request.sampling === 2) {
    // every triangle splits 1 -> 4. Adapter midpoints are evaluated on the adapter itself, sheet midpoints on a curved patch through the source normals.
    const topo = baseTopo.topo, nP = vertexNormals(panel.P, panel.T, Array.from({ length: np }, (_, i) => i)), nT = vertexNormals(tube.P, tube.T, Array.from({ length: nt }, (_, i) => i)), mid = new Uint32Array(topo.nE);
    const info = new Map(); rings.forEach((r, k) => r.indices.forEach((v, i) => info.set(v, { zone: r.zone, x: r.x, ring: k, t: columns[r.cols[i]].t, b: columns[r.cols[i]].b })));
    const curved = (P, N, a, b) => { const p = at(P, a), q = at(P, b), d = sub(q, p); return mad(mad(mul(add(p, q), 0.5), N[a], dot(d, N[a]) / 8), N[b], -dot(d, N[b]) / 8); }, half = (a, b) => { const q = b - a > 0.5 ? b - 1 : a - b > 0.5 ? b + 1 : b, h = (a + q) / 2; return h < 0 ? h + 1 : h >= 1 ? h - 1 : h; };
    let next = baseCount; const colCache = new Map();
    for (let e = 0; e < topo.nE; e++) {
      const a = topo.a[e], b = topo.b[e], f = topo.faces[e], fm = f.map((t) => mats[t]), out = next++; mid[e] = out; ids.push(nextId++); generated.push([ids[out], ids[a], ids[b]]);
      if (fm.some((x) => x >= 10 && x < 20)) { const p = info.get(a), q = info.get(b), zone = p.zone === q.zone ? p.zone : p.zone === 0 && p.x === 1 ? 1 : q.zone === 0 && q.x === 1 ? 1 : 0, xOf = (v) => (v.zone === zone ? v.x : 0), t = half(p.t, q.t), s = half(p.b, q.b), key = `${t},${s}`; if (!colCache.has(key)) colCache.set(key, addColumn(t, s)); V.push({ zone, x: (xOf(p) + xOf(q)) / 2, col: colCache.get(key), out }); }
      else if (a < np) { const flat = f.length === 1 || fm[0] !== fm[1], p = flat ? mul(add(at(panel.P, a), at(panel.P, b)), 0.5) : curved(panel.P, nP, a, b); panelV.rest.push(...p); panelV.w.push((pw[a] + pw[b]) / 2); panelV.out.push(out); }
      else { const p = f.length === 1 ? mul(add(at(tube.P, a - np), at(tube.P, b - np)), 0.5) : curved(tube.P, nT, a - np, b - np); tubeV.rest.push(...p); tubeV.s.push((tube.stations[a - np] + tube.stations[b - np]) / 2); tubeV.out.push(out); }
    }
    finalT = []; finalMats = []; for (let t = 0; t < mats.length; t++) { const [a, b, c] = [T[3 * t], T[3 * t + 1], T[3 * t + 2]], x = mid[topo.triEdge[3 * t]], y = mid[topo.triEdge[3 * t + 1]], z = mid[topo.triEdge[3 * t + 2]]; finalT.push(a, x, z, x, b, y, z, y, c, x, y, z); finalMats.push(mats[t], mats[t], mats[t], mats[t]); }
  }
  V.forEach((v, i) => { v.out ??= base + i; });

  const triangles = Uint32Array.from(finalT), vertexIds = Uint32Array.from(ids), materialIds = Uint32Array.from(finalMats), topology = request.sampling === 2 ? analyse(triangles, ids.length) : baseTopo;
  const B = { parts, rest, defaults, match, m, n, np, nt, frame: panel.frame, columns, V, rings, filletRings: FILLET_RINGS, panelV, tubeV, triangles, vertexIds, materialIds, topology, counts, idMap, generated, adapterParent, dimpleVerts, L, count: ids.length, sampling: request.sampling, idToIndex: new Map(ids.map((id, i) => [id, i])) };
  B.tubeRings = ringCentroids(tube).map((r) => ({ station: r.station, vertices: r.vertices.map((v) => v + np) })); B.ring = ring;
  describe(B, baseTopo, tubeIds); return B;
}

/** Boundary names, edge classes, extraordinary vertices, held sets: index lists the validator re-uses on every edit. */
function describe(B, baseTopo, tubeIds) {
  const { topology: A, materialIds: mats, vertexIds: ids } = B, topo = A.topo, isA = (x) => x >= 10 && x < 20, joint = { aperture: [], mount: [] }, open = [], other = []; // edges
  for (let e = 0; e < topo.nE; e++) { const f = topo.faces[e]; if (f.length !== 2) continue; const a = mats[f[0]], b = mats[f[1]], ada = isA(a), adb = isA(b); if (ada !== adb) (Math.max(a, b) === MAT.tube ? joint.mount : joint.aperture).push(e); else if (a === MAT.fillet && b === MAT.fillet || a === MAT.dimple || b === MAT.dimple) other.push(e); else open.push(e); }
  // ordered joint loops, run the way the panel (aperture) or adapter (mount) faces them
  const loopOf = (edges, want) => { const d = edges.map((e) => { const i = topo.faces[e].findIndex((t) => want(mats[t])); return topo.dirs[e][i] === 1 ? [topo.a[e], topo.b[e]] : [topo.b[e], topo.a[e]]; }), { loops } = chain(d); return loops[0]; };
  B.edges = { aperture: joint.aperture, mount: joint.mount, plain: open, declared: other };
  B.loops = { aperture: loopOf(joint.aperture, (x) => x < 10), mount: loopOf(joint.mount, (x) => x >= 10 && x < 20) };
  const perimeterIds = new Set(B.parts.panel.loops.perimeter.vertexIds), outletIds = new Set(B.parts.tube.loops.outlet.vertexIds.map((id) => (B.idMap ? tubeIds[B.parts.tube.ix.get(id)] : id)));
  B.boundaryNames = A.loops.map((l) => { const s = new Set(l.map((v) => ids[v])), all = (w) => [...w].every((id) => s.has(id)); return all(perimeterIds) ? 'perimeter' : all(outletIds) ? 'outlet' : 'unexpected'; });
  for (const name of ['perimeter', 'outlet']) { const i = B.boundaryNames.indexOf(name); B.loops[name] = i < 0 ? [] : A.loops[i]; }
  if (B.dimpleVerts.length) { const d = []; for (let e = 0; e < topo.nE; e++) { const f = topo.faces[e], mine = f.findIndex((t) => mats[t] === MAT.dimple); if (mine < 0 || f.every((t) => mats[t] === MAT.dimple)) continue; d.push(topo.dirs[e][mine] === 1 ? [topo.a[e], topo.b[e]] : [topo.b[e], topo.a[e]]); } const rim = chain(d), tris = []; mats.forEach((x, t) => { if (x === MAT.dimple) tris.push(t); }); const vs = new Set(tris.flatMap((t) => [B.triangles[3 * t], B.triangles[3 * t + 1], B.triangles[3 * t + 2]])), es = new Set(tris.flatMap((t) => [topo.triEdge[3 * t], topo.triEdge[3 * t + 1], topo.triEdge[3 * t + 2]])); B.dimple = { rim: rim.loops, vertices: [...vs], blind: rim.loops.length === 1 && vs.size - es.size + tris.length === 1 && [...es].every((e) => topo.faces[e].length === 2) }; } else B.dimple = null;
  // irregular vertices of the adapter, counted on the unrefined mesh; refinement adds only regular ones
  const val = new Uint16Array(B.count), only = new Uint8Array(B.count).fill(1), bt = baseTopo.topo; for (let e = 0; e < bt.nE; e++) { val[bt.a[e]]++; val[bt.b[e]]++; }
  for (const v of [...B.rings[0].indices, ...B.rings[B.rings.length - 1].indices]) only[v] = 0; B.extraordinary = [];
  B.rings.forEach((r, k) => { r.indices.forEach((v, i) => { if (only[v] && val[v] !== 6) B.extraordinary.push({ index: v, id: ids[v], valence: val[v], ring: k, col: r.cols[i], x: r.x, zone: r.zone }); }); });
  // edge flow: column polylines above and below the transition
  const groups = []; for (const r of B.rings) { const g = groups[groups.length - 1]; if (g && g[0].count === r.count) g.push(r); else groups.push([r]); } B.columnLines = groups.filter((g) => g.length > 1).flatMap((g) => g[0].indices.map((_, i) => g.map((r) => r.indices[i])));
  let h = 2166136261; for (const list of [B.triangles, ids, mats]) for (const x of list) { h ^= x & 0xffff; h = Math.imul(h, 16777619); h ^= x >>> 16; h = Math.imul(h, 16777619); } B.connectivityKey = (h >>> 0).toString(16).padStart(8, '0');
  B.triZone = { fillet: [], lining: [] }; mats.forEach((x, t) => { if (x === MAT.fillet) B.triZone.fillet.push(t); if (x >= 10) B.triZone.lining.push(t); });
}
