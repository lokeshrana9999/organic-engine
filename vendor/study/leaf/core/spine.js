// Length-exact spine. The spine is a chain of short segments, each with a
// constant body rotation rate: bend (toward the front), twist (about the
// spine). Every segment is a helical arc whose length is exactly s1 - s0, so
// no pose can stretch the spine.
//
// Frame: T root-to-tip, B toward the left edge, N = T x B out of the front.
//   dT/ds = bend * N,   dN/ds = -bend * T - twist * B,   dB/ds = twist * N
import { DEG, dot, rotate, sub, solve3 } from './vec.js';

// ---- pose integration -------------------------------------------------------
export function advance(p, bend, twist, h) {
  const w = Math.sqrt(bend * bend + twist * twist), { P, T, B, N } = p;
  if (w * h < 1e-14 && w * h > -1e-14) return { P: [P[0] + T[0] * h, P[1] + T[1] * h, P[2] + T[2] * h], T, B, N };
  // world rotation axis = (twist T - bend B) / w
  const ct = twist / w, cb = bend / w, a = w * h, s = Math.sin(a), c = Math.cos(a), v = 1 - c;
  const T2 = [0, 0, 0], N2 = [0, 0, 0], B2 = [0, 0, 0], P2 = [0, 0, 0];
  const f1 = s / w, f2 = v / w, f3 = h - s / w;
  for (let i = 0; i < 3; i++) {
    const k = ct * T[i] - cb * B[i];
    // k x T = cb N ; k x N = -ct B - cb T ; k x B = ct N
    T2[i] = T[i] * c + cb * N[i] * s + k * ct * v;
    N2[i] = N[i] * c - (ct * B[i] + cb * T[i]) * s;
    B2[i] = B[i] * c + ct * N[i] * s - k * cb * v;
    P2[i] = P[i] + T[i] * f1 + cb * N[i] * f2 + k * ct * f3;
  }
  return { P: P2, T: T2, B: B2, N: N2 };
}

export function basePoseOf(base, adjust) {
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  const place = (v) => rotate(rotate(rotate(v, X, base.roll * DEG), Z, base.pitch * DEG), Y, base.yaw * DEG);
  let T = place(X), N = place(Y), B = place([0, 0, -1]);
  if (adjust) { // unlocked base: roll about T, then pitch toward the front
    N = rotate(N, T, adjust.roll); B = rotate(B, T, adjust.roll);
    const k = [-B[0], -B[1], -B[2]];
    T = rotate(T, k, adjust.pitch); N = rotate(N, k, adjust.pitch);
  }
  return { P: [...base.position], T, B, N };
}

// ---- control regions ---------------------------------------------------------
// Raised-cosine influence with unit integral over [a, b].
export const bump = (s, a, b) => (s <= a || s >= b || b <= a ? 0 : (1 - Math.cos(2 * Math.PI * (s - a) / (b - a))) / (b - a));
export const bumpIntegral = (s, a, b) => {
  if (s <= a || b <= a) return 0; if (s >= b) return 1;
  const t = (s - a) / (b - a); return t - Math.sin(2 * Math.PI * t) / (2 * Math.PI);
};
export function controlRegions(request, fixture) {
  const L = fixture.blade.length, p = fixture.blade.pinned, loose = request.controls.looseTip;
  return {
    pinned: [0, p], rootBend: [p, 0.36 * L], middleBend: [0.25 * L, 0.75 * L],
    tipBend: [L - loose, L], roll: [p, L], cup: [p, L], curlLeft: [p, L], curlRight: [p, L],
  };
}
function controlRates(request, regions, freeOnly) {
  const c = request.controls, R = regions;
  const b = [[c.rootBend * DEG, ...R.rootBend], [c.middleBend * DEG, ...R.middleBend], [c.tipBend * DEG, ...R.tipBend]].filter((q) => q[0] !== 0);
  const roll = c.roll * DEG;
  return (s) => {
    let bend = 0;
    for (const q of b) bend += q[0] * bump(s, q[1], q[2]);
    return [bend, freeOnly ? 0 : roll * bump(s, R.roll[0], R.roll[1])];
  };
}

