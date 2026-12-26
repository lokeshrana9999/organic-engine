// Independent measurement of a split seam from exported triangles.
//
// Nothing here imports the generator or the inspector. Input is the exported snapshot
// (triangles, material IDs, declared seal span). The builder's request, its `achieved`
// block and the inspector's report are never read. Works for seams whose closing axis is
// constant and whose stations are parallel planes (flat) or planes through one axis (bent).

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const SNAP = 1e-12; // a vertex this close to a cutting plane (in units of D) lies on it

/** Seam coordinates from the declared stations: s along the seam, t across, h along the closing axis. */
function seamFrame(stations, D) {
  const first = stations[0], last = stations[stations.length - 1], n = first.normal;
  let m0 = cross(first.across, n);
  if (dot(m0, sub(stations[1].p, first.p)) < 0) m0 = m0.map((x) => -x);
  const turn = Math.atan2(dot(last.across, m0), dot(last.across, first.across)); // angle between the end planes
  if (Math.abs(turn) < 1e-9) {
    const length = dot(sub(last.p, first.p), m0);
    return {
      length, bent: false,
      sOf: (p) => dot(sub(p, first.p), m0),
      plane: (s) => ({ d: (p) => dot(sub(p, first.p), m0) - s, t: (p) => dot(sub(p, first.p), first.across) }),
      h: (p) => dot(sub(p, first.p), n), flat: (p) => { const q = sub(p, first.p); return [dot(q, m0), dot(q, first.across)]; },
    };
  }
  // Both end planes contain the bend axis: p0 - R a0 = p1 - R a1.
  const chord = sub(last.p, first.p), da = sub(last.across, first.across);
  const R = dot(chord, da) / dot(da, da);
  const C = first.p.map((x, k) => x - R * first.across[k]);
  return {
    length: R * turn, bent: true, R, D,
    sOf: (p) => { const q = sub(p, C); return R * Math.atan2(dot(q, m0), dot(q, first.across)); },
    plane: (s) => {
      const c = Math.cos(s / R), k = Math.sin(s / R);
      const a = first.across.map((x, i) => c * x + k * m0[i]), m = m0.map((x, i) => c * x - k * first.across[i]);
      return { d: (p) => dot(sub(p, C), m), t: (p) => dot(sub(p, C), a) - R };
    },
    h: (p) => dot(sub(p, first.p), n), flat: (p) => { const q = sub(p, C); return [dot(q, m0), dot(q, first.across)]; },
  };
}

const merge = (list, join) => {
  const out = [];
  for (const [a, b] of list.slice().sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + join) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
};

/** Area of the overlap of two triangles in the plane (convex clipping). */
export function overlapArea(p, q) {
  const area2 = (r) => r.reduce((sum, a, i) => { const b = r[(i + 1) % r.length]; return sum + a[0] * b[1] - b[0] * a[1]; }, 0);
  const clipper = area2(q) < 0 ? [q[0], q[2], q[1]] : q;
  let poly = p;
  for (let i = 0; i < 3 && poly.length; i++) {
    const a = clipper[i], b = clipper[(i + 1) % 3];
    const side = (r) => (b[0] - a[0]) * (r[1] - a[1]) - (b[1] - a[1]) * (r[0] - a[0]);
    const next = [];
    poly.forEach((u, k) => {
      const v = poly[(k + 1) % poly.length], du = side(u), dv = side(v);
      if (du >= 0) next.push(u);
      if ((du > 0 && dv < 0) || (du < 0 && dv > 0)) { const w = du / (du - dv); next.push([u[0] + w * (v[0] - u[0]), u[1] + w * (v[1] - u[1])]); }
    });
    poly = next;
  }
  return poly.length > 2 ? Math.abs(area2(poly)) / 2 : 0;
}

