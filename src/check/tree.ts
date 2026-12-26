// The box tree of the vendored gasket code (vendor/study/gasket/inspect/bvh.js), rewritten for speed. Its other
// queries take the result as it is, so node numbers, order and boxes must stay what `buildBvh` there makes them:
// test/check/crossings.test.ts compares the two.
const LEAF = 4;

export interface BoxTree {
  nt: number;
  /** Six numbers per triangle: least x, y, z, then most. */
  boxes: Float64Array;
  order: Int32Array;
  bounds: Float64Array;
  /** First child, or -1. The other child is the next node. */
  left: Int32Array;
  first: Int32Array;
  count: Int32Array;
}

export function buildTree(boxes: Float64Array): BoxTree {
  const nt = boxes.length / 6, most = Math.max(1, 2 * nt);
  const order = new Int32Array(nt), bounds = new Float64Array(6 * most), left = new Int32Array(most).fill(-1), first = new Int32Array(most), count = new Int32Array(most);
  // Centres in the order of `order`, moved along with it, so that each pass reads memory front to back.
  const X = new Float64Array(nt), Y = new Float64Array(nt), Z = new Float64Array(nt), C = [X, Y, Z];
  for (let t = 0; t < nt; t++) {
    order[t] = t;
    X[t] = 0.5 * boxes[6 * t] + 0.5 * boxes[6 * t + 3];
    Y[t] = 0.5 * boxes[6 * t + 1] + 0.5 * boxes[6 * t + 4];
    Z[t] = 0.5 * boxes[6 * t + 2] + 0.5 * boxes[6 * t + 5];
  }
  let nodes = 1;
  count[0] = nt;
  const stack = [0];
  while (stack.length) {
    const node = stack.pop() as number, lo = first[node], hi = lo + count[node];
    if (hi - lo <= LEAF) continue;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = lo; i < hi; i++) {
      const x = X[i], y = Y[i], z = Z[i];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    // Split at the middle of the longest range of centres; the first of equals, as there.
    let axis = 0, best = x1 - x0, middle = 0.5 * x0 + 0.5 * x1;
    if (y1 - y0 > best) { axis = 1; best = y1 - y0; middle = 0.5 * y0 + 0.5 * y1; }
    if (z1 - z0 > best) { axis = 2; middle = 0.5 * z0 + 0.5 * z1; }
    const A = C[axis];
    let i = lo, j = hi - 1;
    while (i <= j) {
      if (A[i] < middle) { i++; continue; }
      const t = order[i], x = X[i], y = Y[i], z = Z[i];
      order[i] = order[j]; X[i] = X[j]; Y[i] = Y[j]; Z[i] = Z[j];
      order[j] = t; X[j] = x; Y[j] = y; Z[j] = z;
      j--;
    }
    const least = Math.max(1, (hi - lo) >> 4);
    if (i - lo < least || hi - i < least) {
      // Lopsided: halve the sorted list instead, so that the tree stays shallow.
      const at = Array.from({ length: hi - lo }, (_, k) => lo + k).sort((p, q) => A[p] - A[q] || order[p] - order[q]);
      const moved = at.map((k) => [order[k], X[k], Y[k], Z[k]]);
      moved.forEach(([t, x, y, z], k) => { order[lo + k] = t; X[lo + k] = x; Y[lo + k] = y; Z[lo + k] = z; });
      i = (lo + hi) >> 1;
    }
    left[node] = nodes;
    first[nodes] = lo;
    count[nodes] = i - lo;
    first[nodes + 1] = i;
    count[nodes + 1] = hi - i;
    stack.push(nodes, nodes + 1);
    nodes += 2;
  }
  // Children come after their parents, so going back each box can be put together from finished ones.
  for (let node = nodes - 1; node >= 0; node--) {
    const o = 6 * node, l = left[node];
    if (l >= 0) {
      const p = 6 * l, q = p + 6;
      for (let k = 0; k < 3; k++) {
        bounds[o + k] = Math.min(bounds[p + k], bounds[q + k]);
        bounds[o + 3 + k] = Math.max(bounds[p + 3 + k], bounds[q + 3 + k]);
      }
      continue;
    }
    for (let k = 0; k < 3; k++) {
      let low = Infinity, high = -Infinity;
      for (let i = first[node]; i < first[node] + count[node]; i++) {
        const b = 6 * order[i] + k;
        if (boxes[b] < low) low = boxes[b];
        if (boxes[b + 3] > high) high = boxes[b + 3];
      }
      bounds[o + k] = low;
      bounds[o + 3 + k] = high;
    }
  }
  return { nt, boxes, order, bounds, left, first, count };
}

/** Do box a of A and box b of B come within `margin` on every axis? */
function near(A: Float64Array, a: number, B: Float64Array, b: number, margin: number): boolean {
  return A[a] <= B[b + 3] + margin && B[b] <= A[a + 3] + margin
    && A[a + 1] <= B[b + 4] + margin && B[b + 1] <= A[a + 4] + margin
    && A[a + 2] <= B[b + 5] + margin && B[b + 2] <= A[a + 5] + margin;
}

/** All pairs of triangles whose boxes come within `margin`, the lower number first: two entries per pair. */
export function pairsOf(tree: BoxTree, margin: number): { pairs: Int32Array; count: number } {
  const { nt, boxes, order, bounds, left, first, count } = tree;
  // The boxes in the order of the leaves.
  const own = new Float64Array(6 * nt);
  for (let i = 0; i < nt; i++) for (let k = 0, o = 6 * order[i]; k < 6; k++) own[6 * i + k] = boxes[o + k];
  let out = new Int32Array(Math.max(1 << 16, 16 * nt)), n = 0;
  const emit = (i: number, from: number, to: number): void => {
    const p = order[i], a = 6 * i;
    for (let j = from; j < to; j++) {
      if (!near(own, a, own, 6 * j, margin)) continue;
      if (n + 2 > out.length) { const bigger = new Int32Array(2 * out.length); bigger.set(out); out = bigger; }
      const q = order[j];
      if (p < q) { out[n++] = p; out[n++] = q; } else { out[n++] = q; out[n++] = p; }
    }
  };
  const stack = [0, 0];
  while (stack.length) {
    const b = stack.pop() as number, a = stack.pop() as number, la = left[a], lb = left[b];
    if (a === b) {
      if (la < 0) for (let i = first[a], e = i + count[a]; i < e; i++) emit(i, i + 1, e);
      else stack.push(la, la, la + 1, la + 1, la, la + 1);
      continue;
    }
    if (!near(bounds, 6 * a, bounds, 6 * b, margin)) continue;
    if (la < 0 && lb < 0) for (let i = first[a], e = i + count[a]; i < e; i++) emit(i, first[b], first[b] + count[b]);
    else if (lb < 0 || (la >= 0 && count[a] >= count[b])) stack.push(la, b, la + 1, b);
    else stack.push(a, lb, a, lb + 1);
  }
  return { pairs: out, count: n / 2 };
}
