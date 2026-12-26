// Unwrapped seam view: every sealing triangle in (s, t) with its worst event
// class, plus the certified contact polygons.
import { SIDE } from './pairs.js';

const RANK = { separated: 0, 'allowed-contact': 1, unresolved: 2, 'invalid-coincidence': 3, crossing: 4 };

export function buildMap({ mesh, side, frame, events, contacts, covered, coveredArea, gap }) {
  const { P, idx, nt } = mesh;
  const worst = new Uint8Array(nt);
  for (const e of events) for (const t of e.triangles) worst[t] = Math.max(worst[t], RANK[e.class]);
  const names = Object.keys(RANK);
  const cells = [], point = new Map();
  let t0 = Infinity, t1 = -Infinity;
  const place = (v) => {
    let st = point.get(v);
    if (!st) { const at = frame.locate(P[v]); st = [at.s, at.t]; point.set(v, st); if (at.t < t0) t0 = at.t; if (at.t > t1) t1 = at.t; }
    return st;
  };
  for (let t = 0; t < nt; t++) {
    if (!(side[t] & (SIDE.A | SIDE.B))) continue;
    const fraction = covered[t] ? 1 : mesh.area[t] > 0 ? Math.min(1, coveredArea[t] / mesh.area[t]) : 0;
    cells.push({
      tri: t, side: side[t] & SIDE.A ? 'A' : 'B',
      st: [0, 1, 2].map((k) => place(idx[3 * t + k]).slice()),
      class: names[worst[t]], coveredFraction: fraction, clearance: Number.isFinite(gap[t]) ? gap[t] : null,
    });
  }
  return {
    length: frame.length, tRange: cells.length ? [t0, t1] : [0, 0],
    contacts: contacts.filter((c) => c.across && c.event.st?.length > 2).map((c) => {
      const flip = side[c.i] & SIDE.B;
      return { poly: c.event.st.map((p) => p.slice()), a: flip ? c.j : c.i, b: flip ? c.i : c.j };
    }),
    cells,
  };
}