export class SeamReader {
  constructor(snapshot) {
    const { seal, arrays, referenceHalfWidth: D } = snapshot;
    this.D = D;
    this.eps = SNAP * D;
    this.frame = seamFrame(seal.stations, D);
    this.length = this.frame.length;
    const P = arrays.positions.data, idx = arrays.indices.data, mat = arrays.materialIds.data;
    const contact = new Set([...seal.contactA, ...seal.contactB]);
    const sideOf = new Map([...seal.surfaceA.map((m) => [m, 'A']), ...seal.surfaceB.map((m) => [m, 'B'])]);
    const material = new Map(snapshot.materials.map((m) => [m.id, m]));
    const point = (v) => [P[3 * v], P[3 * v + 1], P[3 * v + 2]];
    let extent = 0;
    for (const x of P) extent = Math.max(extent, Math.abs(x));
    this.floor = 64 * 2 ** -52 * extent;
    this.sides = { A: [], B: [] };
    this.wrongSide = 0;      // triangles of side A below, or of side B above, the plane h = 0
    this.nearFloor = 0;      // seal vertices off the plane by less than the representational floor
    this.touching = { A: [], B: [] }; // every triangle, any material, lying in h = 0
    for (let i = 0; i < mat.length; i++) {
      const pts = [0, 1, 2].map((k) => point(idx[3 * i + k])), h = pts.map(this.frame.h);
      const owner = sideOf.get(mat[i]) ?? material.get(mat[i])?.side;
      if (owner === 'A' && h.some((x) => x < 0)) this.wrongSide++;
      if (owner === 'B' && h.some((x) => x > 0)) this.wrongSide++;
      const flat = h.every((x) => x === 0);
      const tri = { i, mat: mat[i], pts, h, flat, contact: contact.has(mat[i]), s: pts.map(this.frame.sOf) };
      tri.lo = Math.min(...tri.s); tri.hi = Math.max(...tri.s);
      if (flat && this.touching[owner]) this.touching[owner].push(tri);
      if (sideOf.has(mat[i])) {
        this.sides[owner].push(tri);
        if (h.some((x) => x !== 0 && Math.abs(x) <= this.floor)) this.nearFloor++;
      }
    }
    const all = [...this.sides.A, ...this.sides.B].flatMap((t) => t.s).sort((a, b) => a - b);
    // Every vertex row of either side inside the span. Between two rows the mesh is linear.
    this.rows = all.filter((s, i) => (i === 0 || s - all[i - 1] > 1e-9 * D) && s > 1e-9 * D && s < this.length - 1e-9 * D);
    this.rows = [0, ...this.rows, this.length];
    this.strips = this.rows.slice(1).map((s1, i) => ({ s0: this.rows[i], s1, A: [], B: [] }));
    for (const side of ['A', 'B']) for (const tri of this.sides[side]) {
      for (const strip of this.strips) if (tri.lo < strip.s1 - 1e-10 * D && tri.hi > strip.s0 + 1e-10 * D) strip[side].push(tri);
    }
  }

  stripAt(s) { return this.strips.find((x) => s <= x.s1) ?? this.strips.at(-1); }

  /** Section outline at s, as the limit from inside `strip` when s is one of its rows. */
  cut(s, strip = this.stripAt(s)) {
    const plane = this.frame.plane(s), out = { s, A: [], B: [] };
    for (const side of ['A', 'B']) for (const tri of strip[side]) {
      const d = tri.pts.map((p) => { const x = plane.d(p); return Math.abs(x) <= this.eps ? 0 : x; }), ends = [];
      for (let k = 0; k < 3; k++) {
        const j = (k + 1) % 3;
        if (d[k] === 0) ends.push([plane.t(tri.pts[k]), tri.h[k]]);
        if ((d[k] > 0 && d[j] < 0) || (d[k] < 0 && d[j] > 0)) {
          const w = d[k] / (d[k] - d[j]), p = tri.pts[k].map((x, c) => x + w * (tri.pts[j][c] - x));
          ends.push([plane.t(p), tri.h[k] + w * (tri.h[j] - tri.h[k])]);
        }
      }
      if (ends.length === 1 && tri.flat) ends.push(ends[0]); // a contact face that ends in a point on this plane
      if (ends.length !== 2) continue;
      ends.sort((a, b) => a[0] - b[0]);
      out[side].push({ t0: ends[0][0], h0: ends[0][1], t1: ends[1][0], h1: ends[1][1], flat: tri.flat, contact: tri.contact, tri: tri.i });
    }
    return out;
  }

  /** Smallest front gap of a section, measured along the closing axis. Negative means overlap. */
  gapOf(section) {
    let best = Infinity, at = null;
    for (const a of section.A) for (const b of section.B) {
      const lo = Math.max(a.t0, b.t0), hi = Math.min(a.t1, b.t1);
      if (!(lo <= hi)) continue;
      for (const t of [lo, hi]) {
        const y = (g) => (g.t1 > g.t0 ? g.h0 + ((t - g.t0) / (g.t1 - g.t0)) * (g.h1 - g.h0) : g.h0);
        const gap = y(a) - y(b);
        if (gap < best) { best = gap; at = { t, triangles: [a.tri, b.tri] }; }
      }
    }
    return { gap: best, at };
  }

  /** Contact of a section: overlap in t of band faces that lie exactly in the common plane. Signed when apart. */
  contactOf(section) {
    const zone = (list) => merge(list.filter((g) => g.flat && g.contact).map((g) => [g.t0, g.t1]), this.eps);
    const A = zone(section.A), B = zone(section.B);
    if (A.length > 1 || B.length > 1) {
      const parts = A.flatMap((a) => B.map((b) => [Math.max(a[0], b[0]), Math.min(a[1], b[1])])).filter(([x, y]) => y > x);
      return { several: true, lo: null, hi: null, width: parts.reduce((w, [x, y]) => w + y - x, 0) };
    }
    if (!A.length || !B.length) return { lo: null, hi: null, width: -Infinity };
    const lo = Math.max(A[0][0], B[0][0]), hi = Math.min(A[0][1], B[0][1]);
    return { lo, hi, width: hi - lo };
  }

