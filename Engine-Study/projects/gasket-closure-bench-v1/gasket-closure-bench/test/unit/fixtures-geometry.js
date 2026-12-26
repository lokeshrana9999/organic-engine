// Plain arithmetic for checking fixture meshes. Uses neither the inspector nor
// the fixture builder, so it can disagree with both.

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function read(snapshot) {
  const p = snapshot.arrays.positions.data, idx = snapshot.arrays.indices.data;
  const pts = Array.from({ length: p.length / 3 }, (_, v) => [p[3 * v], p[3 * v + 1], p[3 * v + 2]]);
  const tris = Array.from({ length: idx.length / 3 }, (_, i) => {
    const v = [idx[3 * i], idx[3 * i + 1], idx[3 * i + 2]];
    const P = v.map((k) => pts[k]);
    return { i, v, P, m: snapshot.arrays.materialIds.data[i], n: cross(sub(P[1], P[0]), sub(P[2], P[0])) };
  });
  return { pts, tris };
}

/** Edge use counts, winding conflicts, connected components and degenerate triangles. */
export function topology({ pts, tris }) {
  const edges = new Map(), parent = pts.map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
  let degenerate = 0;
  for (const { v, n } of tris) {
    if (Math.hypot(...n) < 1e-14) degenerate++;
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`;
      const e = edges.get(key) ?? [0, 0];
      e[a < b ? 0 : 1]++;
      edges.set(key, e);
      parent[find(a)] = find(b);
    }
  }
  const all = [...edges.values()];
  return {
    boundary: all.filter(([a, b]) => a + b === 1).length,
    nonManifold: all.filter(([a, b]) => a + b > 2).length,
    inconsistent: all.filter(([a, b]) => a + b === 2 && a !== 1).length,
    components: new Set(tris.map((t) => find(t.v[0]))).size,
    unused: pts.length - new Set(tris.flatMap((t) => t.v)).size,
    degenerate,
  };
}

/** Signed volume of a closed surface: positive when normals point outwards. */
export const volume = (tris) => tris.reduce((sum, { P }) => sum + dot(P[0], cross(P[1], P[2])) / 6, 0);

const boundsOf = (P) => [0, 1, 2].map((k) => [Math.min(P[0][k], P[1][k], P[2][k]), Math.max(P[0][k], P[1][k], P[2][k])]);

/** Triangle pairs without a common vertex where an edge pierces the other face by a clear margin. */
export function piercings({ tris }, margin = 1e-9) {
  const boxes = tris.map((t) => boundsOf(t.P));
  const order = tris.map((_, i) => i).sort((a, b) => boxes[a][0][0] - boxes[b][0][0]);
  const pierces = (S, T) => {
    const len = Math.hypot(...T.n), n = T.n.map((x) => x / len);
    const h = S.P.map((p) => dot(sub(p, T.P[0]), n));
    for (let k = 0; k < 3; k++) {
      const a = h[k], b = h[(k + 1) % 3];
      if (!((a > margin && b < -margin) || (a < -margin && b > margin))) continue;
      const u = a / (a - b), x = S.P[k].map((c, i) => c + u * (S.P[(k + 1) % 3][i] - c));
      if ([0, 1, 2].every((j) => {
        const e = sub(T.P[(j + 1) % 3], T.P[j]);
        return dot(cross(e, sub(x, T.P[j])), n) / Math.hypot(...e) > margin;
      })) return true;
    }
    return false;
  };
  const hits = [];
  for (let a = 0; a < order.length; a++) for (let b = a + 1; b < order.length; b++) {
    const i = order[a], j = order[b];
    if (boxes[j][0][0] > boxes[i][0][1]) break;
    if (boxes[i][1][0] > boxes[j][1][1] || boxes[j][1][0] > boxes[i][1][1] || boxes[i][2][0] > boxes[j][2][1] || boxes[j][2][0] > boxes[i][2][1]) continue;
    if (tris[i].v.some((v) => tris[j].v.includes(v))) continue;
    if (pierces(tris[i], tris[j]) || pierces(tris[j], tris[i])) hits.push([i, j]);
  }
  return hits;
}

const area2 = (P) => P.reduce((s, [x, y], i) => { const [u, v] = P[(i + 1) % P.length]; return s + x * v - u * y; }, 0) / 2;

/** Intersection of two convex polygons in the plane (Sutherland-Hodgman). */
export function clip(P, Q) {
  if (area2(Q) < 0) Q = [...Q].reverse();
  let out = P;
  for (let k = 0; k < Q.length && out.length; k++) {
    const a = Q[k], b = Q[(k + 1) % Q.length];
    const side = ([x, y]) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    const next = [];
    out.forEach((p, i) => {
      const q = out[(i + 1) % out.length], sp = side(p), sq = side(q);
      if (sp >= 0) next.push(p);
      if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) { const u = sp / (sp - sq); next.push([p[0] + u * (q[0] - p[0]), p[1] + u * (q[1] - p[1])]); }
    });
    out = next;
  }
  return out;
}

/** Overlap polygons, in (x, z), of opposing faces of two materials that lie exactly in the plane y = level. */
export function planarContact({ tris }, a, b, level = 0) {
  const flat = (m) => tris.filter((t) => t.m === m && t.P.every((p) => p[1] === level));
  const xz = (t) => t.P.map((p) => [p[0], p[2]]);
  const out = [];
  for (const s of flat(a)) for (const t of flat(b)) {
    if (s.n[1] * t.n[1] >= 0) continue;
    const poly = clip(xz(s), xz(t));
    const size = poly.length > 2 ? Math.abs(area2(poly)) : 0;
    if (size > 1e-15) out.push({ poly, area: size });
  }
  return out;
}

export function mergeIntervals(list, slack = 1e-9) {
  const out = [];
  for (const [a, b] of [...list].sort((p, q) => p[0] - q[0])) {
    if (out.length && a <= out[out.length - 1][1] + slack) out[out.length - 1][1] = Math.max(out[out.length - 1][1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * Coarse flood fill over sample points (s, t): can one walk from the inner to
 * the outer side of the strip without entering a contact polygon?
 */
export function floodLeaks(polys, sSamples, tSamples) {
  const inside = (poly, x, y) => {
    const sign = Math.sign(area2(poly));
    return poly.every(([a, b], i) => { const [c, d] = poly[(i + 1) % poly.length]; return sign * ((c - a) * (y - b) - (d - b) * (x - a)) >= 0; });
  };
  const boxed = polys.map(({ poly }) => ({ poly, x0: Math.min(...poly.map((p) => p[0])), x1: Math.max(...poly.map((p) => p[0])) }));
  const open = sSamples.map((s) => {
    const near = boxed.filter((b) => b.x0 <= s && s <= b.x1);
    return tSamples.map((t) => !near.some((b) => inside(b.poly, s, t)));
  });
  const seen = open.map((r) => r.map(() => false));
  const stack = [];
  const visit = (i, j) => { if (open[i]?.[j] && !seen[i][j]) { seen[i][j] = true; stack.push([i, j]); } };
  sSamples.forEach((_, i) => visit(i, 0));
  while (stack.length) {
    const [i, j] = stack.pop();
    if (j === tSamples.length - 1) return true;
    visit(i + 1, j); visit(i - 1, j); visit(i, j + 1); visit(i, j - 1);
  }
  return false;
}
