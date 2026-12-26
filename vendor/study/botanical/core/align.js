import { evaluateRest } from './restmap.js';
import { makeGrid, makeScratch, projectCurve } from './curves.js';
import { pathHeight } from './veins.js';

// Fits a refined mesh to the feet of veins and strokes, and to the creases of their joints.
// The profile (1 - (2d/W)^2)^2 meets the leaf with a kink in its slope at d = W/2. A triangle that
// crosses this line smears the kink over its own size, and because neighbouring triangles cross it
// differently the foot looks serrated in grazing light. So the foot becomes a chain of mesh edges,
// and the triangles beside it run along the vein. Heights and normals are not touched.

const NEAR = 0.35;  // a vertex this close to the foot (as a share of a crossing edge) moves onto it
const TOUCH = 0.15; // so close that it counts as on the foot where it may not move
const STRETCH = 1.1; // an edge may grow this far beyond its target

const STEP = 0.55; // nor may it cross more than this of a mask weight (the check allows 0.625)

const stepOver = (weights, p, q) => { let most = 0; for (const w of weights) { const d = Math.abs(w[p] - w[q]); if (d > most) most = d; } return most; };
const next = (i) => (i % 3 === 2 ? i - 2 : i + 1);
const area2 = (x, y, a, b, c) => (x[b] - x[a]) * (y[c] - y[a]) - (y[b] - y[a]) * (x[c] - x[a]);

/** Shape of a triangle: twice its area over its longest edge squared (sine-like; 0 is degenerate). */
const shape = (x, y, a, b, c) => area2(x, y, a, b, c) / Math.max((x[b] - x[a]) ** 2 + (y[b] - y[a]) ** 2, (x[c] - x[b]) ** 2 + (y[c] - y[b]) ** 2, (x[a] - x[c]) ** 2 + (y[a] - y[c]) ** 2);
// No step may make a triangle thinner than this, unless it was already (0.09 is about 5 degrees).
const THIN = 0.12, THIN_CUT = 0.09;
const worst = (list, x, y) => Math.min(...list.map(([a, b, c]) => shape(x, y, a, b, c)));

const blank = (n) => ({ f: new Float64Array(n).fill(Infinity), nx: new Float64Array(n), ny: new Float64Array(n) });

/** Foot line: signed distance to the outline of all footprints of one layer (negative inside), with its gradient. */
const footLine = (curves, pad) => (points) => {
  const { f, nx, ny } = blank(points.n), grid = makeGrid(points), scratch = makeScratch(points.n);
  for (const c of curves) projectCurve(c, points, grid, scratch, (p, d, s, W, ax, ay) => {
    if (d - W / 2 < f[p]) { f[p] = d - W / 2; nx[p] = ax; ny[p] = ay; }
  }, pad);
  return { f, nx, ny };
};

/**
 * Crease line of a joint: where a branch is as high as the vein it leaves. The value is the height
 * difference over its own slope, about a distance in mm; Infinity away from joints.
 */
const creaseLine = (curves) => (points) => {
  const { n } = points, out = blank(n), grid = makeGrid(points), scratch = makeScratch(n);
  const tallest = (list) => {
    const h = new Float64Array(n), hx = new Float64Array(n), hy = new Float64Array(n);
    for (const c of list) projectCurve(c, points, grid, scratch, (p, d, s, W, ax, ay, tx, ty) => {
      const r = 2 * d / W, k = 1 - r * r, H = Math.abs(pathHeight(c, s)), q = H * k * k;
      if (q <= h[p]) return;
      const along = ((Math.abs(pathHeight(c, s + 1e-3)) - H) / 1e-3) * k * k, across = (-8 * H * k * r) / W;
      h[p] = q; hx[p] = across * ax + along * tx; hy[p] = across * ay + along * ty;
    });
    return { h, hx, hy };
  };
  const a = tallest(curves.filter((c) => !(c.rise > 0))), b = tallest(curves.filter((c) => c.rise > 0));
  for (let p = 0; p < n; p++) if (Math.max(a.h[p], b.h[p]) > 1e-3) {
    const gx = b.hx[p] - a.hx[p], gy = b.hy[p] - a.hy[p], g = Math.hypot(gx, gy) || 1;
    out.f[p] = (b.h[p] - a.h[p]) / g; out.nx[p] = gx / g; out.ny[p] = gy / g;
  }
  return out;
};

