// Leak-route test on one sealing surface, run on its own triangles.
//
// A triangle T and the opposing triangles in certified contact with it are
// exactly coplanar. The covered part of T is a union of closed triangles, so
// its boundary inside T consists of edges of contact triangles whose neighbour
// across that edge is not in contact with T too. Those are the rims. Away from
// all rims coverage cannot change, hence:
//   no rim in T            -> T is entirely covered (it has a contact of positive area)
//   cell away from rims    -> entirely covered or entirely free, one point decides
//   cell touching a rim    -> mixed, refine
// Whether a rim enters T is decided by exact signs. For subdivided cells the
// distance to a rim is compared with a margin well above rounding, which can
// only turn blocked or open cells into mixed ones.
//
// A triangle with an uncertain pair can never be certified as covered. Parts of
// it that lie clearly away from every other surface are still certainly free,
// so a real leak is not hidden by rounding noise elsewhere on the triangle.

import { triangleDistance, closestOnTriangle } from './distance.js';

const OPEN = 0, BLOCKED = 1, MIXED = 2;
const STUCK = 3; // mixed, and further refinement cannot change that
const DOUBT_DEPTH = 5, DOUBT_BUDGET = 600000; // depth, and point-to-triangle evaluations spent on uncertain triangles
const INSIDE = 0, OUTSIDE = 1, WILD = 2; // reserved nodes of the optimistic graph

export const TERMINAL = { NONE: 0, INSIDE: 1, OUTSIDE: 2, WILD: 4 };

/**
 * @param tris       triangles of this sealing surface
 * @param rims       Map triangle -> [[p, q], ...] segments in 3D that end coverage or carry a line/point touch
 * @param covers     Map triangle -> number[] opposing contact triangles
 * @param uncertain  per triangle: 1 when its state can never be certified
 * @param terminals  per mesh edge: TERMINAL bits for rim edges of the surface
 * @param clearance  { near, neighbours(t) }: distance beyond which surfaces certainly do not touch, and the
 *                   triangles close to t that could touch it
 * @param edgeTouched Map mesh edge -> [[p, q], ...] segments of line contact along it
 */
