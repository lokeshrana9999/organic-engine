// Per-petal measurements taken from exported vertices and triangles.
import { triArea, triNormal, triCentroid, basis, norm, dot, Tree } from './geom.mjs';
import { TOL } from './tolerances.mjs';

const at = (X, v) => [X[3 * v], X[3 * v + 1], X[3 * v + 2]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Length of the polyline through the midpoints of matching inner and outer spine vertices. */
export function spineLength(X, inner, outer) {
  let s = 0, prev = null;
  for (let i = 0; i < inner.length; i++) {
    const a = at(X, inner[i]), b = at(X, outer[i]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    if (prev) s += dist(prev, m); prev = m;
  }
  return s;
}
const nearest = (X, q, L) => { let m = Infinity; for (const v of L) m = Math.min(m, dist(at(X, v), q)); return m; };
const middle = (X, a, b) => { const p = at(X, a), q = at(X, b); return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]; };

/** Whole petal length: the spine polyline plus the rounded rim at the tip, when tip vertices lie beyond the last spine pair. */
function petalLength(X, p) {
  const { inner, outer } = p.spineVertices, ends = p.tipVertices.filter((v) => !inner.includes(v) && !outer.includes(v));
  return spineLength(X, inner, outer) + (ends.length ? nearest(X, middle(X, inner.at(-1), outer.at(-1)), ends) : 0);
}

/** The number the artist asked for: ring length times the petal's own scale. Reported in its own column. */
export function requestedOf(snap, p) {
  const ring = snap.request.rings?.find((r) => r.id === p.ring) ?? snap.request.rings?.find((r) => p.id.startsWith(`${r.id}P`));
  const o = snap.request.petals?.[p.id] ?? {}, d = ring?.petal;
  if (!d) return {};
  return { length: d.length * (o.lengthScale ?? 1), width: d.width * (o.widthScale ?? 1), thickness: o.thickness ?? d.thickness };
}

/** Per triangle of a petal: 1 inner skin, 2 outer skin, 0 rim. By exported face regions, or by material when there are none. */
export function faceSides(snap, p) {
  const { I, mat } = snap, r = p.regions, id = (n) => snap.materials.find((m) => m.name === n)?.id, a = id('inner-face'), b = id('outer-face');
  const within = (g, t) => [0, 1, 2].every((k) => I[3 * t + k] >= g.vertexStart && I[3 * t + k] < g.vertexStart + g.vertexCount);
  return Array.from({ length: p.indexCount / 3 }, (_, i) => { const t = p.indexStart / 3 + i; if (r?.innerFace && r?.outerFace) return within(r.innerFace, t) ? 1 : within(r.outerFace, t) ? 2 : 0; return mat[t] === a ? 1 : mat[t] === b ? 2 : 0; });
}

/** Widest grid row, along the averaged inner/outer polyline and out to the rim on both sides. Null when the snapshot has no grid description. */
function widest(X, p) {
  const g = p.regions?.grid, a = p.regions?.innerFace?.vertexStart, b = p.regions?.outerFace?.vertexStart; if (!g || a === undefined || b === undefined) return null;
  let m = 0; for (let j = 0; j < g.rows; j++) {
    const s = j * g.columns, seq = (o) => Array.from({ length: g.columns }, (_, k) => o + s + k), end = (k) => middle(X, a + s + k, b + s + k);
    m = Math.max(m, spineLength(X, seq(a), seq(b)) + nearest(X, end(0), [...p.leftMargin, ...p.rightMargin]) + nearest(X, end(g.columns - 1), [...p.leftMargin, ...p.rightMargin]));
  }
  return m;
}

/**
 * Thickness by two independent readings:
 *  ray     - from each face-triangle centroid straight inward to the far skin;
 *  nearest - from the same centroid to the closest triangle of the opposite face.
 * Rays that leave through the rounded rim are counted apart: the rim tapers by design.
 */
function thickness(snap, p, tree) {
  const { P, I } = snap, side = faceSides(snap, p), t0 = p.indexStart / 3;
  const F = [1, 2].map((k) => { const l = []; side.forEach((x, i) => { if (x === k) l.push(t0 + i); }); return l; }), T = F.map((l) => new Tree(P, I, l));
  let min = Infinity, sum = 0, area = 0, rayArea = 0, rim = 0, misses = 0, near = Infinity, nearSum = 0, where = null;
  for (let s = 0; s < 2; s++) for (const t of F[s]) {
    const c = triCentroid(P, I, t), n = triNormal(P, I, t), w = triArea(P, I, t);
    const d = T[1 - s].nearest(...c).d; if (d < near) near = d; nearSum += d * w; area += w;
    const h = tree.ray(c[0], c[1], c[2], -n[0], -n[1], -n[2], 1e-9, Infinity, (x) => x === t);
    if (!h) { misses++; continue; }
    if (side[h.tri - t0] !== (s ? 1 : 2)) { rim++; continue; }
    if (h.t < min) { min = h.t; where = { triangle: t, point: c }; }
    sum += h.t * w; rayArea += w;
  }
  return { min, mean: sum / rayArea, nearestMin: near, nearestMean: nearSum / area, samples: F[0].length + F[1].length, exitThroughRim: rim, misses, where };
}

/** Sharpest turn between neighbouring triangles of the same skin, in degrees. A smooth sheet stays small; a crease does not. */
function sharpestFold(snap, p, side) {
  const { P, I } = snap, t0 = p.indexStart / 3, edge = new Map(); let worst = 0, where = null;
  for (let i = 0; i < side.length; i++) if (side[i]) for (let k = 0; k < 3; k++) {
    const t = t0 + i, a = I[3 * t + k], b = I[3 * t + (k + 1) % 3], key = Math.min(a, b) * snap.nv + Math.max(a, b), o = edge.get(key);
    if (o === undefined) { edge.set(key, t); continue; }
    const deg = Math.acos(Math.max(-1, Math.min(1, dot(triNormal(P, I, t), triNormal(P, I, o))))) * 180 / Math.PI; if (deg > worst) { worst = deg; where = { edge: [a, b], point: middle(P, a, b) }; }
  }
  return { degrees: worst, ...where };
}

/** Largest change of any distance between two strip vertices: zero under a rigid placement. */
function stripShapeDrift(X, Y, L) {
  let m = 0; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) m = Math.max(m, Math.abs(dist(at(X, L[i]), at(X, L[j])) - dist(at(Y, L[i]), at(Y, L[j]))));
  return m;
}
export function maxMove(X, Y, L) { let m = 0; for (const v of L) m = Math.max(m, dist(at(X, v), at(Y, v))); return m; }