/** Pieces of triangle q whose edges carry the cut vertices m (or -1): at most two edges are cut. */
function split(q, m, x, y) {
  const cuts = m.filter((k) => k >= 0).length;
  if (cuts === 0) return [q];
  if (cuts === 1) { const k = m.findIndex((j) => j >= 0), a = q[k], b = q[(k + 1) % 3], c = q[(k + 2) % 3]; return [[a, m[k], c], [m[k], b, c]]; }
  const k = (m.findIndex((j) => j < 0) + 2) % 3, a = q[k], b = q[(k + 1) % 3], c = q[(k + 2) % 3], ab = m[k], ca = m[(k + 2) % 3];
  const one = [[a, ab, ca], [ab, b, ca], [b, c, ca]], two = [[a, ab, ca], [ab, b, c], [ab, c, ca]];
  return worst(one, x, y) >= worst(two, x, y) ? one : two;
}

/** Triangles around each of the wanted vertices. */
function stars(tri, wanted) {
  const out = new Map(), flag = new Uint8Array(tri.reduce((m, p) => (p > m ? p : m), 0) + 1);
  for (const p of wanted.keys()) { out.set(p, []); flag[p] = 1; }
  for (let i = 0; i < tri.length; i++) if (flag[tri[i]]) { const t = i - (i % 3); out.get(tri[i]).push([tri[t], tri[t + 1], tri[t + 2]]); }
  return out;
}

const join = (a, b) => { const out = new a.constructor(a.length + b.length); out.set(a); out.set(b, a.length); return out; };

/**
 * Moves vertices next to the foot onto it and splits the edges that still cross it.
 * @param mesh result of `refine`: { u, v, tri, mat, parents, state }. u, v and parents are changed in place, tri and mat replaced
 * @param tools { buildEdges, edgeAcross, targetOf, sharpOf, snap, fixed, NONE }
 * @returns on: per vertex the number (from 1) of the line it lies on, or 0; state: the updated mesh.state
 */
