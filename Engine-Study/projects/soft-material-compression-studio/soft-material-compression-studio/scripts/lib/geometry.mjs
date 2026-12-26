// Independent measuring code for the verification. It reads exported triangles only and shares nothing
// with core/. Positions may be plain arrays or typed arrays; lengths are millimetres.

const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };

export function bounds(p) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    const k = i % 3;
    if (p[i] < min[k]) min[k] = p[i];
    if (p[i] > max[k]) max[k] = p[i];
  }
  return { min, max, size: max.map((v, k) => v - min[k]) };
}

/** Sum of signed tetrahedra. The apex sits at the box centre to keep the terms small. */
export function tetraVolume(p, tri) {
  const { min, max } = bounds(p);
  return tetraVolumeFrom(p, tri, min.map((v, k) => (v + max[k]) / 2));
}

function tetraVolumeFrom(p, tri, [ox, oy, oz]) {
  let six = 0;
  for (let t = 0; t < tri.length; t += 3) {
    const a = 3 * tri[t], b = 3 * tri[t + 1], c = 3 * tri[t + 2];
    const ax = p[a] - ox, ay = p[a + 1] - oy, az = p[a + 2] - oz;
    const bx = p[b] - ox, by = p[b + 1] - oy, bz = p[b + 2] - oz;
    const cx = p[c] - ox, cy = p[c + 1] - oy, cz = p[c + 2] - oz;
    six += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return six / 6;
}

/**
 * Volume of the part beyond the plane `axis = offset` (sign +1: larger coordinates). Triangles are
 * clipped; the apex lies on the plane, so the missing cap contributes nothing and the sum is exact.
 */
export function volumeBeyond(p, tri, axis, offset, sign) {
  const { min, max } = bounds(p);
  const apex = min.map((v, k) => (v + max[k]) / 2);
  apex[axis] = offset;
  const q = [], out = [];
  for (let t = 0; t < tri.length; t += 3) {
    const corner = [0, 1, 2].map((k) => { const i = 3 * tri[t + k]; return [p[i], p[i + 1], p[i + 2]]; });
    const d = corner.map((c) => sign * (c[axis] - offset));
    if (d.every((v) => v <= 0)) continue;
    const poly = [];
    for (let k = 0; k < 3; k++) {
      const n = (k + 1) % 3;
      if (d[k] > 0) poly.push(corner[k]);
      if ((d[k] > 0) !== (d[n] > 0)) {
        const s = d[k] / (d[k] - d[n]);
        poly.push(corner[k].map((v, i) => v + s * (corner[n][i] - v)));
      }
    }
    const first = q.length / 3;
    for (const c of poly) q.push(...c);
    for (let k = 2; k < poly.length; k++) out.push(first, first + k - 1, first + k);
  }
  return tetraVolumeFrom(q, out, apex);
}

const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** Right-handed (u, v, n) frame. For a coordinate axis, u and v are the next two axes. */
export function frameOf(direction) {
  if (typeof direction === 'string') {
    const k = 'xyz'.indexOf(direction);
    return { n: AXES[direction], u: AXES['xyz'[(k + 1) % 3]], v: AXES['xyz'[(k + 2) % 3]] };
  }
  const n = unit(direction);
  const helper = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = unit(cross3(helper, n));
  return { n, u, v: cross3(n, u) };
}

/**
 * Closed oriented loops of the cut `dot(p, n) = offset`. Every crossed mesh edge must be entered and
 * left exactly once; otherwise the surface is open there and `open` counts the loose ends.
 */
export function slice(p, tri, direction, offset, frame = frameOf(direction)) {
  const { n, u, v } = frame;
  const count = p.length / 3;
  const height = new Float64Array(count);
  for (let i = 0; i < count; i++) height[i] = n[0] * p[3 * i] + n[1] * p[3 * i + 1] + n[2] * p[3 * i + 2] - offset;
  return sliceHeights(p, tri, height, u, v);
}

function sliceHeights(p, tri, height, u, v) {
  const count = p.length / 3;
  const next = new Map();
  let open = 0;
  const key = (a, b) => (a < b ? a * count + b : b * count + a);
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], c = tri[t + 2];
    const up = (height[a] >= 0) + (height[b] >= 0) + (height[c] >= 0);
    if (up === 0 || up === 3) continue;
    // Rotate the corner that is alone on its side to the front.
    const lone = up === 1 ? true : false;
    let [i, j, k] = [a, b, c];
    if ((height[b] >= 0) === lone && (height[a] >= 0) !== lone) [i, j, k] = [b, c, a];
    else if ((height[c] >= 0) === lone && (height[a] >= 0) !== lone) [i, j, k] = [c, a, b];
    const from = up === 1 ? key(i, j) : key(i, k), to = up === 1 ? key(i, k) : key(i, j);
    if (next.has(from)) open++;
    next.set(from, to);
  }
  const at = (code) => {
    const b = code % count, a = (code - b) / count;
    const s = height[a] / (height[a] - height[b]);
    const x = p[3 * a] + s * (p[3 * b] - p[3 * a]), y = p[3 * a + 1] + s * (p[3 * b + 1] - p[3 * a + 1]), z = p[3 * a + 2] + s * (p[3 * b + 2] - p[3 * a + 2]);
    return [u[0] * x + u[1] * y + u[2] * z, v[0] * x + v[1] * y + v[2] * z];
  };
  const loops = [];
  while (next.size) {
    const start = next.keys().next().value;
    const loop = [];
    let code = start;
    while (next.has(code)) {
      loop.push(at(code));
      const to = next.get(code);
      next.delete(code);
      code = to;
    }
    if (code !== start) open++;
    loops.push(loop);
  }
  return { loops, open };
}

