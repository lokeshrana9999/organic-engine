// Length-exact spine, and the route that lays it on a support. Adapted from vendor/study/leaf/core/spine.js.
//
// The spine is a chain of short segments, each with a constant turning rate: bend (towards the
// front) and twist (about the spine). Every segment is a helical arc whose length is exactly
// s1 - s0, so no pose can stretch the spine.
//
// Frame: T root to tip, B towards the left edge, N = T x B out of the front.
//   dT/ds = bend * N,   dN/ds = -bend * T - twist * B,   dB/ds = twist * N
//
// The study knew one kind of support, a round branch, and used its centreline for a first guess and
// its angle around the axis to measure the wrap. Here the support is any Obstacle. The first guess
// comes from sighting along straight lines that just graze it, and the wrap from its normals.
import type { Issue, Status, Vec3 } from '../../contract/types.ts';
import { DEG, angle, cross, dot, mad, mul, reject, unit } from '../../math/vec.ts';
import type { Support } from './obstacle.ts';
import type { Strip } from './spec.ts';

export interface Pose {
  P: Vec3;
  T: Vec3;
  B: Vec3;
  N: Vec3;
}

/** From s0 to s1 the spine turns by `bend` and `twist` radians per mm. */
export type Segment = readonly [s0: number, s1: number, bend: number, twist: number];

export function advance(p: Pose, bend: number, twist: number, h: number): Pose {
  const w = Math.sqrt(bend * bend + twist * twist), { P, T, B, N } = p;
  if (Math.abs(w * h) < 1e-14) return { P: mad(P, T, h), T, B, N };
  // World rotation axis = (twist T - bend B) / w.
  const ct = twist / w, cb = bend / w, a = w * h, s = Math.sin(a), c = Math.cos(a), v = 1 - c;
  const T2: number[] = [], N2: number[] = [], B2: number[] = [], P2: number[] = [];
  const f1 = s / w, f2 = v / w, f3 = h - s / w;
  for (let i = 0; i < 3; i++) {
    const k = ct * T[i] - cb * B[i];
    // k x T = cb N ; k x N = -ct B - cb T ; k x B = ct N
    T2.push(T[i] * c + cb * N[i] * s + k * ct * v);
    N2.push(N[i] * c - (ct * B[i] + cb * T[i]) * s);
    B2.push(B[i] * c + ct * N[i] * s - k * cb * v);
    P2.push(P[i] + T[i] * f1 + cb * N[i] * f2 + k * ct * f3);
  }
  return { P: P2 as unknown as Vec3, T: T2 as unknown as Vec3, B: B2 as unknown as Vec3, N: N2 as unknown as Vec3 };
}

/** v turned about the unit axis k. */
function rotate(v: Vec3, k: Vec3, a: number): Vec3 {
  const c = Math.cos(a), s = Math.sin(a), d = dot(k, v) * (1 - c), x = cross(k, v);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
}

/** How an unlocked root turned to meet the support, radians. */
export interface Adjust {
  pitch: number;
  roll: number;
}

export function rootPose(base: Strip['base'], adjust?: Adjust): Pose {
  let T = unit(base.direction), N = unit(reject(base.facing, T)), B = cross(N, T);
  if (adjust) {
    // Roll about T, then pitch towards the front.
    N = rotate(N, T, adjust.roll);
    B = rotate(B, T, adjust.roll);
    const k = mul(B, -1);
    T = rotate(T, k, adjust.pitch);
    N = rotate(N, k, adjust.pitch);
  }
  return { P: base.position, T, B, N };
}

// ---- controls

/** Raised cosine with unit integral over [a, b]. */
const bump = (s: number, a: number, b: number): number => (s <= a || s >= b || b <= a ? 0 : (1 - Math.cos((2 * Math.PI * (s - a)) / (b - a))) / (b - a));

/** How much of a bump over [a, b] lies before s. */
export function bumpIntegral(s: number, a: number, b: number): number {
  if (s <= a || b <= a) return 0;
  if (s >= b) return 1;
  const t = (s - a) / (b - a);
  return t - Math.sin(2 * Math.PI * t) / (2 * Math.PI);
}

/** The stretch over which each control acts. */
export function regionsOf(strip: Strip): Record<'rootBend' | 'middleBend' | 'tipBend' | 'roll', readonly [number, number]> {
  const L = strip.blade.length, p = strip.blade.pinned;
  return { rootBend: [p, 0.36 * L], middleBend: [0.25 * L, 0.75 * L], tipBend: [L - strip.controls.looseTip, L], roll: [p, L] };
}

