// The two declared sealing surfaces: which triangles form them, where they
// border on inside and outside, and which opposing triangles cover them.
import { SIDE } from './pairs.js';
import { TERMINAL } from './path.js';
import { planeDistance } from './topology.js';

/** Side bits per triangle. A material declared on both sides is split by the way each face looks. */
export function assignSides(mesh, seal, frame) {
  const side = new Uint8Array(mesh.nt);
  if (!seal) return side;
  const surfaceA = new Set([...seal.surfaceA, ...seal.contactA]), surfaceB = new Set([...seal.surfaceB, ...seal.contactB]);
  const contactA = new Set(seal.contactA), contactB = new Set(seal.contactB);
  for (let t = 0; t < mesh.nt; t++) {
    const m = mesh.mat[t];
    let a = surfaceA.has(m), b = surfaceB.has(m);
    if (a && b) {
      const n = frame.normalAt(mesh.P[mesh.idx[3 * t]]);
      const facing = n[0] * mesh.normal[3 * t] + n[1] * mesh.normal[3 * t + 1] + n[2] * mesh.normal[3 * t + 2];
      a = facing < 0; b = !a;
    }
    if (a) side[t] = SIDE.A | (contactA.has(m) ? SIDE.CONTACT_A : 0);
    else if (b) side[t] = SIDE.B | (contactB.has(m) ? SIDE.CONTACT_B : 0);
  }
  return side;
}

/**
 * Role of every rim edge of the two sealing surfaces, from the materials and
 * loops next to it. An edge that is neither inside nor outside is a sealed side
 * boundary, but only at the span ends or when a loop declares it. A hole or a
 * tear anywhere else could lead anywhere and is marked WILD.
 */
export function classifyBorders({ snapshot, mesh, side, frame, policy }) {
  const { seal } = policy;
  const loopEdges = { inside: new Set(), outside: new Set(), side: new Set() };
  const addLoop = (loop, into) => {
    const v = loop.vertices, n = v.length;
    for (let i = 0; i + (loop.closed ? 0 : 1) < n; i++) { const e = mesh.edgeId(v[i], v[(i + 1) % n]); if (e >= 0) into.add(e); }
  };
  for (const loop of snapshot.loops) {
    if (loop.role === 'side') addLoop(loop, loopEdges.side);
    for (const key of ['inside', 'outside']) if ((seal[key]?.loops ?? []).includes(loop.id)) addLoop(loop, loopEdges[key]);
  }
  const inside = new Set(seal.inside?.materials ?? []), outside = new Set(seal.outside?.materials ?? []);
  const atEnd = (p) => { const { s } = frame.locate(p); return s <= policy.tolerance ? -1 : s >= frame.length - policy.tolerance ? 1 : 0; };
  const result = { marks: {}, sealedEnd: new Uint8Array(mesh.edges), atEnd };
  for (const [name, bit] of [['A', SIDE.A], ['B', SIDE.B]]) {
    const marks = new Uint8Array(mesh.edges);
    let inlets = 0, outlets = 0, undeclared = 0;
    for (let t = 0; t < mesh.nt; t++) {
      if (!(side[t] & bit)) continue;
      for (let k = 0; k < 3; k++) {
        const e = mesh.triEdge[3 * t + k];
        let own = 0, mark = 0;
        for (let q = mesh.edgeStart[e]; q < mesh.edgeStart[e + 1]; q++) {
          const u = (mesh.edgeSlots[q] / 3) | 0;
          if (side[u] & bit) own++;
          else { if (inside.has(mesh.mat[u])) mark |= TERMINAL.INSIDE; if (outside.has(mesh.mat[u])) mark |= TERMINAL.OUTSIDE; }
        }
        if (own !== 1) continue; // inner edge of the surface
        if (loopEdges.inside.has(e)) mark |= TERMINAL.INSIDE;
        if (loopEdges.outside.has(e)) mark |= TERMINAL.OUTSIDE;
        if (!mark) {
          const a = atEnd(mesh.P[mesh.edgeVertices[2 * e]]), b = atEnd(mesh.P[mesh.edgeVertices[2 * e + 1]]);
          if (a !== 0 && a === b) result.sealedEnd[e] = 1;
          else if (!loopEdges.side.has(e)) { mark = TERMINAL.WILD; undeclared++; }
        }
        if (mark & TERMINAL.INSIDE) inlets++;
        if (mark & TERMINAL.OUTSIDE) outlets++;
        marks[e] = mark;
      }
    }
    result.marks[name] = marks;
    result[name] = { inlets, outlets, undeclared };
  }
  return result;
}

