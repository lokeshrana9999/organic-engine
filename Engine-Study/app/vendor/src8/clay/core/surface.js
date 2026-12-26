import { D, canonicalAnchor } from './anchors.js';
import { topologyOf } from './topology.js';

// Loop limit surface, evaluated exactly at any dyadic anchor.
// Regular neighbourhoods are quartic box-spline patches (borders use reflected phantom points, which reproduce
// the cubic B-spline border rule). Around irregular vertices and tagged corners we subdivide locally until the
// anchor lies in a regular patch or on the irregular vertex, where the limit masks apply.

const INTERIOR = 0, BORDER = 1, CORNER = 2;

const beta = (n) => { const c = 3 / 8 + Math.cos((2 * Math.PI) / n) / 4; return (5 / 8 - c * c) / n; };

// Basis values and the two directional derivatives, in the point order used by patchPoints().
function basis(b0, b1, b2, B, B1, B2) {
  const b = [b0, b1, b2];
  for (let c = 0; c < 3; c++) {
    const n = (c + 1) % 3, p = (c + 2) % 3;
    const u = b[c], v = b[n], w = b[p];
    const u2 = u * u, u3 = u2 * u, v2 = v * v, w2 = w * w, v3 = v2 * v, w3 = w2 * w;
    // corner vertex
    setB(B, B1, B2, c, c,
      6 * u3 * u + 24 * u3 * (v + w) + 24 * u2 * (v2 + w2) + 60 * u2 * v * w + 8 * u * (v3 + w3) + 36 * u * v * w * (v + w) + v2 * v2 + w2 * w2 + 6 * v * w * (v2 + w2) + 12 * v2 * w2,
      24 * u3 + 72 * u2 * (v + w) + 48 * u * (v2 + w2) + 120 * u * v * w + 8 * (v3 + w3) + 36 * v * w * (v + w),
      24 * u3 + 60 * u2 * w + 48 * u2 * v + 36 * u * w2 + 72 * u * v * w + 24 * u * v2 + 6 * w3 + 24 * v * w2 + 18 * v2 * w + 4 * v3,
      24 * u3 + 60 * u2 * v + 48 * u2 * w + 36 * u * v2 + 72 * u * v * w + 24 * u * w2 + 6 * v3 + 24 * w * v2 + 18 * w2 * v + 4 * w3);
    // point across the edge c -> next; third coordinate is w
    setB(B, B1, B2, 3 + c, c,
      u3 * u + 6 * u3 * v + 12 * u2 * v2 + 6 * u * v3 + v2 * v2 + 2 * u3 * w + 6 * u2 * v * w + 6 * u * v2 * w + 2 * v3 * w,
      4 * u3 + 18 * u2 * v + 24 * u * v2 + 6 * v3 + 6 * u2 * w + 12 * u * v * w + 6 * v2 * w,
      6 * u3 + 24 * u2 * v + 18 * u * v2 + 4 * v3 + 6 * u2 * w + 12 * u * v * w + 6 * v2 * w,
      2 * u3 + 6 * u2 * v + 6 * u * v2 + 2 * v3);
    // the two points touching only this corner
    setB(B, B1, B2, 6 + 2 * c, c, u3 * u + 2 * u3 * w, 4 * u3 + 6 * u2 * w, 0, 2 * u3);
    setB(B, B1, B2, 7 + 2 * c, c, u3 * u + 2 * u3 * v, 4 * u3 + 6 * u2 * v, 2 * u3, 0);
  }
}
const g3 = [0, 0, 0];
function setB(B, B1, B2, i, c, val, du, dv, dw) {
  g3[c] = du; g3[(c + 1) % 3] = dv; g3[(c + 2) % 3] = dw;
  B[i] = val / 12;
  B1[i] = (g3[1] - g3[0]) / 12;
  B2[i] = (g3[2] - g3[0]) / 12;
}

// Extends an open regular ring [r0..r3] with the two reflected phantom points, giving six neighbours.
function closedRing(node, corner) {
  const { v, ring, at, kind } = corner;
  const P = node.pts, pt = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
  const pts = ring.map(pt);
  if (kind === BORDER) {
    const o = pt(v), refl = (a, b) => [a[0] + o[0] - b[0], a[1] + o[1] - b[1], a[2] + o[2] - b[2]];
    pts.push(refl(pts[3], pts[2]), refl(pts[0], pts[1]));
  }
  return Array.from({ length: 6 }, (_, k) => pts[(at + k) % 6]);
}

function patchPoints(node) {
  const R = node.corners.map((c) => closedRing(node, c));
  const out = new Float64Array(36);
  for (let c = 0; c < 3; c++) {
    const v = node.corners[c].v;
    out.set(node.pts.subarray(3 * v, 3 * v + 3), 3 * c);
    out.set(R[c][5], 9 + 3 * c);
    out.set(R[c][3], 18 + 6 * c);
    out.set(R[c][4], 21 + 6 * c);
  }
  return out;
}