  widthAt(s, strip) { return this.contactOf(this.cut(s, strip)).width; }

  /** Exact contact area from triangle overlap in the common plane, all allowed band pairs. */
  contactArea() {
    const flat = (list) => list.filter((t) => t.flat && t.contact).map((t) => ({ ...t, q: t.pts.map(this.frame.flat) })).sort((a, b) => a.lo - b.lo);
    const A = flat(this.sides.A), B = flat(this.sides.B);
    let sum = 0;
    for (const a of A) for (const b of B) {
      if (b.lo > a.hi) break;
      if (b.hi > a.lo) sum += overlapArea(a.q, b.q);
    }
    return sum;
  }

  /** Faces in the common plane that touch with area although their pair is not allowed. */
  forbiddenTouches(allowedPairs) {
    const ok = new Set(allowedPairs.flatMap((p) => [`${p.a},${p.b}`, `${p.b},${p.a}`])), out = [];
    for (const a of this.touching.A) for (const b of this.touching.B) {
      if (ok.has(`${a.mat},${b.mat}`) || b.lo > a.hi || a.lo > b.hi) continue;
      if (overlapArea(a.pts.map(this.frame.flat), b.pts.map(this.frame.flat)) > 1e-14 * this.D ** 2) out.push([a.i, b.i]);
    }
    return out;
  }

  /** Whole-seam measurement at every vertex row (both one-sided limits) and in the middle of every strip. */
  measure() {
    if (this.result) return this.result;
    let gap = Infinity, gapAt = null, covered = 0, several = false;
    const strips = this.strips.map((strip) => {
      const cuts = [strip.s0, (strip.s0 + strip.s1) / 2, strip.s1].map((s) => {
        const section = this.cut(s, strip), g = this.gapOf(section), c = this.contactOf(section);
        if (g.gap < gap) { gap = g.gap; gapAt = { s, ...g.at }; }
        several ||= !!c.several;
        return { s, gap: g.gap, ...c };
      });
      const w = cuts.map((c) => c.width);
      // Inside a strip the overlap width is concave, so its sign changes at most once from each end.
      const uncovered = (from, to) => { let a = from, b = to; for (let k = 0; k < 60; k++) { const m = (a + b) / 2; if (this.widthAt(m, strip) > 0) a = m; else b = m; } return Math.abs(a - to); };
      const length = strip.s1 - strip.s0;
      let part = 0;
      if (Math.max(...w) > this.eps) {
        const inside = cuts[w.indexOf(Math.max(...w))].s;
        part = length - (w[0] < 0 ? uncovered(inside, strip.s0) : 0) - (w[2] < 0 ? uncovered(inside, strip.s1) : 0);
      }
      covered += part;
      return { s0: strip.s0, s1: strip.s1, cuts, covered: part };
    });
    return (this.result = { length: this.length, strips, gap, gapAt, covered, fraction: covered / this.length, several });
  }

  /**
   * What the geometry itself allows an honest inspector to say.
   * { verdict, also: [other honest verdicts], reason, at } or verdict null when this reader cannot decide.
   */
  judge(allowedPairs) {
    const m = this.measure(), eps = this.eps;
    if (m.gap < -this.floor) return { verdict: 'fault', also: [], reason: 'overlap', at: m.gapAt };
    const bad = this.forbiddenTouches(allowedPairs);
    if (bad.length) return { verdict: 'fault', also: [], reason: 'forbidden pair in contact', at: { triangles: bad[0] } };
    if (this.wrongSide) return { verdict: null, also: [], reason: `${this.wrongSide} triangles on the wrong side outside the measured sections` };
    if (m.several) return { verdict: null, also: [], reason: 'more than one contact zone in a section' };
    // Roundoff heights below the floor may honestly end as unresolved.
    const also = this.nearFloor ? ['unresolved'] : [];
    const open = (reason, s) => ({ verdict: 'open', also, reason, at: { s } });
    let pinch = null;
    for (const [i, strip] of m.strips.entries()) {
      const [a, mid, b] = strip.cuts;
      for (const c of [a, mid, b]) if (c.width < -eps) return open(c.width === -Infinity ? 'no contact at a station' : 'free lane beside the contact', c.s);
      if (mid.width <= eps) return open('contact without width', mid.s);
      for (const c of [a, b]) if (c.width <= eps) pinch ??= c.s;
      const next = m.strips[i + 1]?.cuts[0];
      if (!next || next.lo === null) continue;
      const shared = Math.min(b.hi, next.hi) - Math.max(b.lo, next.lo);
      if (shared < -eps) return open('free lane between two contact zones', b.s);
      if (shared <= eps) pinch ??= b.s;
    }
    if (pinch !== null) return { verdict: 'unresolved', also: ['open'], reason: 'contact narrows to a single point', at: { s: pinch } };
    return { verdict: 'closed', also, reason: 'contact with width at every station', at: null };
  }
}
