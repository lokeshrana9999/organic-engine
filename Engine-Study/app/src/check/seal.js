// Closure of the main seam, judged by the gasket inspector on exported triangles only. The declaration
// below says which materials are the two lips, which of them may touch, and which way is in; it carries no
// solver result. A tolerance of 1e-5 D separates contact from an open hairline.
import { createSnapshot, transformSnapshot } from '../../vendor/src8/gasket/core/snapshot.js';
import { inspect } from '../../vendor/src8/gasket/inspect/index.js';
import { inspectInterval } from '../../vendor/src8/gasket/inspect/interval.js';
import { MAT, MAT_NAME } from '../core/leafspec.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const HALF = 2.7; // half thickness of the shelter margin, the length unit of the inspection

/** Stations along the seam from the band vertices themselves: middle, inside-to-outside, right-to-left. */
export function seamStations(X, T) {
  const { nf, nl, nb } = T.rowsOf, r0 = nf + nl, r1 = r0 + nb, M = T.M, g = (r, k) => { const v = 3 * T.shelter[r][k]; return [X[v], X[v + 1], X[v + 2]]; }, mid = [], out = [];
  for (let k = T.rear; k <= T.front; k++) { const q = (M / 2 - k + M) % M, a = g(r0, k), b = g(r1, k), c = g(r0, q), d = g(r1, q); mid.push([0, 1, 2].map((i) => (a[i] + b[i] + c[i] + d[i]) / 4)); out.push(unit([0, 1, 2].map((i) => a[i] + c[i] - b[i] - d[i]))); }
  const st = mid.map((p, i) => { const t = unit(sub(mid[Math.min(mid.length - 1, i + 1)], mid[Math.max(0, i - 1)])); const n = unit(cross(t, out[i])); const o = unit(cross(t, n)); return { p, across: dot(o, out[i]) < 0 ? o.map((x) => -x) : o, normal: n }; });
  // The two margins are one skin at the hinges. Their fused lip vertices lie on a straight line, and the span
  // to be sealed starts on it: the end station contains that line to within rounding.
  for (const [i, j, k] of [[0, 1, T.rear], [st.length - 1, st.length - 2, T.front]]) { const a = unit(sub(g(nf, k), g(r1 + nl, k))), t = unit(sub(st[j].p, st[i].p)), n = unit(cross(i === 0 ? t : t.map((x) => -x), a)), m = unit(cross(a, n)), sg = dot(m, t) > 0 ? 1 : -1; st[i] = { p: g(r0 + nb / 2, k).map((x, d) => x - sg * m[d] * 1.5e-12), across: a, normal: n }; }
  return st;
}
const DECLARE = { surfaceA: [MAT.slLipOut, MAT.slBand, MAT.slLipIn], surfaceB: [MAT.srLipOut, MAT.srBand, MAT.srLipIn], contactA: [MAT.slBand], contactB: [MAT.srBand], inside: { materials: [MAT.slIn, MAT.srIn] }, outside: { materials: [MAT['S-L'], MAT['S-R']] } };
const HINGE = []; for (const a of [MAT.slBand, MAT.slLipOut, MAT.slLipIn]) for (const b of [MAT.srBand, MAT.srLipOut, MAT.srLipIn]) HINGE.push({ a, b, hinge: true });

