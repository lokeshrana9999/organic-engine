// Plain mesh checks written for these tests only. They read snapshots, not builder internals.
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const materialId = (snapshot, name) => snapshot.materials.find((m) => m.name === name).id;

export function meshOf(snapshot) {
  const p = snapshot.arrays.positions.data, idx = snapshot.arrays.indices.data;
  const point = (v) => [p[3 * v], p[3 * v + 1], p[3 * v + 2]];
  const count = idx.length / 3;
  const tri = (t) => [idx[3 * t], idx[3 * t + 1], idx[3 * t + 2]];
  return { point, tri, count, vertexCount: p.length / 3, corners: (t) => tri(t).map(point) };
}

/** Euler characteristic, manifold and winding defects, signed volume, worst triangle shape, sharpest fold. */
export function audit(snapshot) {
  const m = meshOf(snapshot), nv = m.vertexCount;
  const directed = new Map(), normals = [];
  let volume = 0, worstAspect = 0, minArea = Infinity, repeated = 0;
  for (let t = 0; t < m.count; t++) {
    const ids = m.tri(t), [a, b, c] = m.corners(t);
    const n = cross(sub(b, a), sub(c, a)), size = Math.hypot(...n);
    volume += dot(a, cross(b, c)) / 6;
    const longest = Math.max(...[[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(...sub(p, q))));
    worstAspect = Math.max(worstAspect, longest ** 2 / size); // longest edge over the height on it
    minArea = Math.min(minArea, size / 2);
    normals.push(n.map((x) => x / size));
    for (let k = 0; k < 3; k++) {
      const key = ids[k] * nv + ids[(k + 1) % 3];
      if (directed.has(key)) repeated++;
      directed.set(key, t);
    }
  }
  let unmatched = 0, sharpest = 1;
  const joins = new Set([materialId(snapshot, 'A.join'), materialId(snapshot, 'B.join')]);
  const mat = snapshot.arrays.materialIds.data;
  for (const [key, t] of directed) {
    const u = directed.get((key % nv) * nv + Math.floor(key / nv));
    if (u === undefined) { unmatched++; continue; }
    const hinge = joins.has(mat[t]) && joins.has(mat[u]) && mat[t] !== mat[u];
    if (!hinge) sharpest = Math.min(sharpest, dot(normals[t], normals[u]));
  }
  const used = new Set(snapshot.arrays.indices.data);
  return { euler: used.size - directed.size / 2 + m.count, unused: nv - used.size, unmatched, repeated, volume, worstAspect, minArea, sharpest };
}

/** Pairs of triangles without a common vertex where an edge of one passes through the other. */
export function findCrossings(snapshot) {
  const m = meshOf(snapshot), D = snapshot.referenceHalfWidth, eps = 1e-13 * D ** 3, size = 0.05 * D;
  const cells = new Map(), boxes = [];
  for (let t = 0; t < m.count; t++) {
    const c = m.corners(t);
    boxes.push([0, 1, 2].map((k) => [Math.min(...c.map((p) => p[k])), Math.max(...c.map((p) => p[k]))]));
    const [x, y, z] = boxes[t].map((r) => r.map((v) => Math.floor(v / size)));
    for (let i = x[0]; i <= x[1]; i++) for (let j = y[0]; j <= y[1]; j++) for (let k = z[0]; k <= z[1]; k++) {
      const key = `${i},${j},${k}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(t);
    }
  }
  const orient = (a, b, c, d) => { const v = dot(sub(d, a), cross(sub(b, a), sub(c, a))); return Math.abs(v) < eps ? 0 : Math.sign(v); };
  const pierces = (p, q, [a, b, c]) => {
    const s = orient(a, b, c, p), e = orient(a, b, c, q);
    if (s * e >= 0) return false;
    const o = [orient(p, q, a, b), orient(p, q, b, c), orient(p, q, c, a)];
    if (!o.every((x) => x >= 0) && !o.every((x) => x <= 0)) return false;
    if (o.every((x) => x !== 0)) return true;
    // Exactly through an edge or corner: mirrored meshes line up that way, so it counts, except on
    // the mating plane itself, where A (y >= 0) and B (y <= 0) can only touch.
    const n = cross(sub(b, a), sub(c, a)), w = dot(sub(a, p), n) / dot(sub(q, p), n);
    return Math.abs(p[1] + (q[1] - p[1]) * w) > 1e-12 * D;
  };
  const found = [], done = new Set();
  for (const list of cells.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const t = list[i], u = list[j];
    if ([0, 1, 2].some((k) => boxes[t][k][0] > boxes[u][k][1] || boxes[u][k][0] > boxes[t][k][1])) continue;
    const key = t * m.count + u;
    if (done.has(key)) continue;
    done.add(key);
    const ti = m.tri(t), ui = m.tri(u);
    if (ti.some((v) => ui.includes(v))) continue;
    const a = m.corners(t), b = m.corners(u);
    const hit = [0, 1, 2].some((k) => pierces(a[k], a[(k + 1) % 3], b) || pierces(b[k], b[(k + 1) % 3], a));
    if (hit) found.push([t, u]);
  }
  return found;
}

export const sameArray = (a, b) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
