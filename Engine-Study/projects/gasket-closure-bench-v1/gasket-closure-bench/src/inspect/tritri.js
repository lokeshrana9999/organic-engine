// Exact relation between two triangles. Every topological answer comes from
// predicate signs. Floating point only places the reported witness points.
import { orient2d, orient3d, orient3dFilter } from './predicates.js';

export const REL = { DISJOINT: 0, POINT: 1, SEGMENT: 2, CROSS: 3, AREA: 4 };
export const LOC = { FACE: 0, EDGE: 1, VERTEX: 2 };
const NEXT = [1, 2, 0];

/**
 * Relations between closed triangles t1 and t2 of `mesh`:
 *   DISJOINT  no common point
 *   POINT     exactly one common point
 *   SEGMENT   a common segment, and one triangle stays on one side of the other's plane
 *   CROSS     a common segment with both triangles strictly on both sides
 *   AREA      coplanar with overlapping interiors
 * Details of the last call are left in `R`.
 */
export function createRelator(mesh) {
  const { P, idx, posId, axis, axisSign } = mesh;
  const s1 = new Int8Array(3), s2 = new Int8Array(3);
  const o12 = new Int8Array(9), o21 = new Int8Array(9); // [edge * 3 + vertex of the other triangle]
  const R = {
    coplanar: false, opposing: false,
    kind1: 0, at1: 0, kind2: 0, at2: 0, // POINT: where the point lies on each triangle (LOC, local index)
    edge1: -1, edge2: -1,               // SEGMENT: local edge carrying it, -1 when it runs through the interior
    mask1: 0, mask2: 0,                 // AREA: edges of t1 through the interior of t2, and the reverse
    collinear: 0,                       // AREA: bit 3*k1+k2 for edges overlapping along a line
    s1, s2, o12, o21,
  };

  /** Side of vertex v against triangle t: +1 in front (outside the material), 0 exactly in the plane. */
  function planeSign(t, v) {
    const a = idx[3 * t], b = idx[3 * t + 1], c = idx[3 * t + 2], p = posId[v];
    if (posId[a] === p || posId[b] === p || posId[c] === p) return 0;
    return orient3d(P[a], P[b], P[c], P[v]);
  }

  /** In-plane side of v against edge k of t, +1 inside. `ax`, `sign` give the projection and t's orientation in it. */
  function edgeSign(t, k, v, ax, sign) {
    const a = idx[3 * t + k], b = idx[3 * t + NEXT[k]], p = posId[v];
    if (posId[a] === p || posId[b] === p) return 0;
    return sign * orient2d(P[a], P[b], P[v], ax);
  }

  function lineSign(a, b, c, d) {
    const pa = posId[a], pb = posId[b], pc = posId[c], pd = posId[d];
    if (pa === pc || pa === pd || pb === pc || pb === pd) return 0;
    return orient3d(P[a], P[b], P[c], P[d]);
  }

  let locKind = 0, locAt = 0;
  /** Locate v, known to lie in the plane of t. False when outside the closed triangle. */
  function locate(t, v) {
    const ax = axis[t], sg = axisSign[t];
    const e0 = edgeSign(t, 0, v, ax, sg); if (e0 < 0) return false;
    const e1 = edgeSign(t, 1, v, ax, sg); if (e1 < 0) return false;
    const e2 = edgeSign(t, 2, v, ax, sg); if (e2 < 0) return false;
    setLocation(e0, e1, e2);
    return true;
  }
  function setLocation(e0, e1, e2) {
    const zeros = (e0 === 0) + (e1 === 0) + (e2 === 0);
    if (zeros === 0) { locKind = LOC.FACE; locAt = 0; }
    else if (zeros === 1) { locKind = LOC.EDGE; locAt = e0 === 0 ? 0 : e1 === 0 ? 1 : 2; }
    else { locKind = LOC.VERTEX; locAt = e0 !== 0 ? 2 : e1 !== 0 ? 0 : 1; } // corner opposite the non-zero edge
  }

  /** Corner alone on its strict side, given signs that are not a lone touching vertex. */
  const apexOf = (s) => {
    const pos = (s[0] > 0) + (s[1] > 0) + (s[2] > 0);
    const want = pos === 1 ? 1 : -1;
    return s[0] === want ? 0 : s[1] === want ? 1 : 2;
  };
  /** Index of the vertex when the section with the other plane is that single vertex, else -1. */
  const loneVertex = (s) => {
    const z = (s[0] === 0) + (s[1] === 0) + (s[2] === 0);
    if (z !== 1 || s[0] + s[1] + s[2] === 0) return -1;
    return s[0] === 0 ? 0 : s[1] === 0 ? 1 : 2;
  };
  const edgeBetween = (a, b) => (NEXT[a] === b ? a : b);

  /** planeSign when the float filter certifies it, else NaN. */
  function quickSign(t, v) {
    const a = idx[3 * t], b = idx[3 * t + 1], c = idx[3 * t + 2], p = posId[v];
    if (posId[a] === p || posId[b] === p || posId[c] === p) return 0;
    return orient3dFilter(P[a], P[b], P[c], P[v]);
  }

  /** Is every vertex of t2 strictly outside one edge of t1, seen along t1's projection axis? Then they are disjoint. */
  function beside(t1, t2) {
    const ax = axis[t1], sg = axisSign[t1], i2 = 3 * t2;
    for (let k = 0; k < 3; k++) {
      if (edgeSign(t1, k, idx[i2], ax, sg) < 0 && edgeSign(t1, k, idx[i2 + 1], ax, sg) < 0 && edgeSign(t1, k, idx[i2 + 2], ax, sg) < 0) return true;
    }
    return false;
  }

  function relate(t1, t2) {
    R.coplanar = false;
    const i1 = 3 * t1, i2 = 3 * t2;
    // Coplanar neighbourhoods defeat the plane filter. Most of those pairs lie
    // side by side, which the cheaper 2D signs settle just as exactly.
    const q0 = quickSign(t1, idx[i2]), q1 = quickSign(t1, idx[i2 + 1]), q2 = quickSign(t1, idx[i2 + 2]);
    if (q0 === q1 && q1 === q2 && q0 !== 0) return REL.DISJOINT;
    if (q0 + q1 + q2 !== q0 + q1 + q2 && (beside(t1, t2) || beside(t2, t1))) return REL.DISJOINT;
    s2[0] = planeSign(t1, idx[i2]); s2[1] = planeSign(t1, idx[i2 + 1]); s2[2] = planeSign(t1, idx[i2 + 2]);
    if (s2[0] === s2[1] && s2[1] === s2[2]) return s2[0] === 0 ? relateCoplanar(t1, t2) : REL.DISJOINT;
    s1[0] = planeSign(t2, idx[i1]); s1[1] = planeSign(t2, idx[i1 + 1]); s1[2] = planeSign(t2, idx[i1 + 2]);
    if (s1[0] === s1[1] && s1[1] === s1[2] && s1[0] !== 0) return REL.DISJOINT;

    const v2 = loneVertex(s2);
    if (v2 >= 0) {
      if (!locate(t1, idx[i2 + v2])) return REL.DISJOINT;
      R.kind1 = locKind; R.at1 = locAt; R.kind2 = LOC.VERTEX; R.at2 = v2;
      return REL.POINT;
    }
    const v1 = loneVertex(s1);
    if (v1 >= 0) {
      if (!locate(t2, idx[i1 + v1])) return REL.DISJOINT;
      R.kind2 = locKind; R.at2 = locAt; R.kind1 = LOC.VERTEX; R.at1 = v1;
      return REL.POINT;
    }

    // Both triangles meet the common line of the planes in an interval of
    // positive length. Each interval end lies on an edge leaving the apex. The
    // orientation of two such edges orders their hits along the line with one
    // fixed (unknown) sign: all four equal and non-zero means disjoint
    // intervals, a single zero without sign change means a common end point.
    const p1 = apexOf(s1), p2 = apexOf(s2);
    const a = idx[i1 + p1], b = idx[i2 + p2];
    let pos = 0, neg = 0, zeroA = -1, zeroB = -1;
    for (let i = 1; i < 3; i++) for (let j = 1; j < 3; j++) {
      const x = (p1 + i) % 3, y = (p2 + j) % 3;
      const s = lineSign(a, idx[i1 + x], b, idx[i2 + y]);
      if (s > 0) pos++; else if (s < 0) neg++; else { zeroA = x; zeroB = y; }
    }
    if (pos === 0 || neg === 0) {
      if (zeroA < 0) return REL.DISJOINT;
      if (s1[zeroA] === 0) { R.kind1 = LOC.VERTEX; R.at1 = zeroA; } else { R.kind1 = LOC.EDGE; R.at1 = edgeBetween(p1, zeroA); }
      if (s2[zeroB] === 0) { R.kind2 = LOC.VERTEX; R.at2 = zeroB; } else { R.kind2 = LOC.EDGE; R.at2 = edgeBetween(p2, zeroB); }
      return REL.POINT;
    }
    const flat1 = s1[NEXT[p1]] === 0 && s1[NEXT[NEXT[p1]]] === 0;
    const flat2 = s2[NEXT[p2]] === 0 && s2[NEXT[NEXT[p2]]] === 0;
    if (!flat1 && !flat2) return REL.CROSS;
    R.edge1 = flat1 ? NEXT[p1] : -1;
    R.edge2 = flat2 ? NEXT[p2] : -1;
    return REL.SEGMENT;
  }

  /** Do two exactly collinear edges share a positive length? Exact coordinate comparison. */
  function edgesOverlap(a, b, c, d) {
    const A = P[a], B = P[b], C = P[c], D = P[d];
    let k = 0, best = -1;
    for (let i = 0; i < 3; i++) { const e = Math.abs(A[i] - B[i]); if (e > best) { best = e; k = i; } }
    return Math.max(Math.min(A[k], B[k]), Math.min(C[k], D[k])) < Math.min(Math.max(A[k], B[k]), Math.max(C[k], D[k]));
  }

  function relateCoplanar(t1, t2) {
    R.coplanar = true;
    const i1 = 3 * t1, i2 = 3 * t2, ax = axis[t1], g1 = axisSign[t1];
    const g2 = orient2d(P[idx[i2]], P[idx[i2 + 1]], P[idx[i2 + 2]], ax);
    R.opposing = g1 !== g2;
    // Two convex polygons have disjoint interiors exactly when the line of one
    // of their edges weakly separates them.
    let apart = false;
    for (let k = 0; k < 3; k++) {
      let inside1 = false, inside2 = false;
      for (let v = 0; v < 3; v++) {
        if ((o12[3 * k + v] = edgeSign(t1, k, idx[i2 + v], ax, g1)) > 0) inside1 = true;
        if ((o21[3 * k + v] = edgeSign(t2, k, idx[i1 + v], ax, g2)) > 0) inside2 = true;
      }
      if (!inside1 || !inside2) apart = true;
    }
    let col = 0, c1 = -1, c2 = -1;
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) {
      if (o12[3 * k + j] !== 0 || o12[3 * k + NEXT[j]] !== 0) continue;
      if (edgesOverlap(idx[i1 + k], idx[i1 + NEXT[k]], idx[i2 + j], idx[i2 + NEXT[j]])) { col |= 1 << (3 * k + j); c1 = k; c2 = j; }
    }
    R.collinear = col;
    if (!apart) {
      R.mask1 = 0; R.mask2 = 0;
      for (let k = 0; k < 3; k++) {
        if (throughInterior(o21, o12, k)) R.mask1 |= 1 << k;
        if (throughInterior(o12, o21, k)) R.mask2 |= 1 << k;
      }
      return REL.AREA;
    }
    if (col) { R.edge1 = c1; R.edge2 = c2; return REL.SEGMENT; }
    for (let v = 0; v < 3; v++) {
      if (o12[v] >= 0 && o12[3 + v] >= 0 && o12[6 + v] >= 0) {
        setLocation(o12[v], o12[3 + v], o12[6 + v]);
        R.kind1 = locKind; R.at1 = locAt; R.kind2 = LOC.VERTEX; R.at2 = v;
        return REL.POINT;
      }
      if (o21[v] >= 0 && o21[3 + v] >= 0 && o21[6 + v] >= 0) {
        setLocation(o21[v], o21[3 + v], o21[6 + v]);
        R.kind2 = locKind; R.at2 = locAt; R.kind1 = LOC.VERTEX; R.at1 = v;
        return REL.POINT;
      }
    }
    return REL.DISJOINT;
  }

  /**
   * Does edge k of one coplanar triangle meet the open interior of the other?
   * `host` holds the other's edges against this triangle's vertices, `own` this
   * triangle's edges against the other's vertices.
   */
  function throughInterior(host, own, k) {
    for (let f = 0; f < 3; f++) if (host[3 * f + k] <= 0 && host[3 * f + NEXT[k]] <= 0) return false;
    const a = own[3 * k], b = own[3 * k + 1], c = own[3 * k + 2];
    return (a > 0 || b > 0 || c > 0) && (a < 0 || b < 0 || c < 0);
  }

  /** Exact coplanarity of two non-degenerate triangles. */
  const isCoplanar = (t1, t2) => planeSign(t1, idx[3 * t2]) === 0 && planeSign(t1, idx[3 * t2 + 1]) === 0 && planeSign(t1, idx[3 * t2 + 2]) === 0;

  return { relate, planeSign, edgeSign, edgesOverlap, isCoplanar, R };
}