export function controlRates(strip: Strip, withRoll: boolean): (s: number) => [number, number] {
  const c = strip.controls, at = regionsOf(strip);
  const bends = ([[c.rootBend * DEG, ...at.rootBend], [c.middleBend * DEG, ...at.middleBend], [c.tipBend * DEG, ...at.tipBend]] as const).filter((q) => q[0] !== 0);
  return (s) => {
    let bend = 0;
    for (const [total, a, b] of bends) bend += total * bump(s, a, b);
    return [bend, withRoll ? c.roll * DEG * bump(s, ...at.roll) : 0];
  };
}

// ---- route

export interface Route {
  contactStart: number;
  contactEnd: number;
  /** Pose of the spine where contact starts and where it ends. */
  start: Pose;
  end: Pose;
  chain: Segment[];
  /** Spine length and angle gone round the support, radians, along the contact. */
  trace: { s: number; swept: number }[];
  /** Turning rates of the approach. */
  approach(s: number): [number, number];
  /** Set when the root was free to turn. */
  adjust?: Adjust;
  /** What is left of the approach's three equations, and how many starts and steps it took. */
  solver: { residual: number; iterations: number; attempts: number };
  /** Most that the spine strayed from its distance to the support, mm. */
  drift: number;
  /** Where the support stops curving away from the strip. */
  unsupported?: { s: number; at: Vec3; curvature: number };
  /** False when the wrap was not reached within the search length. */
  complete: boolean;
}

type Fail = { status: Exclude<Status, 'ok' | 'invalid-input'>; issue: Issue };

const DIRECTIONS = 36;
/** Halvings of the step between two of them: a sixth of a degree is close enough for a first guess. */
const CLOSING = 6;
/** A search for the wrap goes no further than this many blade lengths. */
const REACH = 6;

/**
 * Finds the one-parameter approach (bend just after the pin, twist along the approach, contact place)
 * that lands the spine on the support with the face flat against it, then follows a geodesic of the
 * offset surface until the support's normal has turned by the requested wrap.
 */