export function testPath({ mesh, tris, rims, covers, uncertain, terminals, edgeTouched, clearance, maxDepth, margin }) {
  const { P, idx, triEdge, axis } = mesh;
  // Uniform triangles keep one state for good. The others hold a leaf list.
  const state = new Map(), split = new Map();
  for (const t of tris) {
    if (mesh.axisSign[t] === 0) state.set(t, MIXED);
    else if (uncertain[t]) split.set(t, { doubt: t, close: undefined, leaves: [0, 0, 0, 0, MIXED] });
    else if (!rims.has(t)) state.set(t, covers.has(t) ? BLOCKED : OPEN);
    else split.set(t, prepare(t));
  }

  function prepare(t) {
    // Local 2D coordinates relative to corner 0 keep rounding small.
    const u = (axis[t] + 1) % 3, v = (axis[t] + 2) % 3, o = P[idx[3 * t]];
    const flat = (p) => [p[u] - o[u], p[v] - o[v]];
    const seg = rims.get(t).map(([p, q]) => {
      const a = flat(p), b = flat(q), dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
      return { a, b, nx: l > 0 ? -dy / l : 0, ny: l > 0 ? dx / l : 0, line: l > 0 };
    });
    const cover = (covers.get(t) ?? []).map((c) => orientCcw([0, 1, 2].map((k) => flat(P[idx[3 * c + k]]))));
    const corners = [0, 1, 2].map((k) => flat(P[idx[3 * t + k]]));
    // Leaves as flat records: level, i, j, down, class.
    return { corners, seg, cover, leaves: [0, 0, 0, 0, MIXED] };
  }
  function orientCcw(p) {
    const a = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
    return a >= 0 ? p : [p[0], p[2], p[1]];
  }

  // Line contacts along mesh edges, as disjoint sorted distances from the end with the smaller index.
  const touched = new Map();
  for (const [e, list] of edgeTouched) {
    const a = P[mesh.edgeVertices[2 * e]], b = P[mesh.edgeVertices[2 * e + 1]], length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const at = (p) => ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]) + (p[2] - a[2]) * (b[2] - a[2])) / length;
    const spans = [];
    for (const [lo, hi] of list.map(([p, q]) => [at(p), at(q)].sort((x, y) => x - y)).sort((x, y) => x[0] - y[0])) {
      const last = spans[spans.length - 1];
      if (last && lo <= last[1]) last[1] = Math.max(last[1], hi); else spans.push([lo, hi]);
    }
    touched.set(e, { length, spans });
  }
  /** A line contact may block an edge between two free cells. A step of it is passable when some of it stays clearly untouched. */
  function passable(e, n, steps) {
    const t = touched.get(e);
    if (!t) return true;
    const lo = (n * t.length) / steps, hi = ((n + 1) * t.length) / steps;
    let free = hi - lo;
    for (const [a, b] of t.spans) free -= Math.max(0, Math.min(b, hi) - Math.max(a, lo));
    return free > 8 * margin;
  }

  const cx = new Float64Array(3), cy = new Float64Array(3);
  function classifyCell(T, level, i, j, down) {
    const [A, B, C] = T.corners, h = 1 / (1 << level);
    const place = (k, x, y) => {
      cx[k] = A[0] + x * h * (B[0] - A[0]) + y * h * (C[0] - A[0]);
      cy[k] = A[1] + x * h * (B[1] - A[1]) + y * h * (C[1] - A[1]);
    };
    if (down) { place(0, i + 1, j); place(1, i + 1, j + 1); place(2, i, j + 1); } else { place(0, i, j); place(1, i + 1, j); place(2, i, j + 1); }
    if ((cx[1] - cx[0]) * (cy[2] - cy[0]) - (cy[1] - cy[0]) * (cx[2] - cx[0]) < 0) { let x = cx[1]; cx[1] = cx[2]; cx[2] = x; x = cy[1]; cy[1] = cy[2]; cy[2] = x; }
    // Signed distances to the cell's edges, positive inside.
    for (const s of T.seg) {
      let apart = false;
      for (let k = 0; k < 3 && !apart; k++) {
        const m = (k + 1) % 3, ex = cx[m] - cx[k], ey = cy[m] - cy[k], l = Math.hypot(ex, ey);
        if (!(l > 0)) return MIXED;
        const da = (ex * (s.a[1] - cy[k]) - ey * (s.a[0] - cx[k])) / l, db = (ex * (s.b[1] - cy[k]) - ey * (s.b[0] - cx[k])) / l;
        if (da < -margin && db < -margin) apart = true;
      }
      if (!apart && s.line) {
        let lo = Infinity, hi = -Infinity;
        for (let k = 0; k < 3; k++) { const d = (cx[k] - s.a[0]) * s.nx + (cy[k] - s.a[1]) * s.ny; if (d < lo) lo = d; if (d > hi) hi = d; }
        if (lo > margin || hi < -margin) apart = true;
      }
      if (!apart) return MIXED;
    }
    // No rim near this cell. Its centre decides. A centre on a seam between two
    // contact triangles may miss both by rounding, hence the small allowance,
    // which stays below the distance to any rim.
    const x = (cx[0] + cx[1] + cx[2]) / 3, y = (cy[0] + cy[1] + cy[2]) / 3;
    for (const p of T.cover) {
      let inside = true;
      for (let k = 0; k < 3 && inside; k++) {
        const a = p[k], b = p[(k + 1) % 3], ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey);
        if (!((ex * (y - a[1]) - ey * (x - a[0])) >= -0.25 * margin * l)) inside = false;
      }
      if (inside) return BLOCKED;
    }
    return OPEN;
  }

  let budget = DOUBT_BUDGET;
  const gapTo = (p, U) => { const q = closestOnTriangle(p, ...U); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
  /** Clear of U because some coordinate axis separates them by more than `near`. */
  function clearlyApart(cell, U) {
    const [p, q, r] = cell, [a, b, c] = U, near = clearance.near;
    for (let k = 0; k < 3; k++) {
      if (Math.min(p[k], q[k], r[k]) - Math.max(a[k], b[k], c[k]) > near || Math.min(a[k], b[k], c[k]) - Math.max(p[k], q[k], r[k]) > near) return true;
    }
    return false;
  }
  /**
   * Cell of an uncertain triangle: open when clear of everything nearby, never blocked.
   * Returns [class, triangles still close], the only ones its children need to look at.
   */
  function classifyDoubt(T, close, level, i, j, down) {
    if (budget <= 0) return [STUCK, null];
    const [a, b, c] = [0, 1, 2].map((k) => P[idx[3 * T.doubt + k]]), h = 1 / (1 << level);
    const place = (x, y) => [0, 1, 2].map((k) => a[k] + x * h * (b[k] - a[k]) + y * h * (c[k] - a[k]));
    const cell = down ? [place(i + 1, j), place(i + 1, j + 1), place(i, j + 1)] : [place(i, j), place(i + 1, j), place(i, j + 1)];
    const candidates = close.filter((U) => !clearlyApart(cell, U)), left = [];
    // All three corners on one triangle: the whole cell lies on it, so refining is pointless.
    for (const U of candidates) { budget -= 3; if (gapTo(cell[0], U) <= clearance.near && gapTo(cell[1], U) <= clearance.near && gapTo(cell[2], U) <= clearance.near) return [STUCK, null]; }
    for (const U of candidates) {
      budget -= 15;
      if (triangleDistance(cell, U).distance > clearance.near) continue;
      if (level >= DOUBT_DEPTH) return [STUCK, null];
      left.push(U);
    }
    return left.length ? [MIXED, left] : [OPEN, null];
  }

  function refine(level) {
    for (const T of split.values()) {
      const next = [], doubt = T.doubt !== undefined, lists = [];
      if (doubt) T.close ??= [clearance.neighbours(T.doubt).map((u) => [0, 1, 2].map((k) => P[idx[3 * u + k]]))];
      for (let q = 0; q < T.leaves.length; q += 5) {
        const [l, i, j, down, cls] = [T.leaves[q], T.leaves[q + 1], T.leaves[q + 2], T.leaves[q + 3], T.leaves[q + 4]];
        if (cls !== MIXED || l >= level) { next.push(l, i, j, down, cls); if (doubt) lists.push(T.close[q / 5]); continue; }
        const I = 2 * i, J = 2 * j;
        const kids = down
          ? [I + 1, J, 1, I, J + 1, 1, I + 1, J + 1, 1, I + 1, J + 1, 0]
          : [I, J, 0, I + 1, J, 0, I, J + 1, 0, I, J, 1];
        for (let k = 0; k < 12; k += 3) {
          let state;
          if (doubt) { const [c, list] = classifyDoubt(T, T.close[q / 5], l + 1, kids[k], kids[k + 1], kids[k + 2]); state = c; lists.push(list); }
          else state = classifyCell(T, l + 1, kids[k], kids[k + 1], kids[k + 2]);
          next.push(l + 1, kids[k], kids[k + 1], kids[k + 2], state);
        }
      }
      T.leaves = next;
      if (doubt) T.close = lists;
    }
  }

  /** Connect all cells at resolution 2^level and decide. `links` collects open connections for the route. */
  function connect(level, links) {
    const N = 1 << level, W = N + 1;
    let nodes = 3;
    const count = [0, 0, 0, 0];
    const base = new Map();
    for (const [t, s] of state) { base.set(t, nodes++); count[s]++; }
    for (const [t, T] of split) { base.set(t, nodes); nodes += T.leaves.length / 5; for (let q = 4; q < T.leaves.length; q += 5) count[T.leaves[q]]++; }
    const open = new Int32Array(nodes), loose = new Int32Array(nodes);
    for (let i = 0; i < nodes; i++) { open[i] = i; loose[i] = i; }
    const find = (u, x) => { while (u[x] !== x) { u[x] = u[u[x]]; x = u[x]; } return x; };
    const join = (u, a, b) => { a = find(u, a); b = find(u, b); if (a !== b) u[a] = b; };
    const cls = new Uint8Array(nodes);
    const middle = new Map(); // node -> [triangle, u, v] representative position, for the route

    // Per triangle side: the node owning each unit edge, and one non-blocked node touching each grid point.
    const slotNodes = new Map(), slotTouch = new Map();
    const unit = new Int32Array(3 * W * W), touch = new Int32Array(W * W);
    const vertexTouch = new Map(); // mesh vertex -> non-blocked node
    const touchVertex = (v, node) => { const o = vertexTouch.get(v); if (o === undefined) vertexTouch.set(v, node); else join(loose, o, node); };
    const link = (a, b, p) => {
      if (cls[a] === OPEN && cls[b] === OPEN) { join(open, a, b); if (links) links.push([a, b, p]); }
    };

    for (const [t, s] of state) {
      const node = base.get(t);
      cls[node] = s;
      if (links) middle.set(node, [t, 1 / 3, 1 / 3]);
      if (s !== BLOCKED) for (let k = 0; k < 3; k++) touchVertex(idx[3 * t + k], node);
    }
    for (const [t, T] of split) {
      unit.fill(-1); touch.fill(-1);
      const L = T.leaves, first = base.get(t);
      const at = (x, y) => [t, x / N, y / N];
      for (let q = 0; q < L.length; q += 5) {
        const node = first + q / 5, l = L[q], m = N >> l, I = L[q + 1] * m, J = L[q + 2] * m, down = L[q + 3];
        cls[node] = L[q + 4];
        if (links) middle.set(node, down ? at(I + (2 * m) / 3, J + (2 * m) / 3) : at(I + m / 3, J + m / 3));
        const claim = (id, x, y) => { const o = unit[id]; if (o < 0) unit[id] = node; else link(o, node, links && at(x, y)); };
        const reachPoint = (x, y) => { const g = x * W + y; if (touch[g] < 0) touch[g] = node; else join(loose, touch[g], node); };
        for (let k = 0; k < m; k++) {
          const hy = down ? J + m : J, vx = down ? I + m : I;
          claim(3 * ((I + k) * W + hy), I + k + 0.5, hy);                               // along the first axis
          claim(3 * (vx * W + J + k) + 1, vx, J + k + 0.5);                              // along the second axis
          claim(3 * ((I + m - 1 - k) * W + J + k) + 2, I + m - 0.5 - k, J + k + 0.5);    // diagonal
        }
        if (cls[node] !== BLOCKED) for (let k = 0; k <= m; k++) {
          reachPoint(I + k, down ? J + m : J); reachPoint(down ? I + m : I, J + k); reachPoint(I + m - k, J + k);
        }
      }
      // Export the three sides, each running from local corner k to k+1.
      for (let k = 0; k < 3; k++) {
        const own = new Int32Array(N), pts = new Int32Array(W);
        for (let n = 0; n < N; n++) {
          own[n] = k === 0 ? unit[3 * (n * W)] : k === 1 ? unit[3 * ((N - 1 - n) * W + n) + 2] : unit[3 * (N - 1 - n) + 1];
        }
        for (let n = 0; n <= N; n++) pts[n] = k === 0 ? touch[n * W] : k === 1 ? touch[(N - n) * W + n] : touch[N - n];
        slotNodes.set(3 * t + k, own); slotTouch.set(3 * t + k, pts);
        if (pts[0] >= 0) touchVertex(idx[3 * t + k], pts[0]);
      }
    }

    // Across mesh edges. Both triangles share the edge parameter exactly, so
    // unit edges correspond one to one, up to direction.
    const edgePoint = (slot, x) => { const k = slot % 3, t = (slot - k) / 3; return k === 0 ? [t, x, 0] : k === 1 ? [t, 1 - x, x] : [t, 0, 1 - x]; };
    const reversed = (slot) => { const k = slot % 3, a = idx[slot], b = idx[slot - k + ((k + 1) % 3)]; return a > b; };
    const nodeAt = (slot, n) => { const t = (slot / 3) | 0, own = slotNodes.get(slot); return own ? own[reversed(slot) ? N - 1 - n : n] : base.get(t); };
    const touchAt = (slot, n) => {
      const pts = slotTouch.get(slot);
      if (pts) return pts[reversed(slot) ? N - n : n];
      const node = base.get((slot / 3) | 0);
      return cls[node] === BLOCKED ? -1 : node;
    };
    const inner = new Map();
    for (const t of tris) for (let k = 0; k < 3; k++) { const e = triEdge[3 * t + k], l = inner.get(e); if (l) l.push(3 * t + k); else inner.set(e, [3 * t + k]); }
    const inlets = [], outlets = [];
    for (const [e, slots] of inner) {
      const uniform = slots.every((s) => !slotNodes.has(s));
      const steps = uniform ? 1 : N;
      for (let q = 1; q < slots.length; q++) for (let r = 0; r < q; r++) {
        const a = slots[r], b = slots[q];
        for (let n = 0; n < steps; n++) if (passable(e, n, steps)) link(nodeAt(a, n), nodeAt(b, n), links && edgePoint(a, ((reversed(a) ? steps - 1 - n : n) + 0.5) / steps));
        for (let n = 0; n <= steps; n++) { const x = touchAt(a, n), y = touchAt(b, n); if (x >= 0 && y >= 0) join(loose, x, y); }
      }
      const mark = terminals[e];
      if (!mark) continue;
      for (const slot of slots) {
        for (let n = 0; n <= steps; n++) {
          const x = touchAt(slot, n);
          if (x < 0) continue;
          if (mark & TERMINAL.INSIDE) join(loose, x, INSIDE);
          if (mark & TERMINAL.OUTSIDE) join(loose, x, OUTSIDE);
          if (mark & TERMINAL.WILD) join(loose, x, WILD);
        }
        for (let n = 0; n < steps; n++) {
          const x = nodeAt(slot, n);
          if (cls[x] !== OPEN) continue;
          const p = links && edgePoint(slot, ((reversed(slot) ? steps - 1 - n : n) + 0.5) / steps);
          if (mark & TERMINAL.INSIDE) inlets.push([x, p]);
          if (mark & TERMINAL.OUTSIDE) outlets.push([x, p]);
        }
      }
    }
    // Cells that meet a terminal edge only at a mesh vertex.
    for (const [e, slots] of inner) {
      const mark = terminals[e];
      if (!mark) continue;
      for (const v of [idx[slots[0]], idx[slots[0] - (slots[0] % 3) + (((slots[0] % 3) + 1) % 3)]]) {
        const x = vertexTouch.get(v);
        if (x === undefined) continue;
        if (mark & TERMINAL.INSIDE) join(loose, x, INSIDE);
        if (mark & TERMINAL.OUTSIDE) join(loose, x, OUTSIDE);
        if (mark & TERMINAL.WILD) join(loose, x, WILD);
      }
    }
    const roots = new Set(inlets.map(([x]) => find(open, x)));
    const leak = outlets.some(([x]) => roots.has(find(open, x)));
    const sealed = find(loose, INSIDE) !== find(loose, OUTSIDE);
    return { status: leak ? 'leak' : sealed ? 'sealed' : 'unresolved', open: count[OPEN], blocked: count[BLOCKED], mixed: count[MIXED] + count[STUCK], inlets, outlets, middle };
  }

  /** Shortest chain of open cells from an inside edge to an outside edge, as points on the surface. */
  function route(result, links) {
    const next = new Map();
    const put = (a, b, p) => { const l = next.get(a); if (l) l.push([b, p]); else next.set(a, [[b, p]]); };
    for (const [a, b, p] of links) { put(a, b, p); put(b, a, p); }
    const from = new Map(), queue = [];
    for (const [x, p] of result.inlets) if (!from.has(x)) { from.set(x, [-1, p]); queue.push(x); }
    const goal = new Map(result.outlets.map(([x, p]) => [x, p]));
    let end = -1;
    for (let q = 0; q < queue.length && end < 0; q++) {
      const x = queue[q];
      if (goal.has(x)) { end = x; break; }
      for (const [y, p] of next.get(x) ?? []) if (!from.has(y)) { from.set(y, [x, p]); queue.push(y); }
    }
    if (end < 0) return [];
    const out = [goal.get(end)];
    for (let x = end; x >= 0;) { const [prev, p] = from.get(x); out.push(result.middle.get(x), p); x = prev; }
    out.reverse();
    routeTriangles = out.map(([t]) => t);
    return out.map(([t, x, y]) => { const a = P[idx[3 * t]], b = P[idx[3 * t + 1]], c = P[idx[3 * t + 2]]; return [0, 1, 2].map((k) => a[k] + x * (b[k] - a[k]) + y * (c[k] - a[k])); });
  }

  const history = [];
  let routeTriangles = [];
  let result, depth = 0;
  for (;; depth++) {
    if (depth) refine(depth);
    result = connect(depth, null);
    history.push({ depth, open: result.open, blocked: result.blocked, mixed: result.mixed, status: result.status });
    // Without any cell left to refine, deeper levels repeat the same answer.
    let refinable = false;
    for (const T of split.values()) for (let q = 4; q < T.leaves.length && !refinable; q += 5) refinable = T.leaves[q] === MIXED;
    if (result.status !== 'unresolved' || depth >= maxDepth || !refinable) break;
  }
  let points = [];
  if (result.status === 'leak') { const links = []; points = route(connect(depth, links), links); }
  return { status: result.status, depth, route: points, routeTriangles, unresolvedCells: result.mixed, open: result.open, blocked: result.blocked, history };
}