/**
 * Signed distance from q to the convex hull of a point cloud: max over unit d of (d.q - support(d)).
 * Seeded with 300 directions, then refined by a shrinking pattern search. Positive = outside.
 */
export function outsideHull(X, q) {
  const f = (x, y, z) => { let s = -Infinity; for (let i = 0; i < X.length; i += 3) { const v = x * X[i] + y * X[i + 1] + z * X[i + 2]; if (v > s) s = v; } return x * q[0] + y * q[1] + z * q[2] - s; };
  let best = -Infinity, d = null;
  for (let i = 0; i < 300; i++) { const z = 1 - (2 * i + 1) / 300, r = Math.sqrt(1 - z * z), a = i * Math.PI * (3 - Math.sqrt(5)), e = [r * Math.cos(a), r * Math.sin(a), z], v = f(...e); if (v > best) { best = v; d = e; } }
  for (let step = 0.2; step > 1e-7;) {
    const [u, w] = basis(d); let moved = false;
    for (let k = 0; k < 8; k++) { const c = step * Math.cos(k * Math.PI / 4), s = step * Math.sin(k * Math.PI / 4), e = norm([0, 1, 2].map((j) => d[j] + c * u[j] + s * w[j])), v = f(...e); if (v > best) { best = v; d = e; moved = true; break; } }
    if (!moved) step /= 2;
  }
  return best;
}

export function measurePetals(snap, trees) {
  const { P, rest, I } = snap;
  // Envelope: convex hull of the petals of the outermost ring (request order), held through its support function.
  const ring0 = snap.petals[0].ring ?? snap.request.rings?.[0]?.id, cloud = [];
  for (const p of snap.petals) if (p.ring === ring0) for (let v = 3 * p.vertexStart; v < 3 * (p.vertexStart + p.vertexCount); v++) cloud.push(P[v]);
  const hull = Float64Array.from(cloud);
  return snap.petals.map((p, i) => {
    const q = requestedOf(snap, p), len = petalLength(P, p), len0 = petalLength(rest, p);
    const side = faceSides(snap, p), a = { total: 0, inner: 0, outer: 0 }, a0 = { total: 0, inner: 0, outer: 0 };
    for (let t = p.indexStart / 3; t < (p.indexStart + p.indexCount) / 3; t++) {
      const x = triArea(P, I, t), y = triArea(rest, I, t), n = side[t - p.indexStart / 3];
      a.total += x; a0.total += y; if (n === 1) { a.inner += x; a0.inner += y; } if (n === 2) { a.outer += x; a0.outer += y; }
    }
    const tip = [0, 0, 0]; for (const v of p.tipVertices) for (let k = 0; k < 3; k++) tip[k] += P[3 * v + k] / p.tipVertices.length;
    const outside = p.ring === ring0 ? null : outsideHull(hull, tip);
    return {
      id: p.id, requestedLength: q.length ?? null, length: len, restLength: len0,
      lengthDriftPct: 100 * (len / len0 - 1), lengthVsRequestedPct: q.length ? 100 * (len / q.length - 1) : null,
      requestedWidth: q.width ?? null, width: widest(P, p), restWidth: widest(rest, p),
      area: a.total, restArea: a0.total, areaChangePct: 100 * (a.total / a0.total - 1), innerAreaChangePct: 100 * (a.inner / a0.inner - 1), outerAreaChangePct: 100 * (a.outer / a0.outer - 1),
      midArea: (a.inner + a.outer) / 2,
      midAreaChangePct: 100 * ((a.inner + a.outer) / (a0.inner + a0.outer) - 1),
      requestedThickness: q.thickness ?? null, thickness: thickness(snap, p, trees[i]), sharpestFold: sharpestFold(snap, p, side),
      stripMoveFromRest: maxMove(P, rest, p.anchorVertices), stripShapeDrift: stripShapeDrift(P, rest, p.anchorVertices),
      tip, tipOutsideEnvelope: outside, tipState: outside === null ? 'forms-envelope' : outside > TOL.touch ? 'outside' : 'inside',
    };
  });
}