export function solveRoute(strip: Strip, on: Support): Route | Fail {
  const { length: L, thickness, pinned: pin } = strip.blade, { approachWindow: win, wrap } = strip.route, locked = strip.base.locked;
  const sg = strip.route.face === 'back' ? 1 : -1; // support normal = sg * N in contact
  const d0 = thickness / 2 + on.facetError;
  const grid = L / (strip.sampling.stations * 2), controls = controlRates(strip, false);
  const hasControls = strip.controls.rootBend !== 0 || strip.controls.middleBend !== 0;
  const root = rootPose(strip.base), parts = [strip.part, on.part];
  const fail = (status: Fail['status'], code: string, message: string, more: Partial<Issue> = {}): Fail => ({ status, issue: { code, message, parts, at: root.P, ...more } });

  const approachEnd = locked ? pin + win : pin;
  let ramp = 1; // share of the approach controls in use; only the fallback solve changes it
  const rates = (s: number, x: Vec3): [number, number] => {
    const c = controls(s);
    c[0] *= ramp;
    return locked ? [c[0] + x[0] * bump(s, pin, pin + win), c[1] + (s > pin ? x[1] / (x[2] - pin) : 0)] : c;
  };
  const approach = (x: Vec3): Pose => {
    const sc = x[2];
    let s = Math.min(pin, sc), pose = advance(locked ? root : rootPose(strip.base, { pitch: x[0], roll: x[1] }), 0, 0, s);
    while (s < sc - 1e-13) {
      let e = Math.min(sc, (Math.floor(s / grid + 1e-9) + 1) * grid);
      if (!hasControls && s >= approachEnd) e = sc;
      const c = rates((s + e) / 2, x);
      pose = advance(pose, c[0], c[1], e - s);
      s = e;
    }
    return pose;
  };
  /** Closest place on the support: signed distance and normal. */
  const touch = (p: Vec3) => {
    const f = on.foot(p);
    return { n: f.normal, d: (p[0] - f.point[0]) * f.normal[0] + (p[1] - f.point[1]) * f.normal[1] + (p[2] - f.point[2]) * f.normal[2] };
  };
  const residual = (x: Vec3) => {
    const p = approach(x), f = touch(p.P);
    return { p, f, F: [f.d - d0, dot(p.T, f.n), dot(p.B, f.n)] as Vec3, side: sg * dot(p.N, f.n) };
  };

  const room = on.clearance(root.P);
  // No answer is not the same as no room: nothing is known about whether the strip is possible.
  if (!Number.isFinite(room)) return fail('numerical-failure', 'no-distance', `'${on.part}' gives no distance at the root of '${strip.part}'.`, { hint: 'Move the root a little.' });
  if (room < d0) return fail('infeasible', 'root-inside-support', `The root of '${strip.part}' sits inside '${on.part}'.`, { observed: room, limit: d0, unit: 'mm' });

  const newton = (from: Vec3) => {
    const norm = (F: Vec3) => Math.hypot(F[0], 10 * F[1], 10 * F[2]);
    let x = from, r = residual(x), e = norm(r.F), it = 0;
    for (; it < 40 && e > 1e-10; it++) {
      const J: number[][] = [[], [], []];
      for (let k = 0; k < 3; k++) {
        const st = k === 2 ? 1e-5 : 1e-6, nudge = (by: number) => x.map((v, i) => (i === k ? v + by : v)) as unknown as Vec3;
        const a = residual(nudge(st)).F, b = residual(nudge(-st)).F;
        for (let i = 0; i < 3; i++) J[i][k] = (a[i] - b[i]) / (2 * st);
      }
      const dx = solve3(J, r.F);
      if (!dx) break;
      let t = Math.min(1, 0.6 / Math.abs(dx[0] || 1e-9), 0.6 / Math.abs(dx[1] || 1e-9), 25 / Math.abs(dx[2] || 1e-9)), better = false;
      for (let b = 0; b < 12; b++, t /= 2) {
        const y = mad(x, dx, -t);
        if (y[2] < pin + 0.5 || y[2] > REACH * L) continue;
        const ry = residual(y), ey = norm(ry.F);
        if (ey < e || ey < 1e-10) { x = y; r = ry; e = ey; better = true; break; }
      }
      if (!better) break;
    }
    return { x, r, e, it, ok: e < 1e-8 && r.side > 0 && Math.abs(x[1]) < Math.PI && Math.abs(x[0]) < 1.5 * Math.PI };
  };

  const pivot = locked ? pin + win / 2 : 0, eye = mad(root.P, root.T, pivot), sights = grazes(on, d0, eye, root, sg, REACH * L);
  if (!sights && !Number.isFinite(on.clearance(eye))) return fail('numerical-failure', 'no-distance', `'${on.part}' gives no distance just ahead of the root of '${strip.part}'.`, { at: eye, hint: 'Move the root a little.' });
  if (!sights) return fail('infeasible', 'no-tangent-route', `'${on.part}' is too close to the root of '${strip.part}' for a straight approach.`);
  let attempts = 0;
  const attempt = () => {
    for (const g of sights) {
      const starts = locked ? [[1, g.twist], [1, 0], [1, g.twist + 0.5], [1, g.twist - 0.5], [1.25, g.twist], [0.8, g.twist], [1, g.twist + 1], [1, g.twist - 1]]
        : [[1, 0], [1, g.twist], [1.25, 0], [0.8, 0], [1, 0.5], [1, -0.5], [1, 1], [1, -1]];
      for (const [scale, twist] of starts) {
        attempts++;
        const n = newton([g.pitch, twist, Math.max(approachEnd + 1, pivot + g.far * scale)]);
        if (n.ok) return n;
      }
    }
    return null;
  };
  let sol = attempt();
  if (!sol && hasControls) {
    // Bring the approach controls in gradually from the plain route.
    ramp = 0;
    sol = attempt();
    for (let step = 0.125; sol && ramp < 1;) {
      const keep = ramp;
      ramp = Math.min(1, keep + step);
      attempts++;
      const n = newton(sol.x);
      if (n.ok && Math.abs(n.x[2] - sol.x[2]) < 25) sol = n;
      else {
        ramp = keep;
        step /= 2;
        if (step < 0.01) sol = null;
      }
    }
    ramp = 1;
  }
  if (!sol) return fail('numerical-failure', 'approach-not-converged', `No approach of '${strip.part}' to '${on.part}' was found from ${attempts} starts.`, { hint: 'Turn its heading or move its place, so that the support lies ahead of it and curves away.' });
  const x = sol.x, sc = x[2], solver = { residual: sol.e, iterations: sol.it, attempts };
  if (sc < approachEnd) {
    return fail('infeasible', 'approach-too-short', `Contact would start at ${sc.toFixed(1)} mm, inside the ${approachEnd.toFixed(1)} mm approach bend.`, { at: sol.r.p.P, observed: sc, limit: approachEnd, unit: 'mm' });
  }

  // Contact march: Lie-group midpoint rule on the offset surface.
  const chain: Segment[] = [], start = sol.r.p, target = wrap * DEG, cap = sc + REACH * L;
  const contactRates = (p: Pose): [number, number] => {
    // How the support's normal turns along the spine.
    const e = 1e-3, a = on.foot(mad(p.P, p.T, e)).normal, b = on.foot(mad(p.P, p.T, -e)).normal;
    const t: Vec3 = [(a[0] - b[0]) / (2 * e), (a[1] - b[1]) / (2 * e), (a[2] - b[2]) / (2 * e)];
    return [-sg * dot(p.T, t), -sg * dot(p.B, t)];
  };
  const mark = (p: Vec3, n: Vec3): Mark => ({ n, axis: on.axis?.(p) });
  let pose = start, here = mark(pose.P, sol.r.f.n), s = sc, swept = 0, dir = 0, drift = Math.abs(sol.r.f.d - d0), unsupported: Route['unsupported'];
  const trace = [{ s, swept }];
  const stepTo = (h: number) => {
    const c0 = contactRates(pose), mid = advance(pose, c0[0], c0[1], h / 2), c = contactRates(mid);
    const next = advance(pose, c[0], c[1], h), f = touch(next.P), there = mark(next.P, f.n);
    return { c, next, d: f.d, there, turned: turnedBetween(here, there) };
  };
  while (swept < target - 1e-12 && s < cap) {
    const e = (Math.floor(s / grid + 1e-9) + 1) * grid;
    let h = e - s, st = stepTo(h);
    if (!Number.isFinite(st.d + st.turned)) return fail('numerical-failure', 'support-lost', `'${on.part}' gives no closest point beside the strip at ${s.toFixed(1)} mm.`, { at: pose.P });
    if (!dir) dir = Math.sign(st.turned) || 1;
    if (-sg * st.c[0] <= 1e-6) { unsupported = { s, at: pose.P, curvature: st.c[0] }; break; }
    if (swept + dir * st.turned > target) {
      let lo = 0, hi = h, flo = swept - target, fhi = swept + dir * st.turned - target;
      for (let i = 0; i < 30; i++) {
        let m = lo + (hi - lo) * (-flo / (fhi - flo));
        if (!(m > lo && m < hi)) m = (lo + hi) / 2;
        st = stepTo(m);
        h = m;
        const fm = swept + dir * st.turned - target;
        if (Math.abs(fm) < 1e-13) break;
        if (fm > 0) { hi = m; fhi = fm; flo /= 2; } else { lo = m; flo = fm; fhi /= 2; }
        if (hi - lo < 1e-12) break;
      }
    }
    chain.push([s, s + h, st.c[0], st.c[1]]);
    pose = st.next;
    here = st.there;
    s += h;
    swept += dir * st.turned;
    drift = Math.max(drift, Math.abs(st.d - d0));
    trace.push({ s, swept });
  }
  return {
    contactStart: sc, contactEnd: s, start, end: pose, chain, trace, solver, drift, unsupported, complete: swept >= target - 1e-9,
    approach: (at) => rates(at, x), adjust: locked ? undefined : { pitch: x[0], roll: x[1] },
  };
}

