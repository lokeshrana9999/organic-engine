import { D, canonicalAnchor } from './anchors.js';
import { uniformConnectivity, uniformTemplate, evaluateRest } from './uniform.js';
import { CoreError } from './status.js';

// Frozen support mesh: a uniform sampling of the rest surface whose cells unfold rigidly across shared edges.
// Each cell has a local 2D frame (corner 0 at the origin, corner 1 on +x, counter-clockwise). Distances are measured
// by carrying a source (point, segment or arc) from cell to cell through those edges, so they follow the surface
// and can never jump a gap or an open border.

const POINT = 0, SEGMENT = 1, ARC = 2;
const STRIDE = 12; // kind, ax, ay, bx, by, cx, cy, rho, mx, my, cosHalf, sagitta

export function createSupport(surface, level) {
  const topo = surface.topology;
  const con = uniformConnectivity(topo, level), { rest, degenerate } = evaluateRest(surface, con);
  if (degenerate.length) throw new CoreError('numerical-failure', 'degenerate-tangent', `${degenerate.length} support point(s) have no tangent plane`, 'support', degenerate.slice(0, 20).map((v) => ({ anchorId: con.anchorId[v] })));
  const I = con.indices, nF = con.faceId.length, cells = 4 ** level, n = 1 << level, step = D / n;
  const O = new Float64Array(3 * nF), X = new Float64Array(3 * nF), Y = new Float64Array(3 * nF), L2 = new Float64Array(6 * nF);
  let maxEdge = 0;
  for (let f = 0; f < nF; f++) {
    const a = 3 * I[3 * f], b = 3 * I[3 * f + 1], c = 3 * I[3 * f + 2], o = 3 * f;
    let ux = rest[b] - rest[a], uy = rest[b + 1] - rest[a + 1], uz = rest[b + 2] - rest[a + 2];
    const vx = rest[c] - rest[a], vy = rest[c + 1] - rest[a + 1], vz = rest[c + 2] - rest[a + 2];
    const lu = Math.hypot(ux, uy, uz); ux /= lu; uy /= lu; uz /= lu;
    const x2 = vx * ux + vy * uy + vz * uz;
    let wx = vx - x2 * ux, wy = vy - x2 * uy, wz = vz - x2 * uz;
    const y2 = Math.hypot(wx, wy, wz); wx /= y2; wy /= y2; wz /= y2;
    if (!(lu > 0) || !(y2 > 1e-9 * lu)) throw new CoreError('numerical-failure', 'degenerate-support', `support cell ${f} has no area`, 'support', [{ face: con.faceRoot[f] }]);
    for (let k = 0; k < 3; k++) O[o + k] = rest[a + k];
    X[o] = ux; X[o + 1] = uy; X[o + 2] = uz; Y[o] = wx; Y[o + 1] = wy; Y[o + 2] = wz;
    L2[6 * f + 2] = lu; L2[6 * f + 4] = x2; L2[6 * f + 5] = y2;
    maxEdge = Math.max(maxEdge, lu, Math.hypot(x2, y2), Math.hypot(x2 - lu, y2));
  }
  // neighbours and the rigid map from each cell's frame into its neighbour's
  const adj = new Int32Array(3 * nF).fill(-1), adjEdge = new Int8Array(3 * nF), M = new Float64Array(12 * nF), seen = new Map(), nV = con.anchorId.length;
  for (let f = 0; f < nF; f++) for (let e = 0; e < 3; e++) {
    const a = I[3 * f + e], b = I[3 * f + ((e + 1) % 3)], key = a < b ? a * nV + b : b * nV + a, h = seen.get(key);
    if (h === undefined) seen.set(key, 3 * f + e);
    else { const g = (h / 3) | 0; adj[3 * f + e] = g; adjEdge[3 * f + e] = h - 3 * g; adj[h] = f; adjEdge[h] = e; seen.delete(key); }
  }
  for (let f = 0; f < nF; f++) for (let e = 0; e < 3; e++) {
    const g = adj[3 * f + e]; if (g < 0) continue;
    const ge = adjEdge[3 * f + e], a = 6 * f + 2 * e, b = 6 * f + 2 * ((e + 1) % 3), p = 6 * g + 2 * ((ge + 1) % 3), q = 6 * g + 2 * ge, m = 4 * (3 * f + e);
    const dx = L2[b] - L2[a], dy = L2[b + 1] - L2[a + 1], ex = L2[q] - L2[p], ey = L2[q + 1] - L2[p + 1], l = Math.hypot(dx, dy) * Math.hypot(ex, ey);
    const c = (dx * ex + dy * ey) / l, s = (dx * ey - dy * ex) / l;
    M[m] = c; M[m + 1] = s; M[m + 2] = L2[p] - (c * L2[a] - s * L2[a + 1]); M[m + 3] = L2[p + 1] - (s * L2[a] + c * L2[a + 1]);
  }
  // cell lookup from grid position
  const tpl = uniformTemplate(level), table = new Int32Array(2 * n * n).fill(-1);
  for (let k = 0; k < cells; k++) {
    let i = Infinity, j = Infinity, si = 0;
    for (let c = 0; c < 3; c++) { const x = tpl.bary[9 * k + 3 * c + 1] / step, y = tpl.bary[9 * k + 3 * c + 2] / step; i = Math.min(i, x); j = Math.min(j, y); si += x + y; }
    table[2 * (i * n + j) + (si - 3 * (i + j) === 2 ? 0 : 1)] = k;
  }
  // protected coarse edges as cell sides
  const protectedSides = [], vertProtected = new Uint8Array(topo.nV);
  for (let e = 0; e < topo.nE; e++) if (topo.edgeProtected[e]) vertProtected[topo.edgeV[2 * e]] = vertProtected[topo.edgeV[2 * e + 1]] = 1;
  for (let f = 0; f < nF; f++) for (let e = 0; e < 3; e++) for (let k = 0; k < 3; k++) {
    if (con.cornerBary[9 * f + 3 * e + k] !== 0 || con.cornerBary[9 * f + 3 * ((e + 1) % 3) + k] !== 0) continue;
    const id = topo.edgeOf[3 * con.faceRoot[f] + ((k + 1) % 3)];
    if (topo.edgeProtected[id] && topo.edgeFace[id] === con.faceRoot[f]) protectedSides.push([f, e]);
  }

  const support = {
    kind: 'clay-support', level, surface, topology: topo, nF, cellsPerRoot: cells, maxEdge, O, X, Y, L2, adj, adjEdge, M,
    indices: I, positions: rest, faceComponent: con.faceComponent, protectedSides, vertProtected, cache: new Map(), stamp: new Int32Array(nF), clock: 0,
    // b1, b2 are weights in units of 1/D; may be fractional
    cellAt(face, b1, b2) {
      let i = Math.floor(b1 / step), j = Math.floor(b2 / step);
      if (i + j >= n) { if (i > 0) i--; else j--; if (i + j >= n) { if (j > 0) j--; else i--; } }
      const up = b1 - i * step + (b2 - j * step) <= step;
      return face * cells + table[2 * (i * n + j) + (up || i + j === n - 1 ? 0 : 1)];
    },
    cellCorners(cell) { const k = 9 * (cell % cells); return tpl.bary.subarray(k, k + 9); },
    // local coordinates of a float-barycentric point: linear inside its cell
    locate(face, bary) {
      const s = bary[0] + bary[1] + bary[2], b1 = Math.max(0, bary[1] / s) * D, b2 = Math.max(0, bary[2] / s) * D, cell = support.cellAt(face, b1, b2), k = 9 * (cell - face * cells);
      const T = tpl.bary, x0 = T[k + 1], y0 = T[k + 2], ax = T[k + 4] - x0, ay = T[k + 5] - y0, bx = T[k + 7] - x0, by = T[k + 8] - y0, det = ax * by - ay * bx;
      const u = ((b1 - x0) * by - (b2 - y0) * bx) / det, v = (ax * (b2 - y0) - ay * (b1 - x0)) / det, l = 6 * cell;
      return { cell, x: u * L2[l + 2] + v * L2[l + 4], y: v * L2[l + 5] };
    },
    toAnchor(cell, x, y) {
      const l = 6 * cell, v = y / L2[l + 5], u = (x - v * L2[l + 4]) / L2[l + 2], face = Math.floor(cell / cells), k = 9 * (cell - face * cells), T = tpl.bary, w = 1 - u - v;
      return { face, bary: [0, 1, 2].map((c) => (w * T[k + c] + u * T[k + 3 + c] + v * T[k + 6 + c]) / D) };
    },
    toLocal(cell, S, o) { const c = 3 * cell, dx = S[o] - O[c], dy = S[o + 1] - O[c + 1], dz = S[o + 2] - O[c + 2]; return [dx * X[c] + dy * X[c + 1] + dz * X[c + 2], dx * Y[c] + dy * Y[c + 1] + dz * Y[c + 2]]; },
    toPoint(cell, x, y) { const o = 3 * cell; return [0, 1, 2].map((c) => O[o + c] + x * X[o + c] + y * Y[o + c]); },
  };
  return support;
}