export function loopArea(loop) {
  let twice = 0;
  const [ox, oy] = loop[0];
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length];
    twice += (ax - ox) * (by - oy) - (bx - ox) * (ay - oy);
  }
  return twice / 2;
}

export const loopsArea = (loops) => loops.reduce((sum, loop) => sum + loopArea(loop), 0);

/** Volume from n parallel cuts. `at` is the position of each cut in its slab: 0.5 is the midpoint rule. */
export function integrateSections(p, tri, direction, n, at = 0.5) {
  const frame = frameOf(direction);
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const h = frame.n[0] * p[i] + frame.n[1] * p[i + 1] + frame.n[2] * p[i + 2];
    if (h < low) low = h;
    if (h > high) high = h;
  }
  const step = (high - low) / n;
  let sum = 0, open = 0;
  for (let i = 0; i < n; i++) {
    const cut = slice(p, tri, direction, low + (i + at) * step, frame);
    sum += loopsArea(cut.loops);
    open += cut.open;
  }
  return { volume: sum * step, open, planes: n };
}

/** Each directed edge once, its reverse once, one fan of triangles per vertex, no repeated corner. */
export function topology(p, tri, limit = 8) {
  const count = p.length / 3;
  const issues = { range: 0, collapsed: 0, unpaired: 0, repeated: 0, fans: 0, unused: 0 };
  const witnesses = [];
  const note = (kind, id) => { issues[kind]++; if (witnesses.length < limit) witnesses.push({ kind, id }); };
  const directed = new Map();
  for (let t = 0; t < tri.length; t += 3) {
    const corner = [tri[t], tri[t + 1], tri[t + 2]];
    if (corner.some((v) => !(v < count))) { note('range', { triangle: t / 3 }); continue; }
    if (new Set(corner).size < 3) note('collapsed', { triangle: t / 3 });
    for (let k = 0; k < 3; k++) {
      const code = corner[k] * count + corner[(k + 1) % 3];
      if (directed.has(code)) note('repeated', { edge: [corner[k], corner[(k + 1) % 3]], triangles: [directed.get(code), t / 3] });
      else directed.set(code, t / 3);
    }
  }
  for (const [code, t] of directed) {
    const b = code % count, a = (code - b) / count;
    if (!directed.has(b * count + a)) note('unpaired', { edge: [a, b], triangle: t });
  }
  // Fans: around a vertex, the opposite edges must form one single ring.
  const around = Array.from({ length: count }, () => null);
  for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < 3; k++) {
    const v = tri[t + k];
    if (v < count) (around[v] ??= new Map()).set(tri[t + (k + 1) % 3], tri[t + (k + 2) % 3]);
  }
  for (let v = 0; v < count; v++) {
    const ring = around[v];
    if (!ring) { note('unused', { vertex: v }); continue; }
    const start = ring.keys().next().value;
    let at = start, steps = 0;
    do { at = ring.get(at); steps++; } while (at !== undefined && at !== start && steps <= ring.size);
    if (at !== start || steps !== ring.size) note('fans', { vertex: v });
  }
  const total = Object.values(issues).reduce((a, b) => a + b, 0);
  return { ok: total === 0, issues, witnesses, euler: count - issues.unused - directed.size / 2 + tri.length / 3 };
}