const regularCorner = (c) => (c.kind === INTERIOR && c.ring.length === 6) || (c.kind === BORDER && c.ring.length === 4);

function makeNode(pts, corners) {
  const node = { pts, corners, patch: null, kids: null };
  if (corners.every(regularCorner)) node.patch = patchPoints(node);
  return node;
}

// One step of Loop subdivision restricted to the one-ring of a face; child k < 3 keeps corner k, child 3 is the middle.
function childNode(node, k) {
  const { pts: P, corners: C } = node;
  const out = [], index = new Map();
  const add = (key, fn) => {
    let i = index.get(key);
    if (i === undefined) { i = out.length / 3; index.set(key, i); for (let c = 0; c < 3; c++) out.push(fn(c)); }
    return i;
  };
  const vertexPoint = (ci) => {
    const { v, ring, kind } = C[ci];
    return add(`v${v}`, (c) => {
      const p = P[3 * v + c];
      if (kind === CORNER) return p;
      if (kind === BORDER) return 0.75 * p + 0.125 * (P[3 * ring[0] + c] + P[3 * ring[ring.length - 1] + c]);
      const n = ring.length, b = beta(n);
      let s = 0; for (const r of ring) s += P[3 * r + c];
      return (1 - n * b) * p + b * s;
    });
  };
  const edgePoint = (ci, i) => {
    const { v, ring, kind } = C[ci], n = ring.length, w = ring[((i % n) + n) % n];
    i = ((i % n) + n) % n;
    return add(v < w ? `${v},${w}` : `${w},${v}`, (c) => {
      const s = P[3 * v + c] + P[3 * w + c];
      if (kind !== INTERIOR && (i === 0 || i === n - 1)) return 0.5 * s;
      return 0.375 * s + 0.125 * (P[3 * ring[(i + 1) % n] + c] + P[3 * ring[(i + n - 1) % n] + c]);
    });
  };
  // Ring of the new vertex on edge ci -> ci+1, counter-clockwise starting at the far endpoint.
  const edgeCorner = (ci) => {
    const a = C[ci], cn = (ci + 1) % 3, b = C[cn];
    const v = edgePoint(ci, a.at);
    const ring = [vertexPoint(cn), edgePoint(cn, b.at), edgePoint(ci, a.at + 1), vertexPoint(ci)];
    const border = a.kind !== INTERIOR && a.at === 0; // the face edge is the first spoke of an open ring
    if (!border) ring.push(edgePoint(ci, a.at - 1), edgePoint(cn, b.at + 2));
    return { v, kind: border ? BORDER : INTERIOR, ring };
  };
  const keep = (ci) => ({ v: vertexPoint(ci), kind: C[ci].kind, ring: C[ci].ring.map((_, i) => edgePoint(ci, i)), at: C[ci].at });
  const aim = (corner, next) => ({ ...corner, at: corner.ring.indexOf(next.v) });
  let cs;
  if (k < 3) {
    const a = keep(k), b = edgeCorner(k), c = edgeCorner((k + 2) % 3);
    cs = [a, aim(b, c), aim(c, a)];
  } else {
    const a = edgeCorner(1), b = edgeCorner(2), c = edgeCorner(0);
    cs = [aim(a, b), aim(b, c), aim(c, a)];
  }
  return makeNode(Float64Array.from(out), cs);
}

// Limit position and (unnormalised) normal at a control vertex.
function limitAtVertex(node, ci, S, N) {
  const { v, ring, kind } = node.corners[ci], P = node.pts, n = ring.length;
  const t1 = [0, 0, 0], t2 = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const p = P[3 * v + c], first = P[3 * ring[0] + c], last = P[3 * ring[n - 1] + c];
    if (kind === INTERIOR) {
      const chi = 1 / (3 / (8 * beta(n)) + n);
      let s = 0;
      for (let i = 0; i < n; i++) {
        const r = P[3 * ring[i] + c]; s += r;
        t1[c] += Math.cos((2 * Math.PI * i) / n) * r;
        t2[c] += Math.sin((2 * Math.PI * i) / n) * r;
      }
      S[c] = (1 - n * chi) * p + chi * s;
    } else if (kind === CORNER) {
      S[c] = p; t1[c] = first - p; t2[c] = last - p;
    } else {
      S[c] = (4 * p + first + last) / 6;
      t1[c] = first - last;
      if (n === 2) t2[c] = first + last - 2 * p;
      else {
        // left eigenvector of the interior mode sin(i*theta) of the border subdivision matrix
        const th = Math.PI / (n - 1);
        let s = 0, q = 0;
        for (let i = 1; i < n - 1; i++) { const w = Math.sin(i * th); s += w; q += w * P[3 * ring[i] + c]; }
        const a0 = n === 3 ? 0 : (Math.sin(th) - s) / (1 + 2 * Math.cos(th));
        t2[c] = q + a0 * (first + last) - (s + 2 * a0) * p;
      }
    }
  }
  N[0] = t1[1] * t2[2] - t1[2] * t2[1];
  N[1] = t1[2] * t2[0] - t1[0] * t2[2];
  N[2] = t1[0] * t2[1] - t1[1] * t2[0];
}