// ---- sources -------------------------------------------------------------------------------------------------------

export const pointSource = (x, y) => [POINT, x, y, x, y, 0, 0, 0, 0, 0, 0, 0];
export const segmentSource = (ax, ay, bx, by) => (Math.hypot(bx - ax, by - ay) > 0 ? [SEGMENT, ax, ay, bx, by, 0, 0, 0, 0, 0, 0, 0] : pointSource(ax, ay));
export function arcSource(ax, ay, bx, by, cx, cy, rho, half, mx, my) {
  return [ARC, ax, ay, bx, by, cx, cy, rho, mx, my, Math.cos(half), rho * (1 - Math.cos(half))];
}

const hit = { d: 0, x: 0, y: 0 }; // distance and nearest source point of the last query
function sourceDistance(A, i, px, py) {
  const kind = A[i], ax = A[i + 1], ay = A[i + 2];
  let x = ax, y = ay;
  if (kind === SEGMENT) {
    const dx = A[i + 3] - ax, dy = A[i + 4] - ay;
    let t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    x = ax + t * dx; y = ay + t * dy;
  } else if (kind === ARC) {
    const vx = px - A[i + 5], vy = py - A[i + 6], l = Math.sqrt(vx * vx + vy * vy), rho = A[i + 7];
    if (vx * A[i + 8] + vy * A[i + 9] >= l * A[i + 10] && l > 0) { x = A[i + 5] + (vx / l) * rho; y = A[i + 6] + (vy / l) * rho; }
    else if ((px - ax) ** 2 + (py - ay) ** 2 > (px - A[i + 3]) ** 2 + (py - A[i + 4]) ** 2) { x = A[i + 3]; y = A[i + 4]; }
  }
  hit.x = x; hit.y = y;
  return Math.sqrt((px - x) * (px - x) + (py - y) * (py - y));
}

function pointSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  let t = l > 0 ? ((px - ax) * dx + (py - ay) * dy) / l : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - ax - t * dx, ey = py - ay - t * dy;
  return Math.sqrt(ex * ex + ey * ey);
}
// Lower bound of the distance between a source and a segment; arcs are bounded by their chord minus the sagitta.
function sourceToSegment(A, i, px, py, qx, qy) {
  const ax = A[i + 1], ay = A[i + 2], bx = A[i + 3], by = A[i + 4];
  let d = Math.min(pointSegment(ax, ay, px, py, qx, qy), pointSegment(px, py, ax, ay, bx, by), pointSegment(qx, qy, ax, ay, bx, by));
  if (A[i] !== POINT) {
    d = Math.min(d, pointSegment(bx, by, px, py, qx, qy));
    const s1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax), s2 = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
    const s3 = (qx - px) * (ay - py) - (qy - py) * (ax - px), s4 = (qx - px) * (by - py) - (qy - py) * (bx - px);
    if (s1 * s2 < 0 && s3 * s4 < 0) d = 0;
    if (A[i] === ARC) d = Math.max(0, d - A[i + 11]);
  }
  return d;
}

function moveSource(A, i, B, j, M, m) {
  const c = M[m], s = M[m + 1], tx = M[m + 2], ty = M[m + 3];
  B[j] = A[i]; B[j + 7] = A[i + 7]; B[j + 10] = A[i + 10]; B[j + 11] = A[i + 11];
  for (let k = 1; k < 7; k += 2) { const x = A[i + k], y = A[i + k + 1]; B[j + k] = c * x - s * y + tx; B[j + k + 1] = s * x + c * y + ty; }
  B[j + 8] = c * A[i + 8] - s * A[i + 9]; B[j + 9] = s * A[i + 8] + c * A[i + 9];
}

// Rigid map from `cell` to the cell reached after walking `length` from (x, y) along (ux, uy), as [cell, c, s, tx, ty].
// Null when the line runs off a border.
const strip = [0, 1, 0, 0, 0];
function walkStrip(support, cell, x, y, ux, uy, length) {
  const { L2, adj, adjEdge, M } = support, x0 = x, y0 = y;
  let left = length, from = -1, c = 1, s = 0;
  for (let guard = 0; guard < 4096; guard++) {
    let t = Infinity, k = -1;
    for (let e = 0; e < 3; e++) {
      if (e === from) continue;
      const a = 6 * cell + 2 * e, b = 6 * cell + 2 * ((e + 1) % 3), ex = L2[b] - L2[a], ey = L2[b + 1] - L2[a + 1], out = ux * ey - uy * ex;
      if (!(out > 0)) continue;
      const te = Math.max(0, ((L2[a] - x) * ey - (L2[a + 1] - y) * ex) / out);
      if (te < t) { t = te; k = e; }
    }
    if (k < 0) return null;
    if (t >= left) {
      const x1 = x + left * ux, y1 = y + left * uy, d0 = c * ux + s * uy, d1 = c * uy - s * ux; // d: the heading in the start frame
      const sx = x0 + length * d0, sy = y0 + length * d1;
      strip[0] = cell; strip[1] = c; strip[2] = s; strip[3] = x1 - (c * sx - s * sy); strip[4] = y1 - (s * sx + c * sy);
      return strip;
    }
    const x1 = x + t * ux, y1 = y + t * uy, h = 3 * cell + k, g = adj[h];
    if (g < 0) return null;
    const m = 4 * h, mc = M[m], ms = M[m + 1];
    left -= t;
    x = mc * x1 - ms * y1 + M[m + 2]; y = ms * x1 + mc * y1 + M[m + 3];
    let q = mc * ux - ms * uy; uy = ms * ux + mc * uy; ux = q;
    q = mc * c - ms * s; s = ms * c + mc * s; c = q;
    from = adjEdge[h]; cell = g;
  }
  return null;
}

/**
 * Geodesic distance to a set of sources, out to `reach`. sources: [{cell, src}] with src in the cell's frame.
 * Per source, cells are unfolded best-first and placed once; each placed cell stores the source in its own frame.
 *
 * Best-first unfolding alone is not a geodesic on doubly curved clay: the straight line from a cell to the source may
 * leave the strip of cells it was unfolded through, and then reads short. So each placement is re-aimed: walk the
 * straight line from the cell towards the source, and take the source's position from the strip actually crossed.
 */