/** Smallest triangle area and altitude, and triangles below `minArea` mm². */
export function triangleQuality(p, tri, minArea = 1e-9) {
  let smallestArea = Infinity, smallestAltitude = Infinity, at = -1;
  const degenerate = [];
  for (let t = 0; t < tri.length; t += 3) {
    const a = 3 * tri[t], b = 3 * tri[t + 1], c = 3 * tri[t + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const twice = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz));
    if (!(twice / 2 > minArea)) degenerate.push(t / 3);
    if (twice / 2 < smallestArea) smallestArea = twice / 2;
    if (twice / longest < smallestAltitude) { smallestAltitude = twice / longest; at = t / 3; }
  }
  return { degenerate, smallestArea, smallestAltitude, at };
}

/** Triangles binned by their shadow along one axis, for straight-line queries along that axis. */
export function shadowGrid(p, tri, axis, cell = 2) {
  const u = (axis + 1) % 3, v = (axis + 2) % 3;
  const { min, size } = bounds(p);
  const nu = Math.max(1, Math.ceil(size[u] / cell)), nv = Math.max(1, Math.ceil(size[v] / cell));
  const index = (value, k, n) => Math.min(n - 1, Math.max(0, Math.floor((value - min[k]) / cell)));
  const bins = Array.from({ length: nu * nv }, () => []);
  for (let t = 0; t < tri.length; t += 3) {
    const a = 3 * tri[t], b = 3 * tri[t + 1], c = 3 * tri[t + 2];
    const u0 = index(Math.min(p[a + u], p[b + u], p[c + u]), u, nu), u1 = index(Math.max(p[a + u], p[b + u], p[c + u]), u, nu);
    const v0 = index(Math.min(p[a + v], p[b + v], p[c + v]), v, nv), v1 = index(Math.max(p[a + v], p[b + v], p[c + v]), v, nv);
    for (let i = u0; i <= u1; i++) for (let j = v0; j <= v1; j++) bins[i * nv + j].push(t);
  }
  /** Crossings of the line through (pu, pv): [{at, sign, triangle}], sign +1 where the line leaves the solid. */
  const crossings = (pu, pv) => {
    if (!(pu >= min[u] && pu <= min[u] + size[u] && pv >= min[v] && pv <= min[v] + size[v])) return [];
    const found = [];
    for (const t of bins[index(pu, u, nu) * nv + index(pv, v, nv)]) {
      const corner = [tri[t], tri[t + 1], tri[t + 2]];
      let winding = 0;
      for (let k = 0; k < 3; k++) {
        const from = corner[k], to = corner[(k + 1) % 3];
        const below = p[3 * from + v] <= pv;
        if (below === (p[3 * to + v] <= pv)) continue;
        // Shared edges are evaluated in one fixed order, so neighbours always agree on the side.
        const lo = 3 * Math.min(from, to), hi = 3 * Math.max(from, to);
        const cut = p[lo + u] + ((pv - p[lo + v]) / (p[hi + v] - p[lo + v])) * (p[hi + u] - p[lo + u]);
        if (cut > pu) winding += below ? 1 : -1;
      }
      if (!winding) continue;
      const [a, b, c] = corner.map((i) => 3 * i);
      const e1 = [p[b + u] - p[a + u], p[b + v] - p[a + v]], e2 = [p[c + u] - p[a + u], p[c + v] - p[a + v]];
      const area = e1[0] * e2[1] - e1[1] * e2[0];
      const s = ((pu - p[a + u]) * e2[1] - (pv - p[a + v]) * e2[0]) / area, r = (e1[0] * (pv - p[a + v]) - e1[1] * (pu - p[a + u])) / area;
      const z = [p[a + axis], p[b + axis], p[c + axis]];
      const raw = z[0] + s * (z[1] - z[0]) + r * (z[2] - z[0]);
      found.push({ at: Math.min(Math.max(...z), Math.max(Math.min(...z), Number.isFinite(raw) ? raw : z[0])), sign: winding, triangle: t / 3 });
    }
    return found.sort((x, y) => x.at - y.at);
  };
  return { crossings };
}