/** Which opposing triangles cover each sealing triangle, and where that cover ends inside it. */
export function coverSurfaces({ mesh, side, narrow: { contacts, features, uncertain }, sealedEnd, atEnd, floor }) {
  let endRoundingRims = 0;
  const endEdges = new Map(); // vertex -> sealed end edges there
  for (let e = 0; e < mesh.edges; e++) if (sealedEnd[e]) for (const v of [mesh.edgeVertices[2 * e], mesh.edgeVertices[2 * e + 1]]) { const l = endEdges.get(v); if (l) l.push(e); else endEdges.set(v, [e]); }
  const covers = new Map(), rims = new Map();
  const push = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
  const coveredArea = new Float64Array(mesh.nt), covered = new Uint8Array(mesh.nt);
  const surf = SIDE.A | SIDE.B;
  const edgeEnds = (t, k) => [mesh.P[mesh.idx[3 * t + k]], mesh.P[mesh.idx[3 * t + ((k + 1) % 3)]]];
  const addRims = (host, other, mask) => {
    const own = covers.get(host);
    for (let k = 0; k < 3; k++) {
      if (!(mask & (1 << k)) || !own) continue;
      const e = mesh.triEdge[3 * other + k];
      let continues = false;
      if (mesh.edgeKind[e] === 0) {
        const s = mesh.edgeStart[e], a = (mesh.edgeSlots[s] / 3) | 0, b = (mesh.edgeSlots[s + 1] / 3) | 0;
        continues = own.includes(a === other ? b : a);
      }
      if (continues) continue;
      const rim = edgeEnds(other, k);
      if (alongSealedEnd(host, rim, false)) endRoundingRims++;
      else push(rims, host, rim);
    }
  };
  /**
   * On a slanted span end, two sheets with different cuts end on lines that
   * differ in the last bit. The span end itself is only known to that accuracy
   * and is sealed by declaration, so such a rim is taken to lie on it. Counted
   * in the report, and limited to the representational floor. All of it must lie
   * at the span end: the line through a short end edge can run along the seam.
   */
  function alongSealedEnd(host, points, beyondCounts) {
    const end = atEnd(points[0]);
    if (end === 0 || points.some((x) => atEnd(x) !== end)) return false;
    // Triangles that reach the end with one corner count too, so look at the end edges around each corner.
    const corners = [0, 1, 2].map((k) => mesh.P[mesh.idx[3 * host + k]]);
    for (let k = 0; k < 3; k++) {
      for (const e of endEdges.get(mesh.idx[3 * host + k]) ?? []) {
        const a = mesh.P[mesh.edgeVertices[2 * e]], b = mesh.P[mesh.edgeVertices[2 * e + 1]];
        // Neighbouring faces may leave the plane of the contact, and their end lines mean nothing here.
        if (Math.abs(planeDistance(mesh, host, a)) > floor || Math.abs(planeDistance(mesh, host, b)) > floor) continue;
        const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
        // In-plane distance vector from the end line; the span is on the side of host's farthest corner.
        const off = (x) => {
          const v = [x[0] - a[0], x[1] - a[1], x[2] - a[2]], w = (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / (l * l);
          return [v[0] - w * d[0], v[1] - w * d[1], v[2] - w * d[2]];
        };
        const inward = corners.map(off).reduce((m, v) => (Math.hypot(...v) > Math.hypot(...m) ? v : m));
        const size = Math.hypot(...inward);
        if (!(size > floor)) continue;
        if (points.every((x) => {
          const v = off(x), depth = (v[0] * inward[0] + v[1] * inward[1] + v[2] * inward[2]) / size;
          return depth <= floor && (beyondCounts || depth >= -floor);
        })) return true;
      }
    }
    return false;
  }
  /** A face that lies beyond the span end, so any overlap with it is only the rounding of that end. */
  function beyondEnd(host, other) {
    if (!alongSealedEnd(host, [0, 1, 2].map((k) => mesh.P[mesh.idx[3 * other + k]]), true)) return false;
    endRoundingRims++;
    return true;
  }
  for (const c of contacts) {
    if (c.across) {
      // A face beyond the end overlaps by rounding only and must not pass for a cover.
      if (!beyondEnd(c.i, c.j)) push(covers, c.i, c.j);
      if (!beyondEnd(c.j, c.i)) push(covers, c.j, c.i);
      coveredArea[c.i] += c.area; coveredArea[c.j] += c.area;
    }
    // Lying against anything but the opposing sealing surface is neither sealed nor free.
    else {
      if (side[c.i] & surf && !beyondEnd(c.i, c.j)) uncertain[c.i] = 1;
      if (side[c.j] & surf && !beyondEnd(c.j, c.i)) uncertain[c.j] = 1;
    }
  }
  for (const c of contacts) if (c.across) { addRims(c.i, c.j, c.mask2); addRims(c.j, c.i, c.mask1); }
  for (const t of covers.keys()) if (!rims.has(t) && !uncertain[t]) covered[t] = 1;
  for (const [t, list] of features) if (side[t] & surf) for (const s of list) { push(rims, t, s); covered[t] = 0; }
  return { covers, rims, covered, coveredArea, endRoundingRims };
}

/** Seam ranges in which a pair across the seal could not be judged, or was judged faulty. A pair with foreign material can never supply coverage. */
export function doubtfulRanges(mesh, side, frame, events) {
  const out = [], cache = new Map();
  const range = (t) => {
    let r = cache.get(t);
    if (!r) {
      r = [Infinity, -Infinity];
      for (let k = 0; k < 3; k++) { const { s } = frame.locate(mesh.P[mesh.idx[3 * t + k]]); r[0] = Math.min(r[0], s); r[1] = Math.max(r[1], s); }
      cache.set(t, r);
    }
    return r;
  };
  for (const e of events) {
    if (e.class === 'separated' || e.class === 'allowed-contact') continue;
    const [i, j] = e.triangles;
    const opposing = (side[i] & SIDE.A && side[j] & SIDE.B) || (side[i] & SIDE.B && side[j] & SIDE.A);
    if (!opposing) continue;
    // The pair meets, if at all, where both triangles have the same s.
    const a = range(i), b = range(j);
    const lo = Math.max(a[0], b[0]), hi = Math.min(a[1], b[1]);
    out.push(hi >= lo ? [lo, hi] : [Math.min(a[0], b[0]), Math.max(a[1], b[1])]);
  }
  return out;
}