export function fitLines(mesh, map, features, { buildEdges, edgeAcross, targetOf, sharpOf, snap, fixed, NONE }) {
  const { u, v, parents } = mesh, on = new Array(u.length).fill(0), moved = new Set();
  let { points: { x, y, ux, uy, vx, vy }, target: { edge: goal, dx: gx, dy: gy }, edges } = mesh.state;
  const pointsOf = (a, b) => {
    const addresses = new Float64Array(2 * a.length);
    for (let i = 0; i < a.length; i++) { addresses[2 * i] = a[i]; addresses[2 * i + 1] = b[i]; }
    return evaluateRest(map, addresses);
  };
  // Edges that reach into a footprint are at most one target long, so the distance is needed only that far out.
  const reach = ({ curves, samples }) => (1.5 * Math.max(...curves.map((c) => Math.max(c.width0, c.width1) * (1 + (c.flare ?? 0))))) / samples;
  const lines = features.flatMap((f) => [footLine(f.curves, reach(f)), ...(f.joints ? [creaseLine(f.joints)] : [])]);
  /** Length of an edge over its target, as the veins at its ends see it. */
  const sizeOf = (p, q) => { const ex = x[p] - x[q], ey = y[p] - y[q]; return Math.max(edgeAcross(ex, ey, gx[p], gy[p]) / goal[p], edgeAcross(ex, ey, gx[q], gy[q]) / goal[q]); };
  /** Splits the edges `cut` at the addresses (cu, cv), a share `at` along them, where the triangles allow it. */
  function applyCuts(cut, at, cu, cv, id, halved) {
    // A cut that would leave a thin or inverted triangle on either side is given up.
    const mid = new Int32Array(edges.count).fill(-1), base = u.length, spots = pointsOf(cu, cv);
    let X = join(x, spots.x), Y = join(y, spots.y);
    cut.forEach((e, i) => { mid[e] = base + i; });
    const { tri } = mesh, { of } = edges, touched = [];
    for (let t = 0; t < tri.length; t += 3) if (mid[of[t]] >= 0 || mid[of[t + 1]] >= 0 || mid[of[t + 2]] >= 0) touched.push(t);
    const pieces = (t) => split([tri[t], tri[t + 1], tri[t + 2]], [mid[of[t]], mid[of[t + 1]], mid[of[t + 2]]], X, Y);
    // A triangle is looked at again only when one of its cuts was given up.
    const beside = new Map(cut.map((e) => [e, []])), open = new Set(touched);
    for (const t of touched) for (let k = 0; k < 3; k++) beside.get(of[t + k])?.push(t);
    for (let again = true; again;) {
      again = false;
      for (const t of touched) {
        if (!open.delete(t)) continue;
        const made = [0, 1, 2].filter((k) => mid[of[t + k]] >= 0);
        if (!made.length || (made.length < 3 && worst(pieces(t), X, Y) >= Math.min(THIN_CUT, shape(X, Y, tri[t], tri[t + 1], tri[t + 2])))) continue;
        const ends = (k) => { const q = at[mid[of[t + k]] - base]; return Math.min(q, 1 - q); };
        const dropped = of[t + (made.length > 1 && ends(made[1]) < ends(made[0]) ? made[1] : made[0])];
        mid[dropped] = -1;
        for (const q of beside.get(dropped)) open.add(q);
        again = true;
      }
    }
    const kept = [];
    cut.forEach((e, i) => {
      if (mid[e] < 0) return;
      const p = edges.a[e], q = edges.b[e];
      mid[e] = u.length; kept.push(i);
      u.push(cu[i]); v.push(cv[i]);
      parents.push(halved ? p : NONE, halved ? q : NONE);
      on.push(halved && on[p] === on[q] ? on[p] : id);
    });
    // The new vertices take the sampling target of the nearer end of their edge.
    const pick = (list) => Float64Array.from(kept, (i) => list[i]), near = kept.map((i) => (at[i] < 0.5 ? edges.a[cut[i]] : edges.b[cut[i]])), like = (list) => Float64Array.from(near, (p) => list[p]);
    x = join(x, pick(spots.x)); y = join(y, pick(spots.y));
    ux = join(ux, pick(spots.ux)); uy = join(uy, pick(spots.uy)); vx = join(vx, pick(spots.vx)); vy = join(vy, pick(spots.vy));
    goal = join(goal, like(goal)); gx = join(gx, like(gx)); gy = join(gy, like(gy));
    X = x; Y = y;
    const more = [], mats = [], out = tri.slice();
    for (const t of touched) pieces(t).forEach((piece, k) => { if (k === 0) out.set(piece, t); else { more.push(...piece); mats.push(mesh.mat[t / 3]); } });
    mesh.tri = join(out, Uint32Array.from(more)); mesh.mat = join(mesh.mat, Uint32Array.from(mats));
    edges = buildEdges(mesh.tri);
  }
  lines.forEach((line, index) => {
    const id = index + 1, { f, nx, ny } = line({ n: u.length, x, y });
    for (let p = 0; p < u.length; p++) if (on[p] === id) f[p] = 0;
    const crosses = (p, q) => f[p] * f[q] < 0 && f[p] !== Infinity && f[q] !== Infinity;
    // Closest vertices first.
    const share = new Map(), tries = new Uint8Array(u.length);
    for (let e = 0; e < edges.count; e++) {
      const p = edges.a[e], q = edges.b[e];
      if (!crosses(p, q)) continue;
      const t = f[p] / (f[p] - f[q]), i = t < 0.5 ? p : q, near = Math.min(t, 1 - t);
      if (near < NEAR && near < (share.get(i) ?? 1)) share.set(i, near);
    }
    const order = [...share.keys()].sort((p, q) => Math.abs(f[p]) - Math.abs(f[q]) || p - q), around = stars(mesh.tri, share);
    const moveOnto = (p) => {
      if (on[p] || !(u[p] > 0 && u[p] < 1 && v[p] !== 0 && Math.abs(v[p]) < 1) || fixed(u[p], v[p])) return false;
      const x0 = x[p], y0 = y[p], dx = -f[p] * nx[p], dy = -f[p] * ny[p], star = around.get(p), rim = new Set(star.flat());
      rim.delete(p);
      const size = (q) => sizeOf(p, q);
      const before = star.map(([a, b, c]) => shape(x, y, a, b, c)), sizes = [...rim].map(size);
      const nu = snap(u[p] + ux[p] * dx + uy[p] * dy), nv = snap(v[p] + vx[p] * dx + vy[p] * dy);
      map.eval(nu, nv); x[p] = map.x; y[p] = map.y;
      const fits = nu > 0 && nu < 1 && Math.abs(nv) < 1 && nv * v[p] > 0
        && star.every(([a, b, c], k) => shape(x, y, a, b, c) > Math.min(THIN, before[k]))
        && [...rim].every((q, k) => { const is = size(q); return is <= sizes[k] || is <= STRETCH; });
      if (fits) { u[p] = nu; v[p] = nv; moved.add(p); } else { x[p] = x0; y[p] = y0; }
      return fits;
    };
    for (const p of [...order, ...order]) { // a second round, now that the neighbours have moved
      if (f[p] !== 0 && (moveOnto(p) || (share.get(p) < TOUCH && ++tries[p] > 1))) { f[p] = 0; on[p] ||= id; }
    }
    // Cut the edges that still cross. The cut stays on the edge in address space, like a midpoint.
    const cut = [], cu = [], cv = [], vOf = (p, q) => (map.pointedTip && u[p] === 1 ? v[q] : v[p]);
    for (let e = 0; e < edges.count; e++) if (crosses(edges.a[e], edges.b[e])) cut.push(e);
    if (!cut.length) return;
    const lo = cut.map((e) => [0, f[edges.a[e]]]), hi = cut.map((e) => [1, f[edges.b[e]]]);
    const at = cut.map((_, i) => lo[i][1] / (lo[i][1] - hi[i][1]));
    const place = () => cut.forEach((e, i) => { const p = edges.a[e], q = edges.b[e]; cu[i] = snap(u[p] + at[i] * (u[q] - u[p])); cv[i] = snap(vOf(p, q) + at[i] * (vOf(q, p) - vOf(p, q))); });
    place();
    for (let round = 0; round < 2; round++) { // false position
      const g = line(pointsOf(cu, cv)).f;
      cut.forEach((e, i) => {
        if (g[i] === 0 || g[i] === Infinity) return;
        if ((g[i] < 0) === (lo[i][1] < 0)) lo[i] = [at[i], g[i]]; else hi[i] = [at[i], g[i]];
        const [a, fa] = lo[i], [b, fb] = hi[i];
        at[i] = Math.min(0.95, Math.max(0.05, a + ((b - a) * fa) / (fa - fb)));
      });
      place();
    }
    applyCuts(cut, at, cu, cv, id, false);
  });
  // Moving and cutting can leave an edge longer than its target at the new place, or across too much of a
  // mask edge: halve those.
  const last = targetOf({ n: u.length, x, y });
  ({ edge: goal, dx: gx, dy: gy } = last);
  let steps = sharpOf(pointsOf(u, v), last);
  const long = [];
  for (let e = 0; e < edges.count; e++) if (!(map.pointedTip && (u[edges.a[e]] === 1 || u[edges.b[e]] === 1)) && (sizeOf(edges.a[e], edges.b[e]) > STRETCH || stepOver(steps, edges.a[e], edges.b[e]) > STEP)) long.push(e);
  const middle = (list) => long.map((e) => (list[edges.a[e]] + list[edges.b[e]]) / 2);
  if (long.length) applyCuts(long, long.map(() => 0.5), middle(u), middle(v), 0, true);
  if (steps.length) steps = sharpOf(pointsOf(u, v), targetOf({ n: u.length, x, y }));
  // A fitted vertex is no longer the midpoint of its parents, nor its children's midpoint base.
  for (let i = 0; i < u.length; i++) if (moved.has(i) || moved.has(parents[2 * i]) || moved.has(parents[2 * i + 1])) { parents[2 * i] = NONE; parents[2 * i + 1] = NONE; }
  return { on, state: { points: { x, y }, target: { edge: goal, dx: gx, dy: gy }, edges, steps } };
}