/**
 * Winding number just outside and just inside every face (must be 0 and 1), read along the axis closest
 * to the face normal. It finds inside-out faces, folded pockets and faces buried in the solid.
 */
export function buriedFaces(p, tri, nudge = 1e-5, grids = [0, 1, 2].map((axis) => shadowGrid(p, tri, axis))) {
  const faces = [];
  for (let t = 0; t < tri.length; t += 3) {
    const a = 3 * tri[t], b = 3 * tri[t + 1], c = 3 * tri[t + 2];
    const normal = cross3([p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]);
    const length = Math.hypot(...normal);
    if (!(length > 0)) { faces.push({ triangle: t / 3, outside: null, inside: null }); continue; }
    let axis = 0;
    for (const k of [1, 2]) if (Math.abs(normal[k]) > Math.abs(normal[axis])) axis = k;
    const centre = [0, 1, 2].map((k) => (p[a + k] + p[b + k] + p[c + k]) / 3);
    const windingAt = (side) => {
      const q = centre.map((v, k) => v + (side * nudge * normal[k]) / length);
      let w = 0;
      for (const hit of grids[axis].crossings(q[(axis + 1) % 3], q[(axis + 2) % 3])) if (hit.at > q[axis]) w += hit.sign;
      return w;
    };
    const outside = windingAt(1), inside = windingAt(-1);
    if (outside !== 0 || inside !== 1) faces.push({ triangle: t / 3, outside, inside });
  }
  return faces;
}

/** Edges at which the surface turns back by more than `degrees` (180 is a flat fold). */
export function foldedEdges(p, tri, degrees = 170) {
  const count = p.length / 3, limit = Math.cos((degrees * Math.PI) / 180);
  const normals = new Float64Array(tri.length), edges = new Map(), folds = [];
  let sharpest = 1;
  for (let t = 0; t < tri.length; t += 3) {
    const a = 3 * tri[t], b = 3 * tri[t + 1], c = 3 * tri[t + 2];
    const n = unit(cross3([p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]));
    normals.set(n, t);
    for (let k = 0; k < 3; k++) {
      const i = tri[t + k], j = tri[t + (k + 1) % 3], code = i < j ? i * count + j : j * count + i;
      if (!edges.has(code)) { edges.set(code, t); continue; }
      const o = edges.get(code), d = n[0] * normals[o] + n[1] * normals[o + 1] + n[2] * normals[o + 2];
      if (d < sharpest) sharpest = d;
      if (d < limit) folds.push([o / 3, t / 3]);
    }
  }
  return { folds, sharpestDeg: (Math.acos(Math.min(1, Math.max(-1, sharpest))) * 180) / Math.PI };
}