export function unfoldSources(support, sources, reach) {
  const { nF, adj, adjEdge, M, L2, stamp } = support;
  const head = new Int32Array(nF).fill(-1), bound = new Float64Array(nF).fill(Infinity);
  let cap = 256, n = 0, data = new Float64Array(cap * STRIDE), next = new Int32Array(cap), low = new Float64Array(cap);
  const cells = [], entryOf = support.entryOf ?? (support.entryOf = new Int32Array(nF));
  const scratch = new Float64Array(STRIDE), back = new Float64Array(4);
  const aim = (e, cell) => {
    const l = 6 * cell, x = (L2[l + 2] + L2[l + 4]) / 3, y = L2[l + 5] / 3, j = e * STRIDE;
    for (let round = 0; round < 3; round++) {
      const d = sourceDistance(data, j, x, y);
      if (!(d > 0)) return;
      const w = walkStrip(support, cell, x, y, (hit.x - x) / d, (hit.y - y) / d, d);
      if (w === null || stamp[w[0]] !== support.clock || w[0] === cell) return;
      // inverse of the strip map brings the source from the far cell's frame back into this one
      const c = w[1], s = w[2];
      back[0] = c; back[1] = -s; back[2] = -(c * w[3] + s * w[4]); back[3] = s * w[3] - c * w[4];
      const px = hit.x, py = hit.y;
      moveSource(data, entryOf[w[0]] * STRIDE, scratch, 0, back, 0);
      data.set(scratch, j);
      sourceDistance(data, j, x, y);
      if (Math.abs(hit.x - px) + Math.abs(hit.y - py) < 1e-9 * support.maxEdge) return;
    }
  };
  const hd = [], hc = [], hp = [], he = []; // heap: bound, cell, parent entry, half edge crossed
  const push = (d, c, p, e) => {
    let i = hd.length; hd.push(d); hc.push(c); hp.push(p); he.push(e);
    while (i > 0) { const q = (i - 1) >> 1; if (hd[q] <= d) break; hd[i] = hd[q]; hc[i] = hc[q]; hp[i] = hp[q]; he[i] = he[q]; i = q; }
    hd[i] = d; hc[i] = c; hp[i] = p; he[i] = e;
  };
  const pop = () => {
    const d = hd.pop(), c = hc.pop(), p = hp.pop(), e = he.pop(), m = hd.length;
    if (!m) return;
    let i = 0;
    for (;;) { let k = 2 * i + 1; if (k >= m) break; if (k + 1 < m && hd[k + 1] < hd[k]) k++; if (hd[k] >= d) break; hd[i] = hd[k]; hc[i] = hc[k]; hp[i] = hp[k]; he[i] = he[k]; i = k; }
    hd[i] = d; hc[i] = c; hp[i] = p; he[i] = e;
  };
  const expand = (entry, cell, from) => {
    const j = entry * STRIDE;
    let lo = from < 0 ? 0 : Infinity;
    for (let e = 0; e < 3; e++) {
      const a = 6 * cell + 2 * e, b = 6 * cell + 2 * ((e + 1) % 3), d = sourceToSegment(data, j, L2[a], L2[a + 1], L2[b], L2[b + 1]);
      if (d < lo) lo = d;
      const g = adj[3 * cell + e];
      if (g >= 0 && d <= reach && stamp[g] !== support.clock) push(d, g, entry, 3 * cell + e);
    }
    low[entry] = lo;
    if (bound[cell] === Infinity) cells.push(cell);
    if (lo < bound[cell]) bound[cell] = lo;
    next[entry] = head[cell]; head[cell] = entry;
  };
  const alloc = () => {
    if (n === cap) { cap *= 2; const a = new Float64Array(cap * STRIDE); a.set(data); data = a; const b = new Int32Array(cap); b.set(next); next = b; const c = new Float64Array(cap); c.set(low); low = c; }
    return n++;
  };
  for (const { cell, src } of sources) {
    support.clock++;
    stamp[cell] = support.clock;
    const e0 = alloc(); data.set(src, e0 * STRIDE); entryOf[cell] = e0;
    expand(e0, cell, -1);
    while (hd.length) {
      const g = hc[0], p = hp[0], h = he[0]; pop();
      if (stamp[g] === support.clock) continue;
      stamp[g] = support.clock;
      const e = alloc(); moveSource(data, p * STRIDE, data, e * STRIDE, M, 4 * h);
      aim(e, g); entryOf[g] = e;
      expand(e, g, adjEdge[h]);
    }
  }
  // A source can be dropped from a cell when some other source is nearer at every point of that cell.
  for (const cell of cells) {
    let up = Infinity;
    const l = 6 * cell, x1 = L2[l + 2], x2 = L2[l + 4], y2 = L2[l + 5];
    for (let e = head[cell]; e >= 0; e = next[e]) {
      for (let j = e * STRIDE + 1, k = 0; k < 2; k++, j += 2) { // distance to a fixed source point is convex, so its maximum over the cell is at a corner
        const px = data[j], py = data[j + 1], far = Math.max(px * px + py * py, (px - x1) * (px - x1) + py * py, (px - x2) * (px - x2) + (py - y2) * (py - y2));
        if (far < up) up = far;
      }
    }
    up = Math.sqrt(up) * (1 + 1e-12);
    let prev = -1;
    for (let e = head[cell]; e >= 0; e = next[e]) { if (low[e] > up) { if (prev < 0) head[cell] = next[e]; else next[prev] = next[e]; } else prev = e; }
  }
  return {
    reach, head, next, data, bound, cells, placed: n,
    // Distance at local point (x, y) of a cell; Infinity when nothing is placed there. Gradient direction via `gradient`.
    at(cell, x, y) {
      let best = Infinity, bx = 0, by = 0;
      for (let e = head[cell]; e >= 0; e = next[e]) { const d = sourceDistance(data, e * STRIDE, x, y); if (d < best) { best = d; bx = hit.x; by = hit.y; } }
      this.nx = bx; this.ny = by;
      return best;
    },
    nx: 0, ny: 0,
  };
}

