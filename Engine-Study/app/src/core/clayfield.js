// Hand strokes. The clay core lays each stroke on a rest patch of the chosen chart and measures distance along
// that patch, so pressure reaches only clay that is connected under the brush: never a neighbouring fold, never
// across the shelter opening. Profiles (ridge, groove, soft shoulder) are the clay core's own.
import { importFixture } from '../../vendor/src8/clay/core/topology.js';
import { createSurface } from '../../vendor/src8/clay/core/surface.js';
import { createSupport, distanceField } from '../../vendor/src8/clay/core/support.js';
import { profile } from '../../vendor/src8/clay/core/profiles.js';
import { D } from '../../vendor/src8/clay/core/anchors.js';
import { spine, CENTRE, LOOP, skinPoint } from './body.js';
import { clamp, smooth } from './vec.js';

const cache = new Map(), keep = (k, f) => { if (cache.has(k)) return cache.get(k); const v = f(); cache.set(k, v); if (cache.size > 60) cache.delete(cache.keys().next().value); return v; };

/** Rest patch of a chart as a regular grid. size: chart extents in millimetres where they are recipe dependent. */
export function patchOf(chart, size) {
  return keep(`${chart}|${size.join()}`, () => {
    let nu, nv, wrap = false, at, skip = () => false, lo, hi;
    if (chart === 'skin') { nu = 56; nv = 40; wrap = true; lo = [0, -Math.PI]; hi = [spine.S, Math.PI]; at = (s, th) => skinPoint(clamp(s, 0.01, spine.S - 0.01), th); skip = (s, th) => Math.abs(s - CENTRE) < LOOP.reach * 0.93 && Math.abs(th) < LOOP.theta * 0.93; }
    else if (chart === 'well') { nu = 24; nv = 24; wrap = true; lo = [0, 0]; hi = [1, 1]; at = (s, m) => { const r = size[1](s) / (2 * Math.PI); return [r * Math.cos(2 * Math.PI * m), r * Math.sin(2 * Math.PI * m), s * size[0]]; }; }
    else if (chart === 'S-L' || chart === 'S-R') { nu = 28; nv = 14; lo = [0, 0]; hi = [1, 1]; at = (v, u) => [v * size[0], u * size[1], 0]; }
    else { nu = Math.max(10, Math.min(90, Math.round(size[0] / 5))); nv = 10; lo = [0, -1]; hi = [1, 1]; at = (u, v) => [u * size[0], v * size[1], 0]; }
    const P = [], F = [], cols = wrap ? nv : nv + 1, faceOf = new Int32Array(nu * nv).fill(-1), U = (i) => lo[0] + ((hi[0] - lo[0]) * i) / nu, V = (j) => lo[1] + ((hi[1] - lo[1]) * j) / nv;
    for (let i = 0; i <= nu; i++) for (let j = 0; j < cols; j++) P.push(at(U(i), V(j)));
    const used = new Set(), id = (i, j) => i * cols + (j % cols);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { if (skip(U(i + 0.5), V(j + 0.5))) continue; const q = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]; faceOf[i * nv + j] = F.length; F.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]); q.forEach((v) => used.add(v)); }
    const map = new Int32Array(P.length).fill(-1), vertices = []; P.forEach((p, i) => { if (used.has(i)) { map[i] = vertices.length; vertices.push(p); } });
    const topo = importFixture({ schema: 'clay-fixture/1', units: 'du', vertices, faces: F.map((f) => f.map((v) => map[v])) }); if (!topo.topology) throw Object.assign(new Error(`clay patch for ${chart}: ${topo.message}`), { status: 'numerical-failure', code: topo.code });
    const surface = createSurface(topo.topology), support = createSupport(surface, 2);
    /** Chart address to an exact dyadic anchor on the patch. */
    const anchor = (u, v) => {
      let a = ((u - lo[0]) / (hi[0] - lo[0])) * nu, b = ((v - lo[1]) / (hi[1] - lo[1])) * nv; if (wrap) b = ((b % nv) + nv) % nv; a = clamp(a, 0, nu - 1e-9); b = clamp(b, 0, nv - 1e-9);
      const i = Math.floor(a), j = Math.floor(b), f = faceOf[i * nv + j]; if (f < 0) return null; const x = a - i, y = b - j; let w = x >= y ? [1 - x, x - y, y] : [1 - y, x, y - x]; const face = x >= y ? f : f + 1; const p = w.map((q) => Math.round(q * D)); p[0] = D - p[1] - p[2]; if (p[0] < 0) { p[p[1] > p[2] ? 1 : 2] += p[0]; p[0] = 0; } return { face, bary: p };
    };
    return { topology: topo.topology, surface, support, anchor, wrap };
  });
}

/** Segments of one stroke that cross each other, in chart millimetres. */
export function strokeCrossesItself(points) { const n = points.length, o = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); for (let i = 0; i + 1 < n; i++) for (let j = i + 2; j + 1 < n; j++) { const [a, b, c, d] = [points[i], points[i + 1], points[j], points[j + 1]]; if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return [i, j]; } return null; }

/** Heights of one stroke at addresses (u, v). stroke.points are addresses too. */
export function strokeField(stroke, chart, size, u, v) {
  const n = u.length, h = new Float64Array(n), patch = patchOf(chart, size), pts = stroke.points.map(([a, b]) => patch.anchor(a, b)).filter(Boolean); if (!pts.length) return h;
  const field = keep(`${chart}|${size.join()}|${JSON.stringify(stroke.points)}|${stroke.radius}`, () => distanceField(patch.support, pts, { reach: stroke.radius * 1.01, spacing: 0.5 })); if (field.status !== 'ok') throw Object.assign(new Error(`Stroke ${stroke.id}: ${field.message}`), { status: 'infeasible', code: field.code });
  const f = profile({ kind: stroke.mode === 'recess' ? 'groove' : 'ridge', radius: stroke.radius, falloff: stroke.falloff ?? 0.8, strength: Math.abs(stroke.height) }); let ulo = Infinity, uhi = -Infinity; for (const p of stroke.points) { ulo = Math.min(ulo, p[0]); uhi = Math.max(uhi, p[0]); }
  const span = chart === 'skin' ? stroke.radius * 1.3 : (stroke.radius * 1.3) / size[0]; for (let i = 0; i < n; i++) { if (u[i] < ulo - span || u[i] > uhi + span) continue; const a = patch.anchor(u[i], v[i]); if (!a) continue; const d = field.distance(a); if (d < stroke.radius) h[i] = f(d); }
  return h;
}
/** 1 where strokes may act, 0 inside a protected disc (addresses, radius in mm). */
export function protectMask(list, chart, size, u, v) { const n = u.length, k = new Float64Array(n).fill(1); for (const p of list) { if (p.chart !== chart) continue; const d = strokeField({ id: 'protect', points: [p.at], radius: p.radius * 1.25, falloff: 0.2, mode: 'raise', height: 1 }, chart, size, u, v); for (let i = 0; i < n; i++) k[i] *= 1 - smooth(0, 1, d[i]); } return k; }