interface Mark {
  n: Vec3;
  axis?: Vec3;
}

/**
 * Angle from one contact normal to the next. With an axis: around it, as the axis itself turns.
 * Without one: the plain angle between them. Along a straight pole of any section the two agree.
 */
function turnedBetween(a: Mark, b: Mark): number {
  if (!a.axis || !b.axis) return angle(a.n, b.n);
  // Carry the first normal over by the smallest rotation that takes one axis to the other.
  const v = cross(a.axis, b.axis), c = dot(a.axis, b.axis), x = cross(v, a.n), k = dot(v, a.n) / (1 + c);
  const carried: Vec3 = [a.n[0] * c + x[0] + v[0] * k, a.n[1] * c + x[1] + v[1] * k, a.n[2] * c + x[2] + v[2] * k];
  const from = reject(carried, b.axis), to = reject(b.n, b.axis);
  return Math.atan2(dot(b.axis, cross(from, to)), dot(from, to));
}

interface Graze {
  /** Turn from the root's direction towards the front, radians. */
  pitch: number;
  /** Turn about the line that lays the strip's face against the support there. */
  twist: number;
  /** Distance along the line to where it comes closest. */
  far: number;
}

/**
 * Straight lines from `eye` in the root's own bend plane that pass the support at distance d0, with
 * the support on the side of the chosen face. Null when the eye itself is too close.
 * Clearance never changes faster than one moves, so each line is walked in steps of the clearance.
 */