// ---- walking and tracing -------------------------------------------------------------------------------------------

const leaves = (support, cell, x, y, stage) => new CoreError('infeasible', 'path-leaves-surface', 'the straight path between two stroke points runs off an open border; add points to route it around', stage, [{ anchor: support.toAnchor(cell, x, y), point: support.toPoint(cell, x, y) }]);

// Straight geodesic from (cell, x, y) along unit direction (ux, uy); unfolds through edges. emit(cell, x0, y0, x1, y1, s0).
function walk(support, cell, x, y, ux, uy, length, emit) {
  const { L2, adj, adjEdge, M } = support;
  let left = length, from = -1, c = 1, s = 0;
  const eps = 1e-12 * support.maxEdge;
  for (let guard = 0; guard < 200000; guard++) {
    let t = Infinity, k = -1;
    for (let e = 0; e < 3; e++) {
      if (e === from) continue;
      const a = 6 * cell + 2 * e, b = 6 * cell + 2 * ((e + 1) % 3), ex = L2[b] - L2[a], ey = L2[b + 1] - L2[a + 1];
      const out = ux * ey - uy * ex; // outward component: interior lies left of each edge
      if (!(out > 1e-14 * Math.hypot(ex, ey))) continue;
      const te = Math.max(0, ((L2[a] - x) * ey - (L2[a + 1] - y) * ex) / out);
      if (te < t - eps || (te <= t + eps && k >= 0 && adj[3 * cell + k] < 0 && adj[3 * cell + e] >= 0)) { t = te; k = e; }
    }
    if (k < 0) throw new CoreError('numerical-failure', 'walk-failed', 'a geodesic step found no exit from its support cell', 'path', [{ anchor: support.toAnchor(cell, x, y) }]);
    if (t >= left) {
      const x1 = x + left * ux, y1 = y + left * uy;
      emit?.(cell, x, y, x1, y1, length - left);
      return { cell, x: x1, y: y1, ux, uy, c, s };
    }
    const x1 = x + t * ux, y1 = y + t * uy;
    if (t > 0) emit?.(cell, x, y, x1, y1, length - left);
    left -= t;
    const h = 3 * cell + k, g = adj[h];
    if (g < 0) {
      if (left <= 1e-9 * support.maxEdge) return { cell, x: x1, y: y1, ux, uy, c, s }; // ends on the border itself
      throw leaves(support, cell, x1, y1, 'path');
    }
    const m = 4 * h, mc = M[m], ms = M[m + 1];
    x = mc * x1 - ms * y1 + M[m + 2]; y = ms * x1 + mc * y1 + M[m + 3];
    [ux, uy] = [mc * ux - ms * uy, ms * ux + mc * uy];
    [c, s] = [mc * c - ms * s, ms * c + mc * s];
    from = adjEdge[h]; cell = g;
  }
  throw new CoreError('numerical-failure', 'walk-failed', 'a geodesic did not terminate', 'path', []);
}