export function createSurface(input) {
  const topo = topologyOf(input);
  const nodes = new Array(topo.nF).fill(null);
  const B = new Float64Array(12), B1 = new Float64Array(12), B2 = new Float64Array(12);

  function rootNode(f) {
    const local = new Map(), pts = [];
    const loc = (v) => {
      let i = local.get(v);
      if (i === undefined) { i = local.size; local.set(v, i); pts.push(topo.pos[3 * v], topo.pos[3 * v + 1], topo.pos[3 * v + 2]); }
      return i;
    };
    const corners = [0, 1, 2].map((c) => {
      const v = topo.tri[3 * f + c], r = topo.rings[v];
      return {
        v: loc(v), kind: topo.isCorner[v] ? CORNER : topo.isBorder[v] ? BORDER : INTERIOR,
        ring: r.ring.map(loc), at: r.faces.indexOf(3 * f + c),
      };
    });
    return makeNode(Float64Array.from(pts), corners);
  }

  // Evaluates the patch of `face` directly; callers pass canonical anchors. Writes S and unit N at offset o.
  function evalInto(face, b0, b1, b2, S, N, o) {
    let node = nodes[face] ?? (nodes[face] = rootNode(face));
    while (node.patch === null) {
      const c = b0 === D ? 0 : b1 === D ? 1 : b2 === D ? 2 : -1;
      if (c >= 0) { limitAtVertex(node, c, tS, tN); return finish(S, N, o); }
      let k;
      const h = D / 2;
      if (b0 >= h) { k = 0; b0 = 2 * b0 - D; b1 *= 2; b2 *= 2; }
      else if (b1 >= h) { k = 1; const t = 2 * b1 - D; b1 = 2 * b2; b2 = 2 * b0; b0 = t; }
      else if (b2 >= h) { k = 2; const t = 2 * b2 - D; b2 = 2 * b1; b1 = 2 * b0; b0 = t; }
      else { k = 3; b0 = D - 2 * b0; b1 = D - 2 * b1; b2 = D - 2 * b2; }
      node.kids ??= [null, null, null, null];
      node = node.kids[k] ?? (node.kids[k] = childNode(node, k));
    }
    basis(b0 / D, b1 / D, b2 / D, B, B1, B2);
    const P = node.patch;
    let x = 0, y = 0, z = 0, ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0;
    for (let i = 0, j = 0; i < 12; i++, j += 3) {
      const px = P[j], py = P[j + 1], pz = P[j + 2], w = B[i], wa = B1[i], wb = B2[i];
      x += w * px; y += w * py; z += w * pz;
      ax += wa * px; ay += wa * py; az += wa * pz;
      bx += wb * px; by += wb * py; bz += wb * pz;
    }
    tS[0] = x; tS[1] = y; tS[2] = z;
    tN[0] = ay * bz - az * by; tN[1] = az * bx - ax * bz; tN[2] = ax * by - ay * bx;
    return finish(S, N, o);
  }
  const tS = [0, 0, 0], tN = [0, 0, 0];
  function finish(S, N, o) {
    const l = Math.sqrt(tN[0] * tN[0] + tN[1] * tN[1] + tN[2] * tN[2]);
    S[o] = tS[0]; S[o + 1] = tS[1]; S[o + 2] = tS[2];
    N[o] = tN[0] / l; N[o + 1] = tN[1] / l; N[o + 2] = tN[2] / l;
    return l > 1e-300; // false: no tangent plane here; the NaN normal is reported by the caller, not patched
  }

  const canon = [0, 0, 0, 0];
  return {
    kind: 'clay-surface', topology: topo, evalInto,
    // Public: any integer anchor, canonicalised first. `ok` is false where the tangent plane degenerates.
    evaluate(anchor) {
      const { face, bary } = anchor;
      if (!Number.isInteger(face) || face < 0 || face >= topo.nF || !bary.every((b) => Number.isInteger(b) && b >= 0) || bary[0] + bary[1] + bary[2] !== D) throw new RangeError(`not a dyadic anchor: ${JSON.stringify(anchor)}`);
      canonicalAnchor(topo, face, bary[0], bary[1], bary[2], canon);
      const p = [0, 0, 0], n = [0, 0, 0];
      const ok = evalInto(canon[0], canon[1], canon[2], canon[3], p, n, 0);
      return { p, n, ok, anchor: { face: canon[0], bary: canon.slice(1) } };
    },
  };
}