function grazes(on: Support, d0: number, eye: Vec3, root: Pose, sg: number, reach: number): Graze[] | null {
  if (!(on.clearance(eye) >= d0)) return null;
  const heading = (a: number): Vec3 => mad(mul(root.T, Math.cos(a)), root.N, Math.sin(a));
  const look = (a: number): { least: number; far: number } => {
    const way = heading(a);
    let least = Infinity, far = 0;
    for (let t = 0; t < reach;) {
      const c = on.clearance(mad(eye, way, t)) - d0;
      if (c < least) { least = c; far = t; }
      if (!(c > 0)) break;
      t += Math.max(c, 0.2);
    }
    return { least, far };
  };
  const step = (2 * Math.PI) / DIRECTIONS, seen = Array.from({ length: DIRECTIONS }, (_, i) => look((i - DIRECTIONS / 2) * step));
  const found: (Graze & { hit: boolean })[] = [];
  for (let i = 0; i < DIRECTIONS; i++) {
    const next = seen[(i + 1) % DIRECTIONS], last = seen[(i + DIRECTIONS - 1) % DIRECTIONS];
    let a = (i - DIRECTIONS / 2) * step, hit = seen[i].least <= 0;
    // Of a run of lines that hit, only the last one towards the free side is of use.
    if (hit ? (sg > 0 ? next : last).least <= 0 : seen[i].least > next.least || seen[i].least >= last.least) continue;
    if (!hit) {
      // Something slim may lie between two directions: close in on the nearest pass.
      let lo = a - step, hi = a + step;
      for (let k = 0; k < 16 && !hit; k++) {
        const p = lo + (hi - lo) * 0.382, q = lo + (hi - lo) * 0.618, x = look(p).least, y = look(q).least;
        if (x <= 0 || y <= 0) { a = x <= 0 ? p : q; hit = true; } else if (x < y) hi = q; else lo = p;
      }
      if (!hit) a = (lo + hi) / 2;
    }
    if (hit) {
      let under = a, clear = a + sg * step;
      for (let k = 0; k < CLOSING; k++) {
        const m = (under + clear) / 2;
        if (look(m).least <= 0) under = m; else clear = m;
      }
      a = clear;
    }
    const { far } = look(a), way = heading(a), n = on.foot(mad(eye, way, far)).normal, front = cross(way, root.B);
    found.push({ pitch: a, twist: Math.atan2(-sg * dot(n, root.B), sg * dot(n, front)), far, hit });
  }
  // Lines that truly touch come first, then those that turn the root least.
  return found.sort((a, b) => Number(b.hit) - Number(a.hit) || Math.abs(a.pitch) - Math.abs(b.pitch));
}

/** Solves A x = b for rows A, with partial pivoting. Null when A is singular. */
function solve3(A: readonly (readonly number[])[], b: Vec3): Vec3 | null {
  const m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (!(Math.abs(m[p][c]) >= 1e-14)) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k];
    }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}

// ---- the whole spine

/** Approach, contact, then the free controls, cut at every half station and at both ends of the contact. */
export function chainOf(strip: Strip, route: Route): Segment[] {
  const L = strip.blade.length, n = strip.sampling.stations * 2, grid = L / n, { contactStart: sc, contactEnd: se } = route;
  const cuts = Array.from({ length: n + 1 }, (_, i) => (i === n ? L : i * grid));
  for (const c of [sc, se]) if (c > 0 && c < L && !cuts.some((q) => Math.abs(q - c) < 1e-9)) cuts.push(c);
  cuts.sort((a, b) => a - b);
  const all = controlRates(strip, true);
  let k = 0;
  return cuts.slice(1).map((b, i): Segment => {
    const a = cuts[i], m = (a + b) / 2;
    if (m < strip.blade.pinned) return [a, b, 0, 0];
    if (m < sc) return [a, b, ...route.approach(m)];
    if (m >= se) return [a, b, ...all(m)];
    while (k + 1 < route.chain.length && route.chain[k][1] < m) k++;
    return [a, b, route.chain[k][2], route.chain[k][3]];
  });
}

/** Poses at count + 1 even stations. */
export function stationsOf(chain: readonly Segment[], root: Pose, L: number, count: number): Pose[] {
  const out = [root], ds = L / count;
  let pose = root;
  for (const [a, b, bend, twist] of chain) {
    pose = advance(pose, bend, twist, b - a);
    if (out.length <= count && Math.abs(b - out.length * ds) < 1e-7) out.push(pose);
  }
  return out;
}