// Arc of constant geodesic curvature: turns by `angle` (signed, left positive) at radius rho.
function walkArc(support, cell, x, y, ux, uy, rho, angle, emit) {
  const { L2, adj, adjEdge, M } = support, sg = Math.sign(angle);
  let left = Math.abs(angle), from = -1;
  for (let guard = 0; guard < 100000; guard++) {
    const cx = x - sg * rho * uy, cy = y + sg * rho * ux, px = x - cx, py = y - cy;
    let best = Infinity, k = -1;
    for (let e = 0; e < 3; e++) {
      const a = 6 * cell + 2 * e, b = 6 * cell + 2 * ((e + 1) % 3);
      let nx = L2[b + 1] - L2[a + 1], ny = L2[a] - L2[b]; // outward normal
      const l = Math.hypot(nx, ny); nx /= l; ny /= l;
      const h = (L2[a] - cx) * nx + (L2[a + 1] - cy) * ny; // on the arc: rho * (dir . n) = h
      if (Math.abs(h) > rho) { if (e !== from && px * nx + py * ny > h + 1e-12 && ux * nx + uy * ny > 0) { best = 0; k = e; } continue; }
      const base = Math.atan2(ny, nx), off = Math.acos(h / rho), cur = Math.atan2(py, px);
      // leaving happens where the outward component is increasing along the direction of travel
      let th = sg * (base - sg * off - cur);
      th = ((th % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      if (2 * Math.PI - th < 1e-9) th = 0;
      if (e === from && th < 1e-7) continue;
      if (th < best - 1e-12 || (th <= best + 1e-12 && k >= 0 && adj[3 * cell + k] < 0 && adj[3 * cell + e] >= 0)) { best = th; k = e; }
    }
    const da = Math.min(best, left), co = Math.cos(da), si = sg * Math.sin(da);
    const x1 = cx + co * px - si * py, y1 = cy + si * px + co * py, hm = Math.cos(da / 2), hs = sg * Math.sin(da / 2);
    if (da > 0) emit(cell, arcSource(x, y, x1, y1, cx, cy, rho, da / 2, (hm * px - hs * py) / rho, (hs * px + hm * py) / rho), rho * (Math.abs(angle) - left), rho * da);
    [ux, uy] = [co * ux - si * uy, si * ux + co * uy];
    left -= da; x = x1; y = y1;
    if (left <= 0 || k < 0 || best > da) return { cell, x, y, ux, uy };
    const h = 3 * cell + k, g = adj[h];
    if (g < 0) { if (left < 1e-9) return { cell, x, y, ux, uy }; throw leaves(support, cell, x, y, 'path'); }
    const m = 4 * h, mc = M[m], ms = M[m + 1];
    [x, y] = [mc * x - ms * y + M[m + 2], ms * x + mc * y + M[m + 3]];
    [ux, uy] = [mc * ux - ms * uy, ms * ux + mc * uy];
    from = adjEdge[h]; cell = g;
  }
  throw new CoreError('numerical-failure', 'walk-failed', 'an arc did not terminate', 'path', []);
}

// Straightest path between two located points: aim at B's image in the unfolding, walk, correct the miss, repeat.
// The miss comes from curvature between the walked strip and the unfolding tree and shrinks quickly.
export function traceLocated(support, A, B, depth = 0) {
  const { adj, L2, M, faceComponent, stamp } = support;
  if (faceComponent[A.cell] !== faceComponent[B.cell]) throw new CoreError('infeasible', 'path-crosses-components', 'two consecutive stroke points lie on disconnected sheets; a stroke is never bridged across a gap', 'path', [{ from: support.toAnchor(A.cell, A.x, A.y), to: support.toAnchor(B.cell, B.x, B.y) }]);
  const image = new Map();
  if (A.cell === B.cell) {
    // A cell is a flat triangle, so the straight segment stays inside it. Walking would leave through an edge that A or
    // B lies on and end in a neighbour that was never unfolded.
    const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy);
    if (L < 1e-12) return { length: 0, ux: 1, uy: 0, end: { ...A, ux: 1, uy: 0 }, parts: [] };
    const ux = dx / L, uy = dy / L;
    return { length: L, ux, uy, end: { cell: A.cell, x: B.x, y: B.y, ux, uy, c: 1, s: 0 }, parts: [{ cell: A.cell, x0: A.x, y0: A.y, x1: B.x, y1: B.y, s: 0, len: L }] };
  }
  {
    const clock = ++support.clock, heap = [[0, B.cell, B.x, B.y]];
    while (heap.length) {
      const top = heap[0], last = heap.pop();
      if (heap.length) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[k][0] >= last[0]) break; heap[i] = heap[k]; i = k; } heap[i] = last; }
      const [, f, x, y] = top;
      if (stamp[f] === clock) continue;
      stamp[f] = clock; image.set(f, [x, y]);
      if (f === A.cell) break;
      for (let e = 0; e < 3; e++) {
        const g = adj[3 * f + e]; if (g < 0 || stamp[g] === clock) continue;
        const a = 6 * f + 2 * e, b = 6 * f + 2 * ((e + 1) % 3), m = 4 * (3 * f + e);
        const it = [pointSegment(x, y, L2[a], L2[a + 1], L2[b], L2[b + 1]), g, M[m] * x - M[m + 1] * y + M[m + 2], M[m + 1] * x + M[m] * y + M[m + 3]];
        let i = heap.length; heap.push(it);
        while (i > 0) { const q = (i - 1) >> 1; if (heap[q][0] <= it[0]) break; heap[i] = heap[q]; i = q; }
        heap[i] = it;
      }
    }
  }
  const start = image.get(A.cell);
  if (!start) throw new CoreError('numerical-failure', 'walk-failed', 'no unfolding reaches the second point', 'path', []);
  let tx = start[0], ty = start[1], best = null, bestMiss = Infinity;
  for (let it = 0; it < 24; it++) {
    const dx = tx - A.x, dy = ty - A.y, L = Math.hypot(dx, dy);
    if (L < 1e-12) return { length: 0, ux: 1, uy: 0, end: { ...A, ux: 1, uy: 0 }, parts: [] };
    const e = walk(support, A.cell, A.x, A.y, dx / L, dy / L, L, null), b = image.get(e.cell);
    if (!b) break;
    const mx = b[0] - e.x, my = b[1] - e.y, miss = Math.hypot(mx, my);
    if (miss < bestMiss) { bestMiss = miss; best = { ux: dx / L, uy: dy / L, L }; }
    if (miss < 1e-12) break;
    tx += e.c * mx + e.s * my; ty += -e.s * mx + e.c * my;
  }
  const parts = [], collect = (cell, x0, y0, x1, y1, s) => parts.push({ cell, x0, y0, x1, y1, s, len: Math.hypot(x1 - x0, y1 - y0) });
  if (!best || (bestMiss > 1e-9 && depth >= 24)) throw new CoreError('numerical-failure', 'walk-failed', `the path between two points did not close (miss ${bestMiss} du)`, 'path', [{ from: support.toAnchor(A.cell, A.x, A.y), to: support.toAnchor(B.cell, B.x, B.y) }]);
  if (bestMiss > 1e-9) {
    // B sits in the thin shadow behind a saddle vertex of the support mesh, where no straight line arrives. Go halfway
    // and aim again: once the vertex is passed B is visible, at the cost of a bend as small as that vertex's defect.
    const mid = walk(support, A.cell, A.x, A.y, best.ux, best.uy, best.L / 2, collect), rest = traceLocated(support, mid, B, depth + 1);
    for (const p of rest.parts) parts.push({ ...p, s: p.s + best.L / 2 });
    return { length: best.L / 2 + rest.length, ux: best.ux, uy: best.uy, end: rest.end, parts };
  }
  const end = walk(support, A.cell, A.x, A.y, best.ux, best.uy, best.L, collect);
  return { length: best.L, ux: best.ux, uy: best.uy, end, parts };
}

