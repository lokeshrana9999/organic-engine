// Movable cut: plane choice, the exact cut of the triangles, and closed loops
// for filling and measuring.
import * as THREE from 'three';
import { sectionMesh } from '../core/index.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

export const PLANES = {
  leaf: { label: 'Along the leaf', hint: 'Cuts square to the spine' },
  branch: { label: 'Along the branch', hint: 'Cuts square to the branch axis' },
  vertical: { label: 'Vertical', hint: 'Cuts straight down, parallel to the branch' },
};
export function planeRange(kind, result) {
  if (kind === 'leaf') return { min: 0.5, max: result.fixture.blade.length - 0.5, start: result.route ? Math.min(result.fixture.blade.length - 1, Math.round(result.route.contactStart + 2)) : Math.round(result.fixture.blade.length * 0.45), from: 'from the root' };
  if (kind === 'branch') { const h = result.fixture.branch.length / 2 - 0.5; return { min: -h, max: h, start: 0, from: 'from the branch center' }; }
  return { min: -120, max: 120, start: 0, from: 'from the branch center' };
}
export function planeFor(kind, at, result, branch) {
  if (kind === 'leaf') {
    const f = result.spine.frames, x = Math.max(0, Math.min(f.length - 1, at / result.fixture.blade.length * (f.length - 1))), i = Math.min(f.length - 2, Math.floor(x)), t = x - i;
    const P = f[i].P.map((v, k) => v + t * (f[i + 1].P[k] - v)), T = unit(f[i].T.map((v, k) => v + t * (f[i + 1].T[k] - v)));
    return { normal: T, offset: dot(P, T), origin: P, up: f[i].N };
  }
  const c = branch.desc.center, axis = branch.axis;
  let normal = axis;
  if (kind === 'vertical') { const h = cross([0, 1, 0], axis); normal = Math.hypot(...h) < 1e-6 ? [1, 0, 0] : unit(h); }
  const origin = c.map((v, k) => v + at * normal[k]), up = Math.abs(normal[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
  return { normal, offset: dot(origin, normal), origin, up };
}
export function planeBasis(plane) {
  const x = unit(cross(plane.up, plane.normal)), y = cross(plane.normal, x);
  return { x, y, to2: (p) => { const d = p.map((v, k) => v - plane.origin[k]); return [dot(d, x), dot(d, y)]; } };
}
/** Joins cut segments into closed loops. Ends shared by two triangles match to round-off. */
export function loopsOf(segments) {
  const key = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`, at = new Map();
  const add = (k, i, e) => { let l = at.get(k); if (!l) at.set(k, l = []); l.push([i, e]); };
  segments.forEach(([a, b], i) => { add(key(a), i, 0); add(key(b), i, 1); });
  // A plane through a vertex also yields segments of no length; they carry no shape.
  const used = Uint8Array.from(segments, ([a, b]) => +(key(a) === key(b))), loops = []; let open = 0;
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue; used[i] = 1;
    const loop = [segments[i][0]], first = key(segments[i][0]); let end = segments[i][1], closed = false;
    for (;;) {
      const k = key(end); if (k === first) { closed = true; break; }
      loop.push(end); const next = at.get(k).find(([q]) => !used[q]); if (!next) break;
      used[next[0]] = 1; end = segments[next[0]][1 - next[1]];
    }
    if (closed && loop.length > 2) loops.push(loop); else open++;
  }
  return { loops, open };
}
export function cut(mesh, plane) {
  const raw = sectionMesh(mesh.positions, mesh.indices, plane), basis = planeBasis(plane);
  const { loops, open } = loopsOf(raw.segments);
  const flat = loops.map((l) => l.map(basis.to2)); let area = 0, perimeter = 0;
  for (const l of flat) for (let i = 0; i < l.length; i++) { const a = l[i], b = l[(i + 1) % l.length]; area += (a[0] * b[1] - a[1] * b[0]) / 2; perimeter += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  return { segments: raw.segments, triangles: raw.triangles, loops, flat, open, area: Math.abs(area), perimeter };
}
/** Triangles that fill the loops, for drawing the cut face. */
export function fill(cutResult, plane) {
  const { x, y } = planeBasis(plane), pos = [];
  for (const l of cutResult.flat) {
    const pts = l.map((p) => new THREE.Vector2(p[0], p[1]));
    for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) for (const v of t) for (let k = 0; k < 3; k++) pos.push(plane.origin[k] + l[v][0] * x[k] + l[v][1] * y[k]);
  }
  return new Float32Array(pos);
}
