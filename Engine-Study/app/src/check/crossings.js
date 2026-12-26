// Fast independent crossing scan over exported triangles: every pair of triangles that do not share a
// vertex, including distant parts of the same leaf. Tree and exact interval test come from the flower
// bud core. Coplanar contact of the two seam faces is not a crossing; the gasket inspector judges that.
import { trianglesCross, buildTree, refit, hit } from '../../vendor/src8/bud/collide.js';
import { PART_OF } from '../core/leafspec.js';

const trees = new WeakMap();
export function scanCrossings(X, tri, materials, { limit = 4000, witnesses = 6 } = {}) {
  let tree = trees.get(tri); if (!tree) trees.set(tri, (tree = buildTree(X, tri, 0, tri.length / 3)));
  const B = refit(tree, X, tri), { left, right, from, to, order } = tree, pairs = new Map(); let total = 0, tested = 0, stop = false;
  const touch = (a, b) => { const i = 6 * a, j = 6 * b; return B[i] <= B[j + 3] && B[j] <= B[i + 3] && B[i + 1] <= B[j + 4] && B[j + 1] <= B[i + 4] && B[i + 2] <= B[j + 5] && B[j + 2] <= B[i + 5]; };
  const leaf = (t, u) => { const a = 3 * t, b = 3 * u; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (tri[a + i] === tri[b + j]) return; tested++; if (!trianglesCross(X, 3 * tri[a], 3 * tri[a + 1], 3 * tri[a + 2], 3 * tri[b], 3 * tri[b + 1], 3 * tri[b + 2])) return; const p = PART_OF[materials[t]], q = PART_OF[materials[u]], k = p < q ? `${p}|${q}` : `${q}|${p}`; let e = pairs.get(k); if (!e) pairs.set(k, (e = { pair: k, count: 0, witnesses: [] })); e.count++; if (e.witnesses.length < witnesses) e.witnesses.push({ triangles: [t, u], point: [hit.x, hit.y, hit.z] }); if (++total >= limit) stop = true; };
  const stack = [[0, 0]];
  while (stack.length && !stop) {
    const [a, b] = stack.pop();
    if (a === b) { if (left[a] < 0) { for (let i = from[a]; i < to[a]; i++) for (let j = i + 1; j < to[a]; j++) leaf(order[i], order[j]); } else stack.push([left[a], left[a]], [right[a], right[a]], [left[a], right[a]]); continue; }
    if (!touch(a, b)) continue;
    if (left[a] < 0 && left[b] < 0) { for (let i = from[a]; i < to[a]; i++) for (let j = from[b]; j < to[b]; j++) leaf(order[i], order[j]); }
    else if (left[b] < 0 || (left[a] >= 0 && to[a] - from[a] >= to[b] - from[b])) stack.push([left[a], b], [right[a], b]); else stack.push([a, left[b]], [a, right[b]]);
  }
  return { total, truncated: stop, tested, pairs: [...pairs.values()].sort((p, q) => q.count - p.count) };
}
