// Classifies every candidate triangle pair and collects the events, the
// certified contact polygons and the features the path test must respect.
import { REL, LOC, createRelator, overlapPolygon, polygonArea } from './tritri.js';
import { LOCAL, createNeighbourhood } from './neighbourhood.js';
import { closestOnTriangle, triangleDistance } from './distance.js';
import { planeDistance } from './topology.js';
import { orient2d } from './predicates.js';

export const SIDE = { A: 1, B: 2, CONTACT_A: 4, CONTACT_B: 8 };

export const MESSAGES = {
  contact: 'opposing faces of an allowed pair coincide over a positive area',
  'hinge-contact': 'a fused crease has folded shut',
  'edge-touch': 'touch along a line only, no contact area',
  'point-touch': 'touch in a single point only, no contact area',
  transversal: 'triangles pass through each other',
  'coplanar-side-flip': 'surfaces swap sides through a shared point, line or plane',
  'passed-through': 'a sealing face lies beyond the opposing face, inside its material',
  enclosed: 'a component lies inside the material of another component',
  'duplicate-same-orientation': 'coincident faces with the same orientation, a duplicate and not a contact',
  'forbidden-pair': 'coincident geometry between materials that are not allowed to touch',
  'adjacent-inversion': 'neighbouring faces fold onto each other',
  welded: 'sides A and B share mesh vertices inside the seal span, a weld and not a contact',
  'normal-not-opposing': 'coincident faces do not oppose each other across the declared closing direction',
  'below-floor': 'geometry closer than the coordinates can represent reliably',
  'sub-tolerance': 'geometry closer than the measurement uncertainty',
  'uncertified-touch': 'a touch whose surroundings could not be certified as free of crossing',
  'degenerate-triangle': 'a zero-area triangle lies next to other geometry',
  'sub-tolerance-gap': 'certified positive gap smaller than the measurement uncertainty',
};

const ADJACENCY = ['none', 'vertex', 'edge', 'face'];