/**
 * Overlap polygon of two exactly coplanar triangles whose interiors overlap.
 * Call directly after relate() returned AREA: the exact signs in R decide which
 * original corners are kept. New points are rounded intersections.
 */
export function overlapPolygon(mesh, t1, t2, R) {
  const { P, idx, posId, axis, axisSign } = mesh;
  const i1 = 3 * t1, i2 = 3 * t2;
  const a = P[idx[i1]], b = P[idx[i1 + 1]], c = P[idx[i1 + 2]];
  const p0 = posId[idx[i1]], p1 = posId[idx[i1 + 1]], p2 = posId[idx[i1 + 2]];
  const q0 = posId[idx[i2]], q1 = posId[idx[i2 + 1]], q2 = posId[idx[i2 + 2]];
  if ((p0 === q0 || p0 === q1 || p0 === q2) && (p1 === q0 || p1 === q1 || p1 === q2) && (p2 === q0 || p2 === q1 || p2 === q2)) return [a, b, c];
  const u = (axis[t1] + 1) % 3, v = (axis[t1] + 2) % 3, sg = axisSign[t1];
  let poly = [P[idx[i2]], P[idx[i2 + 1]], P[idx[i2 + 2]]];
  let corner = [0, 1, 2]; // corner of t2, or -1 for a computed point
  for (let k = 0; k < 3 && poly.length; k++) {
    const e = P[idx[i1 + k]], f = P[idx[i1 + NEXT[k]]];
    const side = poly.map((p, i) => {
      if (corner[i] >= 0 && R.o12[3 * k + corner[i]] === 0) return 0;
      return sg * ((f[u] - e[u]) * (p[v] - e[v]) - (f[v] - e[v]) * (p[u] - e[u]));
    });
    const out = [], outCorner = [];
    for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length, si = side[i], sj = side[j];
      if (si >= 0) { out.push(poly[i]); outCorner.push(corner[i]); }
      if ((si > 0 && sj < 0) || (si < 0 && sj > 0)) {
        const w = si / (si - sj), p = poly[i], q = poly[j];
        out.push([p[0] + w * (q[0] - p[0]), p[1] + w * (q[1] - p[1]), p[2] + w * (q[2] - p[2])]);
        outCorner.push(-1);
      }
    }
    poly = out; corner = outCorner;
  }
  return poly;
}

export function polygonArea(poly) {
  if (poly.length < 3) return 0;
  let x = 0, y = 0, z = 0;
  const o = poly[0];
  for (let i = 1; i + 1 < poly.length; i++) {
    const p = poly[i], q = poly[i + 1];
    const ux = p[0] - o[0], uy = p[1] - o[1], uz = p[2] - o[2], vx = q[0] - o[0], vy = q[1] - o[1], vz = q[2] - o[2];
    x += uy * vz - uz * vy; y += uz * vx - ux * vz; z += ux * vy - uy * vx;
  }
  return Math.hypot(x, y, z) / 2;
}