// ---- route solve --------------------------------------------------------------
// Finds the one-parameter approach (bend just after the pin, twist along the
// approach, contact position) that lands the spine on the branch with the face
// flat against it, then follows a geodesic of the offset surface until the
// branch normal has turned by the requested wrap angle.
export function solveRoute(request, fixture, branch, { wrap = request.route.wrap } = {}) {
  const { length: L, thickness: h, pinned: pin } = fixture.blade;
  const sg = request.route.face === 'back' ? 1 : -1;       // branch normal = sg * N in contact
  const d0 = h / 2, win = request.route.approachWindow, locked = request.base.lockDirection;
  const regions = controlRegions(request, fixture);
  const grid = L / (request.sampling.stations * 2);
  const ctl = controlRates(request, regions, true);
  const hasApproachControls = request.controls.rootBend !== 0 || request.controls.middleBend !== 0;
  const fail = (status, code, message, extra = {}) => ({ status, issue: { code, message, ...extra } });

  const approachEnd = locked ? pin + win : pin;
  let ramp = 1; // share of the approach sliders in use; only the fallback solve changes it
  function rates(s, x) {
    const c = ctl(s); c[0] *= ramp;
    if (!locked) return c;
    return [c[0] + x[0] * bump(s, pin, pin + win), c[1] + (s > pin ? x[1] / (x[2] - pin) : 0)];
  }
  function approach(x) {
    let pose = basePoseOf(request.base, locked ? null : { pitch: x[0], roll: x[1] });
    const sc = x[2]; pose = advance(pose, 0, 0, Math.min(pin, sc));
    let s = Math.min(pin, sc);
    while (s < sc - 1e-13) {
      let e = Math.min(sc, (Math.floor(s / grid + 1e-9) + 1) * grid);
      if (!hasApproachControls && s >= approachEnd) e = sc;
      const m = (s + e) / 2, c = rates(m, x);
      pose = advance(pose, c[0], c[1], e - s); s = e;
    }
    return pose;
  }
  const residual = (x) => {
    const p = approach(x), f = branch.foot(p.P);
    return { p, f, F: [f.d - d0, dot(p.T, f.n), dot(p.B, f.n)], side: sg * dot(p.N, f.n) };
  };

  // First guess: tangent line to a circle in the root's own bend plane.
  const root = basePoseOf(request.base), P0 = root.P;
  if (branch.clearance(P0) < d0) return fail('infeasible', 'root-inside-branch', 'The root sits inside the branch.');
  let best = null;
  for (let i = 0; i <= 80; i++) {
    const u = branch.half * (i / 40 - 1), F = branch.frameAt(u), off = Math.abs(dot(sub(F.c, P0), root.B));
    if (!best || off < best.off) best = { off, u, c: F.c };
  }
  const q = sub(best.c, P0), pivot = locked ? pin + win / 2 : 0;
  const qx = dot(q, root.T) - pivot, qy = dot(q, root.N), D = Math.hypot(qx, qy), phi = Math.atan2(qy, qx);
  const tried = [];
  function newton(x) {
    let r = residual(x), norm = (F) => Math.hypot(F[0], 10 * F[1], 10 * F[2]), e = norm(r.F), it = 0;
    for (; it < 40 && e > 1e-10; it++) {
      const J = [[], [], []];
      for (let k = 0; k < 3; k++) {
        const st = k === 2 ? 1e-5 : 1e-6, y = x.slice(), z = x.slice(); y[k] += st; z[k] -= st;
        const a = residual(y).F, b = residual(z).F;
        for (let i = 0; i < 3; i++) J[i][k] = (a[i] - b[i]) / (2 * st);
      }
      const dx = solve3(J, r.F.map((v) => -v));
      if (!dx) break;
      let t = Math.min(1, 0.6 / Math.abs(dx[0] || 1e-9), 0.6 / Math.abs(dx[1] || 1e-9), 25 / Math.abs(dx[2] || 1e-9)), ok = false;
      for (let b = 0; b < 12; b++, t /= 2) {
        const y = x.map((v, i) => v + t * dx[i]);
        if (y[2] < pin + 0.5 || y[2] > 6 * L) continue;
        const ry = residual(y), ey = norm(ry.F);
        if (ey < e || ey < 1e-10) { x = y; r = ry; e = ey; ok = true; break; }
      }
      if (!ok) break;
    }
    return { x, r, e, it, ok: e < 1e-8 && r.side > 0 && Math.abs(x[1]) < Math.PI && Math.abs(x[0]) < 1.5 * Math.PI };
  }
  const attempt = () => { for (const [scale, twist] of [[1, 0], [1.25, 0], [0.8, 0], [1, 0.5], [1, -0.5], [1.6, 0], [1, 1], [1, -1]]) {
    const re = branch.guessRadius(best.u) * scale + d0;
    if (D <= re) { tried.push({ scale, note: 'pivot inside guess circle' }); continue; }
    const n = newton([phi + sg * Math.asin(re / D), twist, Math.max(approachEnd + 1, pivot + Math.sqrt(D * D - re * re))]);
    tried.push({ scale, twist, ramp, residual: n.e, iterations: n.it, x: n.x });
    if (n.ok) return n;
  } return null; };
  let sol = attempt();
  if (!sol && hasApproachControls) { // bring the approach sliders in gradually from the plain route
    ramp = 0; sol = attempt();
    for (let step = 0.125; sol && ramp < 1;) {
      const keep = ramp; ramp = Math.min(1, keep + step);
      const n = newton(sol.x); tried.push({ ramp, residual: n.e, iterations: n.it, x: n.x });
      if (n.ok && Math.abs(n.x[2] - sol.x[2]) < 25) sol = n; else { ramp = keep; step /= 2; if (step < 0.01) sol = null; }
    }
    ramp = 1;
  }
  if (!sol) {
    if (tried.every((t) => t.note)) return fail('infeasible', 'no-tangent-route', 'The branch is too close to the root for a tangent approach.', { tried });
    return fail('numerical-failure', 'approach-not-converged', 'The approach solver did not converge on this branch position.', { tried });
  }
  const [beta, psi, sc] = sol.x;
  const solver = { residual: sol.e, iterations: sol.it, attempts: tried.length, approachBend: beta / DEG, approachTwist: psi / DEG };
  if (sc < approachEnd) return fail('infeasible', 'approach-too-short', `Contact would start at ${sc.toFixed(1)} mm, inside the ${approachEnd.toFixed(1)} mm approach bend.`, { solver });

  // Contact march: Lie-group midpoint rule on the offset surface.
  const chain = []; // [s0, s1, bend, twist]
  let pose = sol.r.p, f = sol.r.f, s = sc, swept = 0, az = branch.azimuth(f), dir = 0, unsupported = null;
  const target = wrap * DEG, trace = [{ s, swept: 0, ...pose, drift: 0 }], cap = sc + 6 * L;
  const contactRates = (p) => {
    const t = branch.normalRate(p.P, p.T);
    return [-sg * dot(p.T, t), -sg * dot(p.B, t)];
  };
  let maxDrift = 0, leftEnd = null;
  const stepTo = (hh) => {
    const c0 = contactRates(pose), mid = advance(pose, c0[0], c0[1], hh / 2), c = contactRates(mid);
    const next = advance(pose, c[0], c[1], hh), g = branch.foot(next.P);
    let d = branch.azimuth(g) - az; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    return { c, next, g, d };
  };
  while (swept < target - 1e-12 && s < cap) {
    const e = (Math.floor(s / grid + 1e-9) + 1) * grid;
    let hh = e - s, st = stepTo(hh);
    if (!dir) dir = Math.sign(st.d) || 1;
    if (-sg * st.c[0] <= 1e-6 && !unsupported) { unsupported = { s, reason: 'branch-not-convex-along-route', curvature: st.c[0] }; break; }
    if (swept + dir * st.d > target) {
      let lo = 0, hi = hh, flo = swept - target, fhi = swept + dir * st.d - target;
      for (let i = 0; i < 30; i++) {
        let m = lo + (hi - lo) * (-flo / (fhi - flo));
        if (!(m > lo && m < hi)) m = (lo + hi) / 2;
        st = stepTo(m); hh = m;
        const fm = swept + dir * st.d - target;
        if (Math.abs(fm) < 1e-13) break;
        if (fm > 0) { hi = m; fhi = fm; flo /= 2; } else { lo = m; flo = fm; fhi /= 2; }
        if (hi - lo < 1e-12) break;
      }
    }
    chain.push([s, s + hh, st.c[0], st.c[1]]);
    pose = st.next; f = st.g; s += hh; swept += dir * st.d; az = branch.azimuth(f);
    if (f.over > 0 && !leftEnd) leftEnd = { s, over: f.over };
    maxDrift = Math.max(maxDrift, Math.abs(f.d - d0));
    trace.push({ s, swept, ...pose, drift: f.d - d0 });
  }
  const se = s, complete = swept >= target - 1e-9;
  return { status: 'ok', x: sol.x, beta, psi, contactStart: sc, contactEnd: se, chain, trace, solver, maxDrift, leftEnd, unsupported, complete, swept, regions, rates, sign: sg, locked, approachEnd, exitPose: pose };
}

