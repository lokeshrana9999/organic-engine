// Plane/triangle slicing and profile measurement, written only from the brief and the contract.
import { sub, dot, len, cross, unit, lerp, at, mul } from './vec.mjs';

/**
 * Slice a triangle mesh with a plane into ordered polylines.
 * A vertex exactly on the plane counts as being on the positive side, so every crossed triangle gives
 * exactly one segment and the chains are well defined even when the plane runs through mesh vertices.
 * @returns {{points:number[][], closed:boolean}[]}
 */
export function slice(positions, indices, { origin, normal }) {
  const n = unit(normal);
  const count = positions.length / 3;
  const dist = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    dist[i] = (positions[3 * i] - origin[0]) * n[0] + (positions[3 * i + 1] - origin[1]) * n[1] + (positions[3 * i + 2] - origin[2]) * n[2];
  }
  const nodes = new Map(); // edge key -> {p, links}
  const node = (a, b) => {
    const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * count + hi;
    let e = nodes.get(key);
    if (!e) {
      const t = dist[lo] / (dist[lo] - dist[hi]);
      e = { key, p: lerp(at(positions, lo), at(positions, hi), t), links: [] };
      nodes.set(key, e);
    }
    return e;
  };
  for (let t = 0; t < indices.length; t += 3) {
    const v = [indices[t], indices[t + 1], indices[t + 2]];
    const s = v.map((i) => dist[i] >= 0);
    if (s[0] === s[1] && s[1] === s[2]) continue;
    const ends = [];
    for (let k = 0; k < 3; k++) if (s[k] !== s[(k + 1) % 3]) ends.push(node(v[k], v[(k + 1) % 3]));
    ends[0].links.push(ends[1]);
    ends[1].links.push(ends[0]);
  }
  const used = new Set();
  const out = [];
  const walk = (start, closed) => {
    const points = [];
    let prev = null, cur = start;
    while (cur && !used.has(cur.key)) {
      used.add(cur.key);
      points.push(cur.p);
      const next = cur.links.find((l) => l !== prev && !used.has(l.key));
      prev = cur;
      cur = next;
    }
    if (closed) points.push(points[0]);
    out.push({ points: dedupe(points), closed });
  };
  for (const e of nodes.values()) if (e.links.length === 1 && !used.has(e.key)) walk(e, false);
  for (const e of nodes.values()) if (!used.has(e.key)) walk(e, true);
  return out.filter((l) => l.points.length > 1);
}

function dedupe(points) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) if (len(sub(points[i], out[out.length - 1])) > 1e-12) out.push(points[i]);
  return out;
}

export function polylineLength(points) {
  let s = 0;
  for (let i = 1; i < points.length; i++) s += len(sub(points[i], points[i - 1]));
  return s;
}

/** Longest polyline of a slice. */
export const longest = (lines) => lines.reduce((a, b) => (!a || polylineLength(b.points) > polylineLength(a.points) ? b : a), null);

/**
 * Signed height of a displaced section above a baseline section, as a function of arc length along the baseline.
 * Both polylines come from slices with the same plane. `up` is a vector on the raised side.
 * @returns {{s:number,h:number,p:number[]}[]} sorted by s
 */
export function heightOver(line, baseline, planeNormal, up) {
  const n = unit(planeNormal);
  const b = baseline;
  const seg = [];
  let s0 = 0;
  for (let i = 1; i < b.length; i++) {
    const d = sub(b[i], b[i - 1]), l = len(d);
    if (l === 0) continue;
    const t = mul(d, 1 / l);
    let m = unit(cross(n, t));
    if (dot(m, up) < 0) m = mul(m, -1);
    seg.push({ a: b[i - 1], t, l, m, s0 });
    s0 += l;
  }
  const out = [];
  for (const p of line) {
    let best = Infinity, rec = null;
    for (const g of seg) {
      const r = sub(p, g.a);
      const x = Math.min(g.l, Math.max(0, dot(r, g.t)));
      const q = sub(r, mul(g.t, x));
      const d = len(q);
      if (d < best) { best = d; rec = { s: g.s0 + x, h: dot(q, g.m) >= 0 ? d : -d, p }; }
    }
    out.push(rec);
  }
  return out.sort((x, y) => x.s - y.s);
}

/**
 * Peak and width at a level, from a height profile. Looks only inside [from, to] when given.
 * `level` defaults to half of the measured peak. Width is null when the profile does not fall below the level.
 */
export function peakAndWidth(profile, { from = -Infinity, to = Infinity, level = null, sign = 1 } = {}) {
  const w = profile.filter((q) => q.s >= from && q.s <= to);
  if (!w.length) return { peak: 0, at: null, width: null, samples: 0 };
  let k = 0;
  for (let i = 1; i < w.length; i++) if (sign * w[i].h > sign * w[k].h) k = i;
  const peak = w[k].h, lv = (level ?? peak / 2) * sign;
  const side = (dir) => {
    for (let i = k; i + dir >= 0 && i + dir < w.length; i += dir) {
      const a = sign * w[i].h, b = sign * w[i + dir].h;
      if (a >= lv && b < lv) return w[i].s + ((a - lv) / (a - b)) * (w[i + dir].s - w[i].s);
    }
    return null;
  };
  const l = side(-1), r = side(1);
  const samples = w.filter((q) => sign * q.h > 1e-9).length;
  return { peak, at: w[k].s, point: w[k].p, width: l === null || r === null ? null : r - l, left: l, right: r, samples };
}

/** Peak and half-height width of a displaced mesh above a base mesh in one plane. */
export function measureCut(mesh, base, plane, up, window) {
  const a = longest(slice(mesh.positions, mesh.indices, plane));
  const b = longest(slice(base.positions, base.indices, plane));
  if (!a || !b) return { peak: null, width: null, samples: 0 };
  const profile = heightOver(a.points, b.points, plane.normal, up);
  return { ...peakAndWidth(profile, window), profile, baseLength: polylineLength(b.points) };
}