/**
 * Flips edges so that triangles run along the veins and strokes instead of crossing them at an angle:
 * a Delaunay test measured with the same direction-dependent length as the refinement. Edges of a
 * foot stay. Only diagonals change; vertices, addresses and parents do not.
 */
export function alignEdges(tri, mat, { points: { x, y }, target: { edge: target, dx, dy }, edges: { count, of, uses }, steps }, on, ALONG, edgeAcross) {
  const k = 1 - 1 / (ALONG * ALONG);
  const sides = new Int32Array(2 * count).fill(-1); // the two half edges of every edge
  for (let i = 0; i < tri.length; i++) sides[2 * of[i] + (sides[2 * of[i]] < 0 ? 0 : 1)] = i;
  const size = (p, q) => { const ex = x[p] - x[q], ey = y[p] - y[q]; return Math.max(edgeAcross(ex, ey, dx[p], dy[p]) / target[p], edgeAcross(ex, ey, dx[q], dy[q]) / target[q]); };
  const queue = [], waiting = new Uint8Array(count), directed = (p) => dx[p] !== 0 || dy[p] !== 0;
  const push = (e) => { if (uses[e] === 2 && !waiting[e]) { waiting[e] = 1; queue.push(e); } };
  for (let e = 0; e < count; e++) { const p = tri[sides[2 * e]], q = tri[next(sides[2 * e])]; if (directed(p) || directed(q) || on[p] || on[q]) push(e); }
  for (let head = 0; head < queue.length && head < 12 * count; head++) {
    const e = queue[head]; waiting[e] = 0;
    const i = sides[2 * e], j = sides[2 * e + 1], t = (i / 3) | 0, r = (j / 3) | 0;
    if (mat[t] !== mat[r]) continue; // the midrib and the stem line stay edges
    const i1 = next(i), i2 = next(i1), j1 = next(j), j2 = next(j1), a = tri[i], b = tri[i1], c = tri[i2], d = tri[j2];
    if (on[a] && on[a] === on[b]) continue;
    // Quad a d b c with diagonal a-b; the other diagonal is c-d.
    const abc = area2(x, y, a, b, c), bad = area2(x, y, b, a, d), thin = Math.min(THIN, shape(x, y, a, b, c), shape(x, y, b, a, d));
    if (shape(x, y, a, d, c) < thin || shape(x, y, d, b, c) < thin) continue;
    const grown = size(c, d);
    if (grown > 1 && grown > size(a, b)) continue;
    if (steps.length) { const step = stepOver(steps, c, d); if (step > STEP && step > stepOver(steps, a, b)) continue; }
    // Mean metric of the four corners: M = I - k t t'.
    let xx = 1, xy = 0, yy = 1;
    for (const p of [a, b, c, d]) { xx -= 0.25 * k * dx[p] * dx[p]; xy -= 0.25 * k * dx[p] * dy[p]; yy -= 0.25 * k * dy[p] * dy[p]; }
    const dot = (o, p, q) => { const ax = x[p] - x[o], ay = y[p] - y[o], bx = x[q] - x[o], by = y[q] - y[o]; return ax * (xx * bx + xy * by) + ay * (xy * bx + yy * by); };
    // The angles facing the diagonal add up to more than 180 degrees when cot + cot < 0.
    if (dot(c, a, b) / abc + dot(d, a, b) / bad > -1e-6) continue;
    const ebc = of[i1], eca = of[i2], ead = of[j1], edb = of[j2], T = 3 * t, R = 3 * r;
    // New triangles (c, a, d) and (d, b, c). All four rims are found by their old half edge first.
    const slot = [[eca, i2, T, c], [ead, j1, T + 1, a], [edb, j2, R, d], [ebc, i1, R + 1, b]].map(([q, from, to, vertex]) => [2 * q + (sides[2 * q] === from ? 0 : 1), q, to, vertex]);
    for (const [s, q, to, vertex] of slot) { sides[s] = to; tri[to] = vertex; of[to] = q; }
    tri[T + 2] = d; of[T + 2] = e; tri[R + 2] = c; of[R + 2] = e;
    sides[2 * e] = T + 2; sides[2 * e + 1] = R + 2;
    push(eca); push(ead); push(edb); push(ebc);
  }
}