function alongTrace(tr, s) {
  let p = tr.parts[0];
  for (const q of tr.parts) { if (q.s <= s) p = q; else break; }
  const t = Math.max(0, Math.min(1, (s - p.s) / p.len)), ux = (p.x1 - p.x0) / p.len, uy = (p.y1 - p.y0) / p.len;
  return { cell: p.cell, x: p.x0 + t * (p.x1 - p.x0), y: p.y0 + t * (p.y1 - p.y0), ux, uy };
}

// Public: straightest path between two anchors {face, bary} (bary summing to 1).
export function tracePath(support, a, b) {
  try {
    const t = traceLocated(support, support.locate(a.face, a.bary), support.locate(b.face, b.bary));
    const pts = t.parts.map((p) => ({ anchor: support.toAnchor(p.cell, p.x0, p.y0), point: support.toPoint(p.cell, p.x0, p.y0) }));
    pts.push({ anchor: { face: b.face, bary: [...b.bary] }, point: support.toPoint(t.end.cell, t.end.x, t.end.y) });
    return { status: 'ok', length: t.length, points: pts };
  } catch (e) { if (!(e instanceof CoreError)) throw e; return { ...e.info, length: null, points: [] }; }
}

export const TURN_MIN = Math.PI / 6;

/**
 * Centreline through the given anchors: geodesic legs with rounded corners, split at support-cell crossings.
 * Consecutive input points closer than `spacing` are merged into the earlier one (the end points always stay).
 * Corners get at least `cornerRadius` where the legs are long enough; gentle bends are rounded wider, as far as the
 * path stays within a tenth of `cornerRadius` of the input point, so dense input reads as one smooth curve.
 */
export function buildPath(support, points, { spacing, cornerRadius, rounded = true }) {
  const loc = points.map((p) => support.locate(p.face, p.bary));
  const kept = [0], legs = [];
  for (let i = 1; i < loc.length; i++) {
    let tr = traceLocated(support, loc[kept[kept.length - 1]], loc[i]);
    if (tr.length >= spacing) { kept.push(i); legs.push(tr); continue; }
    if (i === loc.length - 1 && tr.length > 1e-9) { // the end point replaces a neighbour that is too close to it
      if (kept.length > 1) { kept.pop(); legs.pop(); tr = traceLocated(support, loc[kept[kept.length - 1]], loc[i]); }
      kept.push(i); legs.push(tr);
    }
  }
  const C = kept.map((i) => loc[i]), sources = [];
  let length = 0;
  const addSegment = (p, turn) => { sources.push({ cell: p.cell, src: segmentSource(p.x0, p.y0, p.x1, p.y1), s: length + p.s, len: p.len, turn }); };
  const out = { sources, length: 0, input: points.length, kept: kept.length, corners: [], turns: [] };
  if (!legs.length) { sources.push({ cell: C[0].cell, src: pointSource(C[0].x, C[0].y), s: 0, len: 0, turn: -1 }); return out; }
  const corners = [];
  for (let i = 1; rounded && i < C.length - 1; i++) {
    const back = traceLocated(support, C[i], C[i - 1]), next = legs[i];
    const ix = -back.ux, iy = -back.uy, angle = Math.atan2(ix * next.uy - iy * next.ux, ix * next.ux + iy * next.uy), a = Math.abs(angle);
    const roomIn = legs[i - 1].length * (i === 1 ? 0.98 : 0.48), roomOut = next.length * (i === C.length - 2 ? 0.98 : 0.48);
    const wide = a > 1e-6 ? (0.1 * cornerRadius) / (1 / Math.cos(Math.min(a, 3.1) / 2) - 1) : 0;
    const wanted = Math.max(cornerRadius, wide), t = a > 1e-6 ? Math.min(wanted * Math.tan(a / 2), roomIn, roomOut) : 0;
    const rho = a > 1e-6 ? t / Math.tan(a / 2) : Infinity;
    if (rho < 1e-3 * cornerRadius) throw new CoreError('infeasible', 'path-cusp', `the stroke reverses at point ${kept[i]}; no corner radius fits`, 'path', [{ point: kept[i], angleDeg: (angle * 180) / Math.PI, achievedRadius: rho, requestedRadius: cornerRadius }]);
    corners.push({ point: kept[i], angle, t, rho });
  }
  findTurns(corners, out.turns);
  let at = C[0];
  for (let i = 0; i < legs.length; i++) {
    const c = corners[i], goal = c && c.t > 0 ? alongTrace(legs[i], legs[i].length - c.t) : C[i + 1];
    const tr = traceLocated(support, at, goal);
    tr.parts.forEach((p) => addSegment(p, -1));
    length += tr.length;
    if (c && c.t > 0) {
      at = walkArc(support, goal.cell, goal.x, goal.y, goal.ux, goal.uy, c.rho, c.angle, (cell, src, s, len) => sources.push({ cell, src, s: length + s, len, turn: c.turn ?? -1 }));
      length += c.rho * Math.abs(c.angle);
    } else at = goal;
  }
  out.length = length;
  out.corners = corners.map((c) => ({ point: c.point, angleDeg: (c.angle * 180) / Math.PI, radius: c.rho }));
  return out;
}