/** Overlap depth of two triangles by separating axes; 0 when they are apart or only touch. */
export function overlapDepth(A, B, tolerance = 1e-6) {
  const edges = (T) => [0, 1, 2].map((k) => [T[(k + 1) % 3][0] - T[k][0], T[(k + 1) % 3][1] - T[k][1], T[(k + 1) % 3][2] - T[k][2]]);
  const o = A[0];
  // Work near the origin so that shared corners project to identical numbers.
  const shift = (T) => T.map((q) => [q[0] - o[0], q[1] - o[1], q[2] - o[2]]);
  const a = shift(A), b = shift(B), ea = edges(a), eb = edges(b);
  const na = cross3(ea[0], ea[1]), nb = cross3(eb[0], eb[1]);
  let depth = Infinity;
  const along = (axis) => {
    const length = Math.hypot(axis[0], axis[1], axis[2]);
    if (!(length > 1e-12)) return null;
    const pa = a.map((q) => dot3(q, axis) / length), pb = b.map((q) => dot3(q, axis) / length);
    return [Math.min(...pa), Math.max(...pa), Math.min(...pb), Math.max(...pb)];
  };
  const separated = (axis) => {
    const r = along(axis);
    if (!r) return false;
    const over = Math.min(r[1] - r[2], r[3] - r[0]);
    if (over < depth) depth = over;
    return over <= tolerance;
  };
  const flat = (n) => { const r = along(n); return r && r[3] - r[2] < tolerance && r[1] - r[0] < tolerance && Math.abs(r[0] - r[2]) < tolerance; };
  if (!flat(na) && !flat(nb)) {
    if (separated(na) || separated(nb)) return 0;
    for (const x of ea) for (const y of eb) {
      const axis = cross3(x, y);
      if (Math.hypot(...axis) > 1e-9 * Math.hypot(...x) * Math.hypot(...y) && separated(axis)) return 0;
    }
  }
  // In-plane edge normals decide the coplanar case and settle nearly parallel edges in the other.
  for (const e of ea) if (separated(cross3(na, e))) return 0;
  for (const e of eb) if (separated(cross3(nb, e))) return 0;
  return depth;
}

/** Pairs of triangles that cross or overlap by more than `tolerance`, neighbours included. */
export function crossings(p, tri, { tolerance = 1e-6, limit = 16 } = {}) {
  const m = tri.length / 3;
  const box = new Float64Array(6 * m);
  let sum = 0;
  for (let t = 0; t < m; t++) for (let k = 0; k < 3; k++) {
    const a = p[3 * tri[3 * t] + k], b = p[3 * tri[3 * t + 1] + k], c = p[3 * tri[3 * t + 2] + k];
    box[6 * t + k] = Math.min(a, b, c);
    box[6 * t + 3 + k] = Math.max(a, b, c);
    sum += box[6 * t + 3 + k] - box[6 * t + k];
  }
  const cell = Math.max(1e-3, (1.5 * sum) / (3 * m));
  const { min } = bounds(p);
  const at = (value, k) => Math.floor((value - min[k]) / cell);
  const cells = new Map();
  let count = 0, tested = 0, deepest = 0;
  const pairs = [];
  const cornersOf = (t) => [0, 1, 2].map((k) => { const i = 3 * tri[3 * t + k]; return [p[i], p[i + 1], p[i + 2]]; });
  // Quick reject: all corners of one triangle on one side of the other's plane.
  const oneSided = (A, B) => {
    const n = unit(cross3([A[1][0] - A[0][0], A[1][1] - A[0][1], A[1][2] - A[0][2]], [A[2][0] - A[0][0], A[2][1] - A[0][1], A[2][2] - A[0][2]]));
    const d = B.map((q) => n[0] * (q[0] - A[0][0]) + n[1] * (q[1] - A[0][1]) + n[2] * (q[2] - A[0][2]));
    return (Math.min(...d) > -tolerance && Math.max(...d) > tolerance) || (Math.max(...d) < tolerance && Math.min(...d) < -tolerance);
  };
  for (let t = 0; t < m; t++) {
    let corners = null;
    const lo = [0, 1, 2].map((k) => at(box[6 * t + k], k)), hi = [0, 1, 2].map((k) => at(box[6 * t + 3 + k], k));
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) {
      const code = (i * 4096 + j) * 4096 + k;
      const list = cells.get(code);
      if (!list) { cells.set(code, [t]); continue; }
      for (const o of list) {
        // Count a pair only in the first cell both share.
        if (Math.max(lo[0], at(box[6 * o], 0)) !== i || Math.max(lo[1], at(box[6 * o + 1], 1)) !== j || Math.max(lo[2], at(box[6 * o + 2], 2)) !== k) continue;
        let apart = false;
        for (let q = 0; q < 3 && !apart; q++) apart = box[6 * o + q] > box[6 * t + 3 + q] || box[6 * t + q] > box[6 * o + 3 + q];
        if (apart) continue;
        tested++;
        corners ??= cornersOf(t);
        const other = cornersOf(o);
        if (oneSided(corners, other) || oneSided(other, corners)) continue;
        const depth = overlapDepth(corners, other, tolerance);
        if (depth > 0) {
          count++;
          if (depth > deepest) deepest = depth;
          if (pairs.length < limit) pairs.push([o, t]);
        }
      }
      list.push(t);
    }
  }
  return { count, pairs, deepest, tested };
}