export function classifyPairs({ mesh, pairs, pairCount, policy, floor, side, frame, allowed, timing, now }) {
  const { P, idx, normal, nt, axisSign, mat, triEdge } = mesh;
  const relator = createRelator(mesh);
  const local = createNeighbourhood(mesh, relator);
  const { relate, R, planeSign, edgeSign, isCoplanar } = relator;
  const measured = policy.mode === 'measured';
  const near = measured ? Math.max(policy.tolerance, floor) : floor; // below this nothing is certain
  const nearCode = measured && policy.tolerance > floor ? 'sub-tolerance' : 'below-floor';

  const events = [];
  const counts = {
    broadPairs: pairCount, narrowPairs: 0, separated: 0, allowedContact: 0, crossing: 0, invalidCoincidence: 0, unresolved: 0,
    neighbourPairs: 0, impliedTouches: 0, subToleranceGaps: 0,
  };
  const countKey = { 'allowed-contact': 'allowedContact', crossing: 'crossing', 'invalid-coincidence': 'invalidCoincidence', unresolved: 'unresolved' };
  const contacts = [];                          // certified positive-area allowed contacts
  const partners = new Array(nt);               // triangles sharing a verified patch or segment
  const features = new Map();                   // triangle -> segments of touch inside it
  const uncertain = new Uint8Array(nt);         // cells of this triangle can be neither open nor blocked
  const edgeTouched = new Map();                // mesh edge -> segments of line contact along it
  let separatedListed = 0;

  const corners = (t) => [P[idx[3 * t]], P[idx[3 * t + 1]], P[idx[3 * t + 2]]];
  const normalDot = (i, j) => normal[3 * i] * normal[3 * j] + normal[3 * i + 1] * normal[3 * j + 1] + normal[3 * i + 2] * normal[3 * j + 2];

  function addEvent(cls, code, i, j, points, extra) {
    let s = null, t = null, st = null;
    if (frame && points.length) {
      let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
      st = new Array(points.length);
      for (let k = 0; k < points.length; k++) {
        const at = frame.locate(points[k]);
        st[k] = [at.s, at.t];
        if (at.s < s0) s0 = at.s; if (at.s > s1) s1 = at.s; if (at.t < t0) t0 = at.t; if (at.t > t1) t1 = at.t;
      }
      s = [s0, s1]; t = [t0, t1];
    }
    const event = {
      id: events.length, class: cls, code, triangles: [i, j], materials: [mat[i], mat[j]],
      points: points.map((p) => [p[0], p[1], p[2]]), area: extra?.area ?? 0,
      normalDot: axisSign[i] && axisSign[j] ? normalDot(i, j) : null, gap: extra?.gap ?? 0, s, t,
      adjacency: ADJACENCY[extra?.shared ?? 0],
    };
    events.push(event);
    if (cls === 'separated') return event;
    counts[countKey[cls]]++;
    if (cls !== 'allowed-contact') { uncertain[i] = 1; uncertain[j] = 1; }
    event.st = st; // internal, removed before the report is returned
    return event;
  }

  /** Coincidence can only be certified for exact coordinates. With measured ones it is a sub-tolerance situation. */
  function coincidence(cls, code, i, j, points, extra) {
    return measured ? addEvent('unresolved', 'sub-tolerance', i, j, points, extra) : addEvent(cls, code, i, j, points, extra);
  }
  const addPartner = (i, j) => { (partners[i] ??= []).push(j); (partners[j] ??= []).push(i); };
  const addSegment = (map, k, p, q) => { let f = map.get(k); if (!f) map.set(k, (f = [])); f.push([p, q]); };

  // --- welds: one event per shared vertex, however many triangle pairs meet there
  const weld = findWelds();
  function findWelds() {
    const welded = new Uint8Array(mesh.nv);
    if (!frame) return welded;
    for (let v = 0; v < mesh.nv; v++) {
      let a = -1, b = -1;
      for (let q = mesh.vertStart[v]; q < mesh.vertStart[v + 1]; q++) {
        const t = mesh.vertTris[q];
        if (side[t] & SIDE.A) a = t; else if (side[t] & SIDE.B) b = t;
      }
      if (a < 0 || b < 0) continue;
      const { s } = frame.locate(P[v]);
      if (s <= policy.tolerance || s >= frame.length - policy.tolerance) continue; // the fused ends start at the span ends
      welded[v] = 1;
      addEvent('invalid-coincidence', 'welded', Math.min(a, b), Math.max(a, b), [P[v]], { shared: 1 });
      for (let q = mesh.vertStart[v]; q < mesh.vertStart[v + 1]; q++) uncertain[mesh.vertTris[q]] = 1;
    }
    return welded;
  }

  // --- touching segments: neighbourhood test 1, at most one event per pair
  let flipDepth = -1, flipUnknown = false, flipLine = null;
  /** k1, k2: local edges carrying the segment, -1 for the interior. */
  function checkSegment(i, k1, j, k2) {
    const r = local.segmentSides(k1 < 0 ? -1 : triEdge[3 * i + k1], i, k2 < 0 ? -1 : triEdge[3 * j + k2], j);
    if (r === LOCAL.INSIDE) { if (local.found.depth > flipDepth) { flipDepth = local.found.depth; flipLine = segmentPoints(i, k1, j, k2); } }
    else if (r === LOCAL.UNKNOWN) flipUnknown = true;
  }
  function reportFlips(i, j, points, shared) {
    if (flipDepth >= near) addEvent('crossing', 'coplanar-side-flip', i, j, flipLine, { gap: -flipDepth, shared }); // witness: the line where sides swap
    else if (flipDepth >= 0) addEvent('unresolved', nearCode, i, j, points, { gap: -flipDepth, shared });
    else if (flipUnknown) addEvent('unresolved', 'uncertified-touch', i, j, points, { shared });
    const clean = flipDepth < 0 && !flipUnknown;
    flipDepth = -1; flipUnknown = false;
    return clean;
  }

  function areaPair(i, j, shared, rule) {
    const poly = overlapPolygon(mesh, i, j, R), area = polygonArea(poly);
    const points = poly.length ? poly : [corners(i)[0]]; // thinner than rounding: a witness point, never a patch
    const extra = { area, shared };
    if (!R.opposing) return void coincidence('invalid-coincidence', 'duplicate-same-orientation', i, j, points, extra);
    if (shared ? rule !== 2 : rule === 0) return void coincidence('invalid-coincidence', shared ? 'adjacent-inversion' : 'forbidden-pair', i, j, points, extra);
    const across = (side[i] & SIDE.A && side[j] & SIDE.B) || (side[i] & SIDE.B && side[j] & SIDE.A);
    if (across) {
      // Coincident and opposing, but with both materials on the wrong side of
      // the plane, would be two bodies overlapping back to back.
      const a = side[i] & SIDE.A ? i : j, n = frame.normalAt(points[0]);
      const facing = normal[3 * a] * n[0] + normal[3 * a + 1] * n[1] + normal[3 * a + 2] * n[2];
      if (!(facing < 0) || !(normalDot(i, j) <= policy.normalDotMax)) return void coincidence('invalid-coincidence', 'normal-not-opposing', i, j, points, extra);
    }
    const { mask1, mask2, collinear } = R;
    for (let k = 0; k < 3; k++) {
      if (mask1 & (1 << k)) checkSegment(i, k, j, -1);
      if (mask2 & (1 << k)) checkSegment(i, -1, j, k);
    }
    for (let b = 0; b < 9; b++) if (collinear & (1 << b)) checkSegment(i, (b / 3) | 0, j, b % 3);
    addPartner(i, j);
    if (!reportFlips(i, j, points, shared)) return;
    const event = coincidence('allowed-contact', shared ? 'hinge-contact' : 'contact', i, j, points, extra);
    if (!measured) contacts.push({ i, j, mask1, mask2, poly, area, across: !!across, event });
  }

  // Touches without area are judged after all patches are known.
  const pointTouches = [], segmentTouches = [], nearMisses = [];

  /**
   * Two opposing faces that touch in a line or point, but leave each other's plane by
   * less than the floor. Nobody can tell the wedge between them from contact. Faces that
   * only lie side by side along the line do not cover each other and have no such wedge.
   */
  function barelyOpen(i, j) {
    if (normalDot(i, j) > -0.5) return false;
    const reach = (t, o) => Math.max(...corners(o).map((x) => Math.abs(planeDistance(mesh, t, x))));
    const lift = Math.min(reach(i, j), reach(j, i));
    return lift < near && lateralGap(i, j) < -near && lateralGap(j, i) < -near && !isCoplanar(i, j);
  }

  function segmentPair(i, j, shared, rule) {
    const k1 = R.edge1, k2 = R.edge2;
    const e1 = R.edge1 < 0 ? -1 : triEdge[3 * i + R.edge1], e2 = R.edge2 < 0 ? -1 : triEdge[3 * j + R.edge2];
    const pts = segmentPoints(i, R.edge1, j, R.edge2);
    if (rule === 0) return void coincidence('invalid-coincidence', 'forbidden-pair', i, j, pts, { shared });
    if (e1 >= 0) addSegment(edgeTouched, e1, pts[0], pts[1]); else addSegment(features, i, pts[0], pts[1]);
    if (e2 >= 0) addSegment(edgeTouched, e2, pts[0], pts[1]); else addSegment(features, j, pts[0], pts[1]);
    checkSegment(i, k1, j, k2);
    addPartner(i, j);
    if (!reportFlips(i, j, pts, shared)) return;
    if (!shared && barelyOpen(i, j)) addEvent('unresolved', nearCode, i, j, pts, { gap: 0 });
    else segmentTouches.push([i, j, e1, e2, pts, shared]);
  }

  /** End points of a touching segment: the carrying edge clipped by the other triangle (float, witnesses only). */
  function segmentPoints(i, k1, j, k2) {
    const [host, t, k] = k2 >= 0 ? [i, j, k2] : [j, i, k1];
    const a = P[idx[3 * t + k]], b = P[idx[3 * t + ((k + 1) % 3)]];
    const u = (mesh.axis[host] + 1) % 3, v = (mesh.axis[host] + 2) % 3, sg = axisSign[host];
    let lo = 0, hi = 1;
    for (let f = 0; f < 3; f++) {
      const c = P[idx[3 * host + f]], d = P[idx[3 * host + ((f + 1) % 3)]];
      const h = (p) => sg * ((d[u] - c[u]) * (p[v] - c[v]) - (d[v] - c[v]) * (p[u] - c[u]));
      const ha = h(a), hb = h(b);
      // The carrying edge itself, or a line within rounding of it, does not clip.
      const scale = 1e-12 * (Math.abs(d[u] - c[u]) + Math.abs(d[v] - c[v])) * (Math.abs(b[u] - a[u]) + Math.abs(b[v] - a[v]));
      if (Math.max(Math.abs(ha), Math.abs(hb)) <= scale) continue;
      if (ha < 0 && hb > 0) lo = Math.max(lo, ha / (ha - hb));
      else if (ha > 0 && hb < 0) hi = Math.min(hi, ha / (ha - hb));
      else if (ha <= 0 && hb <= 0) { if (ha > hb) hi = 0; else lo = 1; } // only its better end can touch
    }
    if (lo > hi) lo = hi = (lo + hi) / 2;
    const at = (w) => (w === 0 ? a : w === 1 ? b : [a[0] + w * (b[0] - a[0]), a[1] + w * (b[1] - a[1]), a[2] + w * (b[2] - a[2])]);
    return [at(lo), at(hi)];
  }

  function touchPoint(i, j) {
    if (R.kind1 === LOC.VERTEX) return P[idx[3 * i + R.at1]];
    if (R.kind2 === LOC.VERTEX) return P[idx[3 * j + R.at2]];
    const a = P[idx[3 * i + R.at1]], b = P[idx[3 * i + ((R.at1 + 1) % 3)]];
    const da = planeDistance(mesh, j, a), db = planeDistance(mesh, j, b), w = da / (da - db);
    return Number.isFinite(w) ? [a[0] + w * (b[0] - a[0]), a[1] + w * (b[1] - a[1]), a[2] + w * (b[2] - a[2])] : a;
  }

  /** Overlap of two crossing triangles along the edge directions that could still part them. A shift of that length undoes the crossing. */
  function edgeOverlap(i, j) {
    const A = corners(i), B = corners(j), o = A[0];
    const rel = (p) => [p[0] - o[0], p[1] - o[1], p[2] - o[2]], a = A.map(rel), b = B.map(rel);
    let least = Infinity;
    for (let k = 0; k < 3; k++) for (let m = 0; m < 3; m++) {
      const p = a[k], q = a[(k + 1) % 3], r = b[m], s = b[(m + 1) % 3];
      const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = s[0] - r[0], vy = s[1] - r[1], vz = s[2] - r[2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z);
      if (!(l > 0)) continue;
      const h = (c) => (x * c[0] + y * c[1] + z * c[2]) / l, ha = a.map(h), hb = b.map(h);
      least = Math.min(least, Math.max(...ha) - Math.min(...hb), Math.max(...hb) - Math.min(...ha));
    }
    return least;
  }

  /** Depth of a transversal pair: the smallest shift that undoes it, and its witness segment. */
  function crossingPair(i, j, shared) {
    let depth = edgeOverlap(i, j);
    const hits = [];
    for (const [t, u] of [[i, j], [j, i]]) {
      const c = corners(u), d = c.map((p) => planeDistance(mesh, t, p));
      depth = Math.min(depth, Math.max(...d), -Math.min(...d));
      const ends = [];
      for (let k = 0; k < 3; k++) {
        const a = d[k], b = d[(k + 1) % 3];
        if ((a > 0 && b <= 0) || (a <= 0 && b > 0)) { const w = a / (a - b), p = c[k], q = c[(k + 1) % 3]; ends.push(p.map((x, m) => x + w * (q[m] - x))); }
      }
      hits.push(ends);
    }
    let points = [], length = 0;
    if (hits[0].length === 2 && hits[1].length === 2) {
      const [a, b] = hits[0], [c, e] = hits[1];
      const span = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      const [o, z] = span(a, b) >= span(c, e) ? [a, b] : [c, e];
      const pos = (p) => (p[0] - o[0]) * (z[0] - o[0]) + (p[1] - o[1]) * (z[1] - o[1]) + (p[2] - o[2]) * (z[2] - o[2]);
      const sorted = [a, b, c, e].sort((p, q) => pos(p) - pos(q));
      points = [sorted[1], sorted[2]]; // overlap of two intervals: the middle two ends
      length = span(points[0], points[1]);
    } else points = [corners(i)[0]];
    if (!(depth > 0)) depth = 0;
    if (depth < near || length < near) addEvent('unresolved', nearCode, i, j, points, { gap: -depth, shared });
    else addEvent('crossing', 'transversal', i, j, points, { gap: -depth, shared });
  }

  /** Neighbours that share a corner or edge and are folded together, but not exactly. */
  function nearlyFolded(i, j, shared) {
    const free = (t, o) => { const r = []; for (let k = 0; k < 3; k++) { const v = idx[3 * t + k]; if (v !== idx[3 * o] && v !== idx[3 * o + 1] && v !== idx[3 * o + 2]) r.push(v); } return r; };
    const fi = free(i, j), fj = free(j, i);
    const flat = (t, vs) => { let m = 0; for (const v of vs) m = Math.max(m, Math.abs(planeDistance(mesh, t, P[v]))); return m; };
    const h = Math.min(flat(i, fj), flat(j, fi));
    if (h >= near) return;
    // Overlap of the two corners in projection. Only a line through the shared
    // corner, or the shared edge itself, can separate them.
    const ax = mesh.axis[i], g1 = axisSign[i];
    const g2 = orient2d(...corners(j), ax);
    if (g2 === 0) return void addEvent('unresolved', nearCode, i, j, corners(j), { gap: h, shared });
    const sharedCount = (t, k, o) => { let n = 0; for (const v of [idx[3 * t + k], idx[3 * t + ((k + 1) % 3)]]) if (v === idx[3 * o] || v === idx[3 * o + 1] || v === idx[3 * o + 2]) n++; return n; };
    for (let k = 0; k < 3; k++) {
      if (sharedCount(i, k, j) >= shared && fj.every((v) => edgeSign(i, k, v, ax, g1) <= 0)) return;
      if (sharedCount(j, k, i) >= shared && fi.every((v) => edgeSign(j, k, v, ax, g2) <= 0)) return;
    }
    addEvent('unresolved', nearCode, i, j, corners(j), { gap: h, shared });
  }
  const reach = Math.max(policy.tolerance, floor);
  /** Lower bound on the distance: how far j stays outside one edge of i, measured in i's plane. Negative: how far it reaches in. */
  function lateralGap(i, j) {
    const nx = normal[3 * i], ny = normal[3 * i + 1], nz = normal[3 * i + 2];
    let best = -Infinity;
    for (let k = 0; k < 3; k++) {
      const a = P[idx[3 * i + k]], b = P[idx[3 * i + ((k + 1) % 3)]];
      const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
      const mx = ey * nz - ez * ny, my = ez * nx - ex * nz, mz = ex * ny - ey * nx; // points out of the edge
      let low = Infinity;
      for (let v = 0; v < 3; v++) { const p = P[idx[3 * j + v]]; low = Math.min(low, (p[0] - a[0]) * mx + (p[1] - a[1]) * my + (p[2] - a[2]) * mz); }
      low /= Math.sqrt(mx * mx + my * my + mz * mz);
      if (low > best) best = low;
    }
    return best;
  }
  function disjointPair(i, j) {
    counts.separated++;
    // Cheap lower bound before the full distance.
    let lo1 = Infinity, lo2 = Infinity, s1 = 0, s2 = 0;
    for (let k = 0; k < 3; k++) {
      const a = planeDistance(mesh, i, P[idx[3 * j + k]]), b = planeDistance(mesh, j, P[idx[3 * i + k]]);
      s1 += Math.sign(a); s2 += Math.sign(b);
      lo1 = Math.min(lo1, Math.abs(a)); lo2 = Math.min(lo2, Math.abs(b));
    }
    if ((Math.abs(s1) === 3 && lo1 > 2 * reach) || (Math.abs(s2) === 3 && lo2 > 2 * reach)) return;
    if (lateralGap(i, j) > 2 * reach || lateralGap(j, i) > 2 * reach) return;
    const { distance, p, q } = triangleDistance(corners(i), corners(j));
    if (distance >= reach) return;
    if (isCoplanar(i, j)) {
      // A lateral gap inside one plane. Whether the sheet continues there is
      // decided exactly by coverage and path, except for pairs that must not touch.
      if (distance < near && allowed(mat[i], mat[j]) === 0) { counts.separated--; addEvent('unresolved', nearCode, i, j, [p, q], { gap: distance }); }
      return;
    }
    if (distance < near) { nearMisses.push([i, j, distance, p, q]); return; }
    counts.subToleranceGaps++;
    if (separatedListed++ < policy.maxSeparatedEvents) addEvent('separated', 'sub-tolerance-gap', i, j, [p, q], { gap: distance });
  }

  function degeneratePair(i, j, shared) {
    if (shared) return;
    const { distance, p, q } = triangleDistance(corners(i), corners(j));
    if (!(distance > reach)) addEvent('unresolved', 'degenerate-triangle', i, j, [p, q], { gap: Number.isFinite(distance) ? distance : null });
    else counts.separated++;
  }

  /**
   * Neighbours sharing corner k of i only: when, along i's projection axis, both
   * free corners of j lie strictly outside an edge of i through the shared
   * corner, the triangles meet nowhere else and are not folded together.
   */
  function besideCorner(i, j, k) {
    const v = idx[3 * i + k], ax = mesh.axis[i], sg = axisSign[i];
    const at = idx[3 * j] === v ? 0 : idx[3 * j + 1] === v ? 1 : 2;
    const x = idx[3 * j + ((at + 1) % 3)], y = idx[3 * j + ((at + 2) % 3)];
    if (edgeSign(i, k, x, ax, sg) < 0 && edgeSign(i, k, y, ax, sg) < 0) return true;
    const h = (k + 2) % 3;
    return edgeSign(i, h, x, ax, sg) < 0 && edgeSign(i, h, y, ax, sg) < 0;
  }

  const isShared = (v, j) => v === idx[3 * j] || v === idx[3 * j + 1] || v === idx[3 * j + 2];

  for (let q = 0; q < pairCount; q++) {
    const i = pairs[2 * q], j = pairs[2 * q + 1];
    const a = idx[3 * i], b = idx[3 * i + 1], c = idx[3 * i + 2];
    const ha = isShared(a, j), hb = isShared(b, j), hc = isShared(c, j);
    const shared = (ha ? 1 : 0) + (hb ? 1 : 0) + (hc ? 1 : 0);
    if (axisSign[i] === 0 || axisSign[j] === 0) { degeneratePair(i, j, shared); continue; }
    if (shared === 0) counts.narrowPairs++;
    else {
      counts.neighbourPairs++;
      if ((side[i] | side[j]) & SIDE.A && (side[i] | side[j]) & SIDE.B && ((ha && weld[a]) || (hb && weld[b]) || (hc && weld[c]))) continue; // reported per vertex
      if (shared === 3) {
        const same = idx[3 * j] === a ? idx[3 * j + 1] === b : idx[3 * j + 1] === a ? idx[3 * j + 2] === b : idx[3 * j] === b;
        const hinge = !same && allowed(mat[i], mat[j]) === 2;
        if (hinge) coincidence('allowed-contact', 'hinge-contact', i, j, corners(i), { area: mesh.area[i], shared });
        else addEvent('invalid-coincidence', same ? 'duplicate-same-orientation' : 'adjacent-inversion', i, j, corners(i), { area: mesh.area[i], shared });
        continue;
      }
      if (shared === 2) {
        // Two planes through a common edge meet only there unless they coincide.
        const v = isShared(idx[3 * j], i) ? (isShared(idx[3 * j + 1], i) ? idx[3 * j + 2] : idx[3 * j + 1]) : idx[3 * j];
        // Beyond the shared edge in projection: neither folded nor nearly so.
        if (edgeSign(i, ha ? (hb ? 0 : 2) : 1, v, mesh.axis[i], axisSign[i]) <= 0) continue;
        if (planeSign(i, v) !== 0) { nearlyFolded(i, j, 2); continue; }
      }
    }
    if (shared === 1 && besideCorner(i, j, ha ? 0 : hb ? 1 : 2)) continue;
    const rel = relate(i, j);
    if (rel === REL.DISJOINT) { disjointPair(i, j); continue; }
    if (rel === REL.CROSS) { crossingPair(i, j, shared); continue; }
    if (rel === REL.POINT) {
      if (shared) { if (!R.coplanar) nearlyFolded(i, j, shared); continue; }
      const rule = allowed(mat[i], mat[j]);
      if (rule === 0) { coincidence('invalid-coincidence', 'forbidden-pair', i, j, [touchPoint(i, j)], null); continue; }
      if (barelyOpen(i, j)) { addEvent('unresolved', nearCode, i, j, [touchPoint(i, j)], { gap: 0 }); continue; }
      pointTouches.push(i, R.kind1, R.at1, j, R.kind2, R.at2);
      continue;
    }
    if (rel === REL.SEGMENT) {
      if (shared === 2) continue; // coplanar neighbours on opposite sides of their edge
      segmentPair(i, j, shared, allowed(mat[i], mat[j]));
      continue;
    }
    areaPair(i, j, shared, allowed(mat[i], mat[j]));
  }
  const t1 = now();

  // --- deferred touches
  const stamp = new Int32Array(nt);
  let tick = 0;
  const areaPartner = new Set(contacts.map((c) => c.i * nt + c.j));
  if (measured) for (const e of events) if (e.area > 0) areaPartner.add(e.triangles[0] * nt + e.triangles[1]);
  function connected(facesA, facesB, onlyArea) {
    tick++;
    for (let k = 0; k < facesB.length; k++) stamp[facesB[k]] = tick;
    for (let k = 0; k < facesA.length; k++) {
      const f = facesA[k], list = partners[f];
      if (!list) continue;
      for (let m = 0; m < list.length; m++) {
        const g = list[m];
        if (stamp[g] !== tick) continue;
        if (!onlyArea || areaPartner.has(f < g ? f * nt + g : g * nt + f)) return true;
      }
    }
    return false;
  }
  for (let q = 0; q < pointTouches.length; q += 6) {
    const i = pointTouches[q], k1 = pointTouches[q + 1], at1 = pointTouches[q + 2];
    const j = pointTouches[q + 3], k2 = pointTouches[q + 4], at2 = pointTouches[q + 5];
    if (local.simpleAt(k1, at1, i) && local.simpleAt(k2, at2, j) && connected(local.facesAt(k1, at1, i), local.facesAt(k2, at2, j), false)) { counts.impliedTouches++; continue; }
    R.kind1 = k1; R.at1 = at1; R.kind2 = k2; R.at2 = at2;
    const x = touchPoint(i, j);
    if (k1 === LOC.FACE) addSegment(features, i, x, x);
    if (k2 === LOC.FACE) addSegment(features, j, x, x);
    const r = local.isolatedPoint(k1, at1, i, k2, at2, j);
    if (r === LOCAL.APART) coincidence('allowed-contact', 'point-touch', i, j, [x], null);
    else if (r === LOCAL.INSIDE && local.found.depth >= near) addEvent('crossing', 'coplanar-side-flip', i, j, [x], { gap: -local.found.depth });
    else addEvent('unresolved', 'uncertified-touch', i, j, [x], null);
  }
  const facesOf = (e, t) => (e < 0 ? [t] : Array.from(mesh.edgeSlots.subarray(mesh.edgeStart[e], mesh.edgeStart[e + 1]), (x) => (x / 3) | 0));
  for (const [i, j, e1, e2, pts, shared] of segmentTouches) {
    if (connected(facesOf(e1, i), facesOf(e2, j), true)) { counts.impliedTouches++; continue; }
    coincidence('allowed-contact', 'edge-touch', i, j, pts, { shared });
  }
  for (const [i, j, gap, p, q] of nearMisses) {
    counts.separated--;
    if (!measured && besidePatch(i, j, p)) { counts.separated++; continue; }
    addEvent('unresolved', nearCode, i, j, [p, q], { gap });
  }

  /**
   * Two faces that rise from the rim of a certified patch get arbitrarily close
   * to each other at that rim. When both stand next to the same patch and the
   * near spot lies on it, the closeness is explained and the exact disjointness
   * can be trusted. Anywhere else a gap below the floor stays unresolved.
   */
  function besidePatch(i, j, p) {
    const ring = (t) => { const r = new Set(); for (let k = 0; k < 3; k++) for (let v = idx[3 * t + k], q = mesh.vertStart[v]; q < mesh.vertStart[v + 1]; q++) r.add(mesh.vertTris[q]); return r; };
    const ri = ring(i), rj = ring(j);
    // The faces must open clearly wider than the floor, so that they are not two
    // sheets running side by side at a distance nobody can tell from contact.
    const lift = Math.min(
      Math.max(...corners(j).map((x) => Math.abs(planeDistance(mesh, i, x)))),
      Math.max(...corners(i).map((x) => Math.abs(planeDistance(mesh, j, x)))),
    );
    if (lift < 1024 * floor) return false;
    const close = (t) => { const c = closestOnTriangle(p, ...corners(t)); return Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]) <= 4 * floor; };
    for (const f of ri) for (const g of partners[f] ?? []) if (rj.has(g) && areaPartner.has(f < g ? f * nt + g : g * nt + f) && close(f) && close(g)) return true;
    return false;
  }
  timing.narrowMs = t1 - timing.mark;
  timing.neighbourhoodMs = now() - t1;

  return { events, counts, contacts, features, uncertain, edgeTouched, addEvent, near };
}