// A turn is a maximal run of same-sign heading changes totalling at least 30 degrees. Bends more than four times wider
// than the tightest corner of the run are split off first: averaged in, they would hide how tight the corner is.
function findTurns(corners, turns) {
  const add = (lo, hi) => {
    let sum = 0, minR = Infinity, k = lo;
    for (let i = lo; i < hi; i++) { sum += corners[i].angle; if (corners[i].rho < minR) { minR = corners[i].rho; k = i; } }
    if (Math.abs(sum) < TURN_MIN) return false;
    let a = k, b = k + 1;
    while (a > lo && corners[a - 1].rho <= 4 * minR) a--;
    while (b < hi && corners[b].rho <= 4 * minR) b++;
    if (a > lo || b < hi) {
      const parts = [[lo, a], [a, b], [b, hi]].map(([p, q]) => p < q && add(p, q));
      if (parts.some(Boolean)) return true; // otherwise only the whole run is a turn
    }
    let arc = 0;
    for (let i = lo; i < hi; i++) { arc += Math.abs(corners[i].angle) * corners[i].rho; corners[i].turn = turns.length; }
    turns.push({ angleDeg: (sum * 180) / Math.PI, arc, radius: minR, points: corners.slice(lo, hi).map((c) => c.point) });
    return true;
  };
  for (let i = 0; i < corners.length;) {
    let j = i;
    const sg = corners[i].t > 0 ? Math.sign(corners[i].angle) : 0;
    while (j < corners.length && (corners[j].t > 0 ? Math.sign(corners[j].angle) : 0) === sg) j++;
    if (sg !== 0) add(i, j);
    i = j;
  }
}

// Dab centres at multiples of `spacing` along a path (0, spacing, 2 spacing, ...).
export function dabsAlong(path, spacing) {
  const out = [];
  let k = 0;
  for (const q of path.sources) {
    while (k * spacing <= q.s + q.len + 1e-12 && k * spacing >= q.s - 1e-12) {
      const t = q.len > 0 ? Math.max(0, Math.min(1, (k * spacing - q.s) / q.len)) : 0, S = q.src;
      let x = S[1] + t * (S[3] - S[1]), y = S[2] + t * (S[4] - S[2]);
      if (S[0] === ARC) { const a0 = Math.atan2(S[2] - S[6], S[1] - S[5]), dir = Math.sign((S[1] - S[5]) * (S[4] - S[6]) - (S[2] - S[6]) * (S[3] - S[5])), a = a0 + (dir * t * q.len) / S[7]; x = S[5] + S[7] * Math.cos(a); y = S[6] + S[7] * Math.sin(a); }
      out.push({ cell: q.cell, src: pointSource(x, y), s: k * spacing, len: 0, turn: -1 });
      k++;
    }
  }
  return out;
}

/**
 * Public geodesic distance to a stroke-like path. points: anchors {face, bary}; returns
 * { status, reach, length, distance(anchor) } where distance is Infinity beyond `reach` or on other components.
 */
export function distanceField(support, points, { reach, spacing = 1e-9, cornerRadius = null } = {}) {
  if (!(reach > 0)) throw new RangeError('distanceField: reach must be positive');
  try {
    const path = buildPath(support, points, { spacing, cornerRadius: cornerRadius ?? 1, rounded: cornerRadius !== null });
    const field = unfoldSources(support, path.sources, reach);
    const p = [0, 0, 0], n = [0, 0, 0], can = [0, 0, 0, 0];
    return {
      status: 'ok', reach, length: path.length,
      distance({ face, bary }) {
        const c = canonicalAnchor(support.topology, face, bary[0], bary[1], bary[2], can), cell = support.cellAt(c[0], c[2], c[3]);
        if (field.head[cell] < 0) return Infinity;
        support.surface.evalInto(c[0], c[1], c[2], c[3], p, n, 0);
        const [x, y] = support.toLocal(cell, p, 0), d = field.at(cell, x, y);
        return d < reach ? d : Infinity;
      },
    };
  } catch (e) { if (!(e instanceof CoreError)) throw e; return { ...e.info, reach, length: null, distance: () => { throw new Error(e.message); } }; }
}