/** Largest outward growth of the outline per side, from sections through `stations` places along it. */
export function outlineGrowth(rest, now, tri, stations = 21) {
  const { min, max } = bounds(rest);
  const reach = (p, direction, offset, component) => {
    const { loops } = slice(p, tri, direction, offset);
    let lo = Infinity, hi = -Infinity;
    for (const loop of loops) for (const q of loop) { lo = Math.min(lo, q[component]); hi = Math.max(hi, q[component]); }
    return loops.length ? [lo, hi] : null;
  };
  const out = { left: { max: -Infinity }, right: { max: -Infinity }, front: { max: -Infinity }, back: { max: -Infinity } };
  // Cut y = const gives (z, x) loops, cut x = const gives (y, z) loops; see frameOf.
  for (const [direction, axis, component, low, high] of [['y', 1, 1, 'left', 'right'], ['x', 0, 0, 'front', 'back']]) {
    const middle = (min[axis] + max[axis]) / 2, half = 0.4 * (max[axis] - min[axis]);
    for (let i = 0; i < stations; i++) {
      const at = middle + half * ((2 * i) / (stations - 1) - 1);
      const before = reach(rest, direction, at, component), after = reach(now, direction, at, component);
      if (!before || !after) continue;
      if (before[0] - after[0] > out[low].max) out[low] = { max: before[0] - after[0], station: at };
      if (after[1] - before[1] > out[high].max) out[high] = { max: after[1] - before[1], station: at };
    }
  }
  return out;
}

/** Vertex areas (a third of each adjacent triangle) and unit normals. */
export function vertexFrames(p, tri) {
  const area = new Float64Array(p.length / 3), normal = new Float64Array(p.length);
  for (let t = 0; t < tri.length; t += 3) {
    const a = 3 * tri[t], b = 3 * tri[t + 1], c = 3 * tri[t + 2];
    const n = cross3([p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]);
    const s = Math.hypot(...n) / 6;
    for (const i of [a, b, c]) { area[i / 3] += s; for (let k = 0; k < 3; k++) normal[i + k] += n[k]; }
  }
  for (let i = 0; i < normal.length; i += 3) {
    const l = Math.hypot(normal[i], normal[i + 1], normal[i + 2]);
    for (let k = 0; k < 3; k++) normal[i + k] /= l;
  }
  return { area, normal };
}