// ---- chain assembly -------------------------------------------------------------
function gridSegments(L, grid, extra) {
  const n = Math.round(L / grid), cuts = [];
  for (let i = 0; i <= n; i++) cuts.push(i === n ? L : i * grid);
  for (const c of extra) if (c > 0 && c < L && !cuts.some((q) => Math.abs(q - c) < 1e-9)) cuts.push(c);
  return cuts.sort((a, b) => a - b);
}

// Follow mode: approach rates, contact march, then free controls.
export function followChain(route, request, fixture) {
  const L = fixture.blade.length, grid = L / (request.sampling.stations * 2);
  const { contactStart: sc, contactEnd: se } = route;
  const cuts = gridSegments(L, grid, [sc, se]);
  const all = controlRates(request, route.regions), segs = [];
  let k = 0;
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i], b = cuts[i + 1], m = (a + b) / 2;
    if (m < sc) { const c = m < fixture.blade.pinned ? [0, 0] : route.rates(m, route.x); segs.push([a, b, c[0], c[1]]); }
    else if (m < se) { while (k + 1 < route.chain.length && route.chain[k][1] < m) k++; segs.push([a, b, route.chain[k][2], route.chain[k][3]]); }
    else { const c = all(m); segs.push([a, b, c[0], c[1]]); }
  }
  return segs;
}

