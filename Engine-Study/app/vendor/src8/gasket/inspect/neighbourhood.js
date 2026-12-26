// Local side tests around touching features.
//
// Pairwise tests miss surfaces that swap sides through a feature lying exactly
// in the other surface, because every single pair then only touches. The
// argument used here to rule that out:
//
//  1. Around any touching segment both solids are wedges in cross-section.
//     They have disjoint interiors when no bounding face of one runs into the
//     interior of the other. That is decided by exact plane signs.
//  2. Around a touching point, cut both surfaces with a small sphere. Without
//     transversal pairs, the two boundary curves can only cross where a
//     touching segment or patch leaves the point. If at least one leaves the
//     point and all pass test 1, the curves never cross and the solids stay
//     apart. So a point next to a verified segment or patch needs no more work.
//  3. A point with no such neighbour is isolated. It needs its own separating
//     plane, otherwise it stays unresolved.
import { orient3d } from './predicates.js';
import { planeDistance, starKind } from './topology.js';
import { LOC } from './tritri.js';

export const LOCAL = { APART: 0, INSIDE: 1, UNKNOWN: 2 };

export function createNeighbourhood(mesh, relator) {
  const { P, idx, posId, triEdge, edgeStart, edgeSlots, edgeKind, vertStart, vertTris, normal } = mesh;
  const { planeSign, edgeSign } = relator;
  const starCache = new Uint8Array(mesh.nv);
  const dihedralCache = new Int8Array(mesh.edges).fill(9);
  const found = { depth: 0, face: -1, other: -1 };

  const third = (slot) => idx[slot - (slot % 3) + ((slot % 3) + 2) % 3];
  const triOf = (slot) => (slot / 3) | 0;

  /** -1 convex, 0 flat, 1 reflex, 2 not usable (folded, non-manifold, inconsistent). Single-faced edges are flat. */
  function dihedral(e) {
    if (dihedralCache[e] !== 9) return dihedralCache[e];
    let d = 0;
    if (edgeKind[e] >= 2) d = 2;
    else if (edgeKind[e] === 0) {
      const a = edgeSlots[edgeStart[e]], b = edgeSlots[edgeStart[e] + 1];
      if (mesh.axisSign[triOf(a)] === 0 || mesh.axisSign[triOf(b)] === 0) d = 2;
      else {
        d = planeSign(triOf(a), third(b));
        // Same plane and same side of the edge: folded flat onto itself.
        if (d === 0 && edgeSign(triOf(a), a % 3, third(b), mesh.axis[triOf(a)], mesh.axisSign[triOf(a)]) >= 0) d = 2;
      }
    } else if (mesh.axisSign[triOf(edgeSlots[edgeStart[e]])] === 0) d = 2;
    return (dihedralCache[e] = d);
  }

  /** Is vertex v strictly inside the material wedge at edge e (e < 0: the half-space behind triangle t)? */
  function insideWedge(e, t, v) {
    if (e < 0) {
      if (planeSign(t, v) >= 0) return false;
      found.depth = Math.abs(planeDistance(mesh, t, P[v])); found.face = t;
      return true;
    }
    const a = triOf(edgeSlots[edgeStart[e]]);
    const sa = planeSign(a, v), da = Math.abs(planeDistance(mesh, a, P[v]));
    if (edgeStart[e + 1] - edgeStart[e] === 1) {
      if (sa >= 0) return false;
      found.depth = da; found.face = a;
      return true;
    }
    const b = triOf(edgeSlots[edgeStart[e] + 1]);
    const sb = planeSign(b, v), db = Math.abs(planeDistance(mesh, b, P[v]));
    const k = dihedral(e);
    if (k > 0 ? !(sa < 0 || sb < 0) : !(sa < 0 && sb < 0)) return false;
    // Depth: how far v would have to move to leave the wedge.
    found.depth = k > 0 ? Math.max(sa < 0 ? da : 0, sb < 0 ? db : 0) : Math.min(da, db);
    found.face = found.depth === da ? a : b;
    return true;
  }

  /**
   * Test 1 along a shared segment. Each side is an edge id, or -1 with the
   * triangle whose interior carries the segment. On INSIDE, `found` holds the
   * offending pair and its depth.
   */
  function segmentSides(e1, t1, e2, t2) {
    if (e1 === e2) return LOCAL.APART; // one and the same mesh edge, judged by the adjacency rules
    if ((e1 >= 0 && dihedral(e1) === 2) || (e2 >= 0 && dihedral(e2) === 2)) return LOCAL.UNKNOWN;
    let worst = -1, face = -1, other = -1;
    const probe = (eHost, tHost, eRay, tRay) => {
      if (eRay >= 0) {
        for (let q = edgeStart[eRay]; q < edgeStart[eRay + 1]; q++) {
          if (insideWedge(eHost, tHost, third(edgeSlots[q])) && found.depth > worst) { worst = found.depth; face = found.face; other = triOf(edgeSlots[q]); }
        }
      } else {
        for (let k = 0; k < 3; k++) if (insideWedge(eHost, tHost, idx[3 * tRay + k]) && found.depth > worst) { worst = found.depth; face = found.face; other = tRay; }
      }
    };
    probe(e1, t1, e2, t2);
    // The rim of an open sheet bounds no wedge, so a hit beyond it proves nothing either way.
    const open1 = e1 >= 0 && edgeKind[e1] === 1, open2 = e2 >= 0 && edgeKind[e2] === 1;
    const hit1 = worst >= 0;
    if (hit1 && !open1) { found.depth = worst; found.face = face; found.other = other; return LOCAL.INSIDE; }
    worst = -1;
    probe(e2, t2, e1, t1);
    if (worst >= 0 && !open2) { found.depth = worst; found.face = face; found.other = other; return LOCAL.INSIDE; }
    return hit1 || worst >= 0 ? LOCAL.UNKNOWN : LOCAL.APART;
  }

  /** Triangles meeting at a located point of triangle t. */
  function facesAt(kind, at, t) {
    if (kind === LOC.FACE) return [t];
    if (kind === LOC.EDGE) { const e = triEdge[3 * t + at]; return Array.from(edgeSlots.subarray(edgeStart[e], edgeStart[e + 1]), triOf); }
    const v = idx[3 * t + at];
    return vertTris.subarray(vertStart[v], vertStart[v + 1]);
  }

  /** Can test 2 be used at this point? Needs a simple fan. */
  function simpleAt(kind, at, t) {
    if (kind === LOC.FACE) return true;
    if (kind === LOC.EDGE) return edgeKind[triEdge[3 * t + at]] < 2;
    return starKind(mesh, idx[3 * t + at], starCache) !== 0;
  }

  /** Link corners of vertex w, as [a, b] per face in outward order. */
  function link(w) {
    const out = [];
    for (let i = vertStart[w]; i < vertStart[w + 1]; i++) {
      const t = vertTris[i];
      const k = idx[3 * t] === w ? 0 : idx[3 * t + 1] === w ? 1 : 2;
      out.push([idx[3 * t + ((k + 1) % 3)], idx[3 * t + ((k + 2) % 3)]]);
    }
    return out;
  }

  /**
   * For a vertex whose star lies in a closed half-space: 1 when the material
   * fills the part inside that half-space (a tip), -1 when it fills the rest (a
   * dimple), 0 when that is not clear. `inward` points into the half-space.
   *
   * The material cuts a polygon out of a small sphere around w. Its area is the
   * angle excess, 2 pi minus the sum of the signed bends across the edges, and a
   * polygon inside a hemisphere has less than half the sphere's area.
   */
  function tipSense(w, inward) {
    const kind = starKind(mesh, w, starCache), x = P[w];
    if (kind === 0) return 0;
    const next = new Map(), faces = [];
    for (let i = vertStart[w]; i < vertStart[w + 1]; i++) {
      const t = vertTris[i], k = idx[3 * t] === w ? 0 : idx[3 * t + 1] === w ? 1 : 2;
      const f = { t, a: idx[3 * t + ((k + 1) % 3)], b: idx[3 * t + ((k + 2) % 3)] };
      faces.push(f); next.set(f.a, f);
    }
    if (kind === 2) {
      // The rim of an open sheet encloses nothing. Its faces must all look away from the half-space.
      const down = faces.every(({ t }) => normal[3 * t] * inward[0] + normal[3 * t + 1] * inward[1] + normal[3 * t + 2] * inward[2] < 0);
      return down ? 1 : 0;
    }
    let bend = 0;
    for (const { t, b } of faces) {
      const u = next.get(b).t, m = 3 * t, n = 3 * u;
      const e = [P[b][0] - x[0], P[b][1] - x[1], P[b][2] - x[2]], l = Math.hypot(...e);
      const cx = normal[m + 1] * normal[n + 2] - normal[m + 2] * normal[n + 1], cy = normal[m + 2] * normal[n] - normal[m] * normal[n + 2], cz = normal[m] * normal[n + 1] - normal[m + 1] * normal[n];
      const dot = normal[m] * normal[n] + normal[m + 1] * normal[n + 1] + normal[m + 2] * normal[n + 2];
      bend += Math.atan2(-(cx * e[0] + cy * e[1] + cz * e[2]) / l, dot);
    }
    return bend > 1e-9 ? 1 : bend < -1e-9 ? -1 : 0;
  }

  const faceNormal = (t, sign = 1) => [sign * normal[3 * t], sign * normal[3 * t + 1], sign * normal[3 * t + 2]];

  /** A face standing for the whole star of v when that star is one flat disc, or a flat piece at the rim of an open sheet, else -1. */
  function flatStar(v) {
    if (starKind(mesh, v, starCache) === 0) return -1;
    const t = vertTris[vertStart[v]];
    for (const face of link(v)) for (const a of face) if (planeSign(t, a) !== 0) return -1;
    for (let i = vertStart[v]; i < vertStart[v + 1]; i++) {
      const u = 3 * vertTris[i], n = normal;
      if (!(n[u] * n[3 * t] + n[u + 1] * n[3 * t + 1] + n[u + 2] * n[3 * t + 2] > 0)) return -1;
    }
    return t;
  }

  /** Test 3. APART when a plane through the point provably separates the two solids. */
  function isolatedPoint(k1, at1, t1, k2, at2, t2) {
    if (!simpleAt(k1, at1, t1) || !simpleAt(k2, at2, t2)) return LOCAL.UNKNOWN;
    if (k1 === LOC.FACE && k2 === LOC.VERTEX) return tipOnFace(t1, idx[3 * t2 + at2]);
    if (k2 === LOC.FACE && k1 === LOC.VERTEX) return tipOnFace(t2, idx[3 * t1 + at1]);
    if (k1 === LOC.EDGE && k2 === LOC.VERTEX) return tipOnEdge(triEdge[3 * t1 + at1], idx[3 * t2 + at2]);
    if (k2 === LOC.EDGE && k1 === LOC.VERTEX) return tipOnEdge(triEdge[3 * t2 + at2], idx[3 * t1 + at1]);
    if (k1 === LOC.EDGE && k2 === LOC.EDGE) return edgeOnEdge(triEdge[3 * t1 + at1], triEdge[3 * t2 + at2]);
    if (k1 === LOC.VERTEX && k2 === LOC.VERTEX) return tipOnTip(idx[3 * t1 + at1], idx[3 * t2 + at2]);
    return LOCAL.UNKNOWN;
  }

  function tipOnFace(t, w) {
    let depth = 0;
    for (const [a, b] of link(w)) for (const v of [a, b]) {
      const s = planeSign(t, v);
      if (s === 0) return LOCAL.UNKNOWN;
      if (s < 0) depth = Math.max(depth, Math.abs(planeDistance(mesh, t, P[v])));
    }
    if (depth > 0) { found.depth = depth; found.face = t; return LOCAL.INSIDE; }
    return tipSense(w, faceNormal(t)) > 0 ? LOCAL.APART : LOCAL.UNKNOWN;
  }

  function tipOnEdge(e, w) {
    const k = dihedral(e);
    if (k > 0 || edgeKind[e] !== 0) return LOCAL.UNKNOWN;
    if (k === 0) return tipOnFace(triOf(edgeSlots[edgeStart[e]]), w); // coplanar faces act as one
    const f0 = mesh.edgeVertices[2 * e], f1 = mesh.edgeVertices[2 * e + 1];
    const sa = edgeSlots[edgeStart[e]], sb = edgeSlots[edgeStart[e] + 1];
    const own = [third(sa), third(sb)];
    const theirs = [...new Set(link(w).flat())];
    const na = faceNormal(triOf(sa)), nb = faceNormal(triOf(sb));
    if (tipSense(w, na.map((x, i) => x + nb[i])) <= 0) return LOCAL.UNKNOWN; // edge is convex, so this points towards w
    // A separating plane through the edge line can be turned until it meets a corner of either cone.
    for (const y of [...own, ...theirs]) {
      if (posId[y] === posId[f0] || posId[y] === posId[f1]) continue;
      const side = (v) => orient3d(P[f0], P[f1], P[y], P[v]);
      const s1 = own.map(side), s2 = theirs.map(side);
      for (const g of [1, -1]) {
        if (!s1.every((s) => s * g <= 0) || !s2.every((s) => s * g >= 0)) continue;
        if (s1.every((s) => s === 0) && s2.every((s) => s === 0)) continue;
        return LOCAL.APART;
      }
    }
    return LOCAL.UNKNOWN;
  }

  function edgeOnEdge(e, f) {
    // Two strictly convex ridges crossing at a point: the plane through both edge lines must separate them.
    if (edgeKind[e] !== 0 || edgeKind[f] !== 0 || dihedral(e) !== -1 || dihedral(f) !== -1) return LOCAL.UNKNOWN;
    const a = mesh.edgeVertices[2 * e], b = mesh.edgeVertices[2 * e + 1], c = mesh.edgeVertices[2 * f];
    const side = (slot) => orient3d(P[a], P[b], P[c], P[third(slot)]);
    const e0 = side(edgeSlots[edgeStart[e]]), e1 = side(edgeSlots[edgeStart[e] + 1]);
    const f0 = side(edgeSlots[edgeStart[f]]), f1 = side(edgeSlots[edgeStart[f] + 1]);
    return e0 !== 0 && e0 === e1 && f0 === f1 && f0 === -e0 ? LOCAL.APART : LOCAL.UNKNOWN;
  }

  function tipOnTip(v, w) {
    const flatV = flatStar(v), flatW = flatStar(w);
    if (flatV >= 0 && flatW >= 0) return LOCAL.UNKNOWN;
    for (const [face, own, tip] of [[flatV, v, w], [flatW, w, v]]) {
      if (face < 0) continue;
      const r = tipOnFace(face, tip);
      // A flat piece at the rim of an open sheet fills only part of its plane. The tip may pass beside it.
      if (r !== LOCAL.INSIDE || starKind(mesh, own, starCache) === 1) return r;
    }
    // A plane that separates two polyhedral cones can be turned until it holds
    // two of their edges, so trying all pairs of edges misses none. Weak
    // separation is enough: interiors on opposite sides cannot overlap.
    const x = P[v], A = [...new Set(link(v).flat())], B = [...new Set(link(w).flat())], all = [...A, ...B];
    if (all.length > 40) return LOCAL.UNKNOWN;
    for (let i = 1; i < all.length; i++) for (let j = 0; j < i; j++) {
      const p = P[all[i]], q = P[all[j]];
      let g = 0, ok = true;
      for (let k = 0; k < all.length && ok; k++) {
        if (k === i || k === j) continue;
        const s = orient3d(x, p, q, P[all[k]]) * (k < A.length ? -1 : 1);
        if (s === 0) continue;
        if (g === 0) g = s; else if (s !== g) ok = false;
      }
      if (!ok || g === 0) continue;
      const a = [p[0] - x[0], p[1] - x[1], p[2] - x[2]], b = [q[0] - x[0], q[1] - x[1], q[2] - x[2]];
      const n = [g * (a[1] * b[2] - a[2] * b[1]), g * (a[2] * b[0] - a[0] * b[2]), g * (a[0] * b[1] - a[1] * b[0])]; // towards w's side
      if (tipSense(w, n) > 0 && tipSense(v, n.map((c) => -c)) > 0) return LOCAL.APART;
    }
    return LOCAL.UNKNOWN;
  }

  return { segmentSides, isolatedPoint, facesAt, simpleAt, found };
}