/** Snapshot of the exported mesh. part = 'shelter' keeps only the two shelters (for interval runs). */
export function snapshotOf(X, T, { name = 'pose', materials = null, seal = true, stations = null } = {}) {
  let I = T.triangles, m = T.materials, P = X;
  if (materials) { const tri = [], mm = []; for (let t = 0; t < m.length; t++) if (materials.has(m[t])) { tri.push(I[3 * t], I[3 * t + 1], I[3 * t + 2]); mm.push(m[t]); } const map = new Map(), pts = []; I = Uint32Array.from(tri, (v) => { let q = map.get(v); if (q === undefined) { q = map.size; map.set(v, q); pts.push(X[3 * v], X[3 * v + 1], X[3 * v + 2]); } return q; }); P = Float64Array.from(pts); m = mm; }
  const used = [...new Set(m)];
  return createSnapshot({ name, units: { length: 'mm', angle: 'deg' }, referenceHalfWidth: HALF, arrays: { positions: Float64Array.from(P), indices: Uint32Array.from(I), materialIds: Uint32Array.from(m) }, materials: [...new Set([...used, ...(seal ? [...DECLARE.surfaceA, ...DECLARE.surfaceB, ...DECLARE.inside.materials, ...DECLARE.outside.materials] : [])])].map((id) => ({ id, name: MAT_NAME[id] })), allowedPairs: seal ? [...HINGE] : [], seal: seal ? { ...DECLARE, stations: stations ?? seamStations(X, T) } : null });
}
/** Verdict closed | open | fault | unresolved | invalid-input with the measured numbers. */
export function inspectSeal(X, T, options = {}) {
  const snapshot = snapshotOf(X, T, options), r = inspect(snapshot);
  const c = r.coverage;
  return { verdict: r.verdict, reasons: r.reasons.map((q) => ({ code: q.code, message: q.message, count: q.count })), counts: r.counts, seamLength: c?.length ?? null, contactArea: c?.totalArea ?? 0, middleHalf: c?.middleHalf ?? null, endpoints: c?.endpoints ?? null, largestInterruption: c?.largestInterruption ?? null, interruptions: c?.interruptions ?? [], worstNormalDot: c?.worstNormalDot ?? null, path: r.path ? { status: r.path.status, route: r.path.route, bandS: r.path.bandS, minClearance: r.path.minClearance } : null, witnesses: r.events.filter((e) => e.class === 'crossing' || e.class === 'invalid-coincidence' || e.class === 'unresolved').slice(0, 40).map((e) => ({ class: e.class, code: e.code, triangles: e.triangles ?? [e.t, e.u], points: e.points ?? null })), ms: r.timing.totalMs, topology: r.topology };
}
/** Straight-line motion of every vertex between two solved poses: certified for every instant, or not. */
export function inspectMotion(X0, X1, T, options = {}) {
  const a = snapshotOf(X0, T, { materials: options.materials, seal: false, name: 'from' }), b = snapshotOf(X1, T, { materials: options.materials, seal: false, name: 'to' });
  const has = options.materials ?? new Set(T.materials), allowed = HINGE.filter((p) => has.has(p.a) && has.has(p.b)); a.allowedPairs = allowed; b.allowedPairs = allowed;
  const r = inspectInterval(a, b, { path: { maxDepth: 5 } }, { type: 'linear' });
  const out = { verdict: r.verdict, segments: r.segments, reasons: r.reasons, stats: r.stats, heldContact: false };
  // The inspector may decline to certify a contact that persists while its faces move. When the two seam faces
  // are the same triangles at both ends, bit for bit, straight-line motion keeps them the same at every instant,
  // so that one pairing needs no test. Every other pairing is then certified in two runs that each omit one face.
  if (r.verdict === 'unresolved' && !options.materials && r.segments.every((s) => s.state === 'clear' || s.state === 'allowed-contact' || Object.keys(s.codes).every((c) => c === 'uncertified-contact')) && sameFaces(X0, X1, T)) {
    const rest = [MAT.slBand, MAT.srBand].map((gone) => inspectMotion(X0, X1, T, { materials: new Set(Array.from(new Set(T.materials)).filter((m) => m !== gone)) })); out.stats = { ...r.stats, totalMs: r.stats.totalMs + rest.reduce((s, q) => s + q.stats.totalMs, 0) };
    if (rest.every((q) => q.verdict === 'clear' || q.verdict === 'allowed-contact')) { out.verdict = 'allowed-contact'; out.heldContact = true; }
  }
  return out;
}
/** True when the left and right contact faces have identical vertices at both ends and mirrored triangles. */
function sameFaces(X0, X1, T) {
  const { nf, nl, nb } = T.rowsOf, M = T.M, twin = new Map(); for (let r = nf + nl; r <= nf + nl + nb; r++) for (let k = T.rear; k <= T.front; k++) { const a = T.shelter[r][k], b = T.shelter[r][(M / 2 - k + M) % M]; twin.set(a, b); for (const X of [X0, X1]) for (let d = 0; d < 3; d++) if (X[3 * a + d] !== X[3 * b + d]) return false; }
  const key = (v) => v.slice().sort((p, q) => p - q).join(), L = [], R = new Set(); T.materials.forEach((m, t) => { const v = [T.triangles[3 * t], T.triangles[3 * t + 1], T.triangles[3 * t + 2]]; if (m === MAT.slBand) L.push(key(v.map((x) => twin.get(x) ?? -1))); if (m === MAT.srBand) R.add(key(v)); }); return L.length === R.size && L.every((k) => R.has(k));
}
export { transformSnapshot };