// Free mode: carried pose (if any) plus the controls.
export function freeChain(request, fixture) {
  const L = fixture.blade.length, grid = L / (request.sampling.stations * 2);
  const all = controlRates(request, controlRegions(request, fixture)), bp = request.basePose;
  if (!bp) {
    const cuts = gridSegments(L, grid, []);
    return cuts.slice(0, -1).map((a, i) => { const m = (a + cuts[i + 1]) / 2, c = m < fixture.blade.pinned ? [0, 0] : all(m); return [a, cuts[i + 1], c[0], c[1]]; });
  }
  const cuts = gridSegments(L, grid, bp.s), segs = [];
  let k = 0;
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i], b = cuts[i + 1], m = (a + b) / 2, c = m < fixture.blade.pinned ? [0, 0] : all(m);
    while (k + 2 < bp.s.length && bp.s[k + 1] <= m) k++;
    segs.push([a, b, bp.bend[k] + c[0], bp.twist[k] + c[1]]);
  }
  return segs;
}

// Carry an achieved pose into free mode. Slider contributions are taken out so
// that carried pose + sliders reproduces the same shape.
export function carryPose(result) {
  const { request, fixture } = result, all = controlRates(request, controlRegions(request, fixture));
  const s = [0], bend = [], twist = [];
  for (const [a, b, kb, kt] of result.spine.segments) {
    const m = (a + b) / 2, c = m < fixture.blade.pinned ? [0, 0] : all(m);
    s.push(b); bend.push(kb - c[0]); twist.push(kt - c[1]);
  }
  return { s, bend, twist, adjust: result.spine.adjust, liftLeft: Array.from(result.margins.liftLeft), liftRight: Array.from(result.margins.liftRight), openLeft: Array.from(result.margins.openLeft), openRight: Array.from(result.margins.openRight) };
}

export function integrateStations(segs, base, L, count) {
  const out = new Array(count + 1);
  let pose = base, j = 0;
  const ds = L / count;
  if (Math.abs(segs[0][0]) < 1e-12) out[j++] = pose;
  for (const [a, b, kb, kt] of segs) {
    pose = advance(pose, kb, kt, b - a);
    if (j <= count && Math.abs(b - j * ds) < 1e-7) out[j++] = pose;
  }
  return out;
}

// What each bend or roll slider actually contributed, in degrees.
export function achievedControls(request, fixture, contact) {
  const R = controlRegions(request, fixture), c = request.controls, out = {};
  const part = (r, a, b) => bumpIntegral(b, ...r) - bumpIntegral(a, ...r);
  const L = fixture.blade.length;
  for (const k of ['rootBend', 'middleBend', 'tipBend', 'roll']) {
    if (c[k] === 0) { out[k] = 0; continue; }
    if (R[k][1] <= R[k][0]) { out[k] = 0; continue; }
    if (!contact) { out[k] = c[k]; continue; }
    const before = k === 'roll' ? 0 : part(R[k], 0, Math.min(contact.start, L)), after = part(R[k], Math.min(contact.end, L), L);
    out[k] = c[k] * (before + after);
  }
  return out;
}
