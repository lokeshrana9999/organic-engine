// Branch surface: one description covers every branch this tool accepts.
//
// A constant-curvature centerline (bend = 0 is straight) carries an oval cross
// section whose size changes linearly along the centerline (taper = 0 is a
// cylinder). There is no separate code path for the circular case.
//
//   branch = { center:[x,y,z], yaw, tilt, roll (deg), length, radius,
//              oval (minor/major ratio), ovalAngle (deg),
//              taper (mm radius per mm), bend (1/mm, toward local +x) }
//
// Orientation is Ry(yaw) * Rx(tilt) * Rz(roll). Local z is the axis at the
// center. For yaw = tilt = 0 the axis is world z.
import { DEG, dot, norm, matVec, rotate } from './vec.js';

export const BRANCH_DEFAULTS = {
  center: [60, -14.3, 0], yaw: 0, tilt: 0, roll: 0, length: 140,
  radius: 14, oval: 1, ovalAngle: 0, taper: 0, bend: 0,
};

export function createBranch(desc) {
  const d = { ...BRANCH_DEFAULTS, ...desc };
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  const place = (v) => rotate(rotate(rotate(v, Z, d.roll * DEG), X, d.tilt * DEG), Y, d.yaw * DEG);
  const M = [place(X), place(Y), place(Z)];
  const c0 = d.center, k = d.bend, ca = Math.cos(d.ovalAngle * DEG), sa = Math.sin(d.ovalAngle * DEG);
  const R = d.radius, tp = d.taper, ov = d.oval, half = d.length / 2;

  const toWorldVec = (v) => matVec(M, v);
  const toWorld = (v) => { const w = matVec(M, v); return [w[0] + c0[0], w[1] + c0[1], w[2] + c0[2]]; };

  // Local centerline point and its (t, x) frame; local y is constant.
  function line(u) {
    const q = k * u, s = Math.sin(q), c = Math.cos(q);
    const sinc = Math.abs(q) < 1e-5 ? u * (1 - q * q / 6) : s / k;
    const cosc = Math.abs(q) < 1e-5 ? u * q / 2 : (1 - c) / k;
    return { c: [cosc, 0, sinc], t: [s, 0, c], x: [c, 0, -s] };
  }

  // Nearest surface point: Newton on |S(u,phi) - p|^2. Exact to round-off for
  // points outside or shallowly inside the surface.
  function foot(p) {
    const dx = p[0] - c0[0], dy = p[1] - c0[1], dz = p[2] - c0[2];
    const lx = M[0][0] * dx + M[0][1] * dy + M[0][2] * dz;
    const ly = M[1][0] * dx + M[1][1] * dy + M[1][2] * dz;
    const lz = M[2][0] * dx + M[2][1] * dy + M[2][2] * dz;
    let u = Math.abs(k) < 1e-12 ? lz : Math.atan2(k * lz, 1 - k * lx) / k;
    let L = line(u);
    const px = (lx - L.c[0]) * L.x[0] + (lz - L.c[2]) * L.x[2];
    const q1 = px * ca + ly * sa, q2 = -px * sa + ly * ca;
    let phi = Math.atan2(q2 * 1, q1 * ov);
    let nT = 0, nX = 0, nY = 0, dst = 0, ok = false, it = 0;
    for (; it < 30; it++) {
      if (it) L = line(u);
      const a = R + tp * u, b = a * ov, cp = Math.cos(phi), sp = Math.sin(phi);
      const gx = a * cp * ca - b * sp * sa, gy = a * cp * sa + b * sp * ca;
      const gxu = tp * (cp * ca - ov * sp * sa), gyu = tp * (cp * sa + ov * sp * ca);
      const gxp = -a * sp * ca - b * cp * sa, gyp = -a * sp * sa + b * cp * ca;
      const gxup = tp * (-sp * ca - ov * cp * sa), gyup = tp * (-sp * sa + ov * cp * ca);
      const w = 1 - k * gx;
      const ex = lx - L.c[0], ez = lz - L.c[2];
      // d = S - p in the (t, x, y) basis at u
      const dt = -(ex * L.t[0] + ez * L.t[2]);
      const dX = gx - (ex * L.x[0] + ez * L.x[2]);
      const dY = gy - ly;
      // outward normal = S_phi x S_u, written out in the (x, y, t) basis
      nX = gyp * w; nY = -gxp * w; nT = gxp * gyu - gyp * gxu;
      const nl = Math.sqrt(nX * nX + nY * nY + nT * nT) || 1;
      nX /= nl; nY /= nl; nT /= nl;
      dst = -(dt * nT + dX * nX + dY * nY);
      const g1 = dt * w + dX * gxu + dY * gyu;
      const g2 = dX * gxp + dY * gyp;
      let h11 = w * w + gxu * gxu + gyu * gyu + dt * (-2 * k * gxu) + dX * k * w;
      let h12 = gxu * gxp + gyu * gyp + dt * (-k * gxp) + dX * gxup + dY * gyup;
      let h22 = gxp * gxp + gyp * gyp - dX * gx - dY * gy;
      let det = h11 * h22 - h12 * h12;
      if (!(h11 > 0 && det > 1e-12 * h11 * h11)) { // not convex here: Gauss-Newton step
        h11 = w * w + gxu * gxu + gyu * gyu; h12 = gxu * gxp + gyu * gyp; h22 = gxp * gxp + gyp * gyp;
        det = h11 * h22 - h12 * h12 || 1e-30;
      }
      let du = -(h22 * g1 - h12 * g2) / det, dp = -(h11 * g2 - h12 * g1) / det;
      if (dp > 0.5) dp = 0.5; else if (dp < -0.5) dp = -0.5;
      const mu = 0.5 * a; if (du > mu) du = mu; else if (du < -mu) du = -mu;
      if (Math.abs(du) < 1e-11 && Math.abs(dp) * a < 1e-11) { ok = true; break; }
      u += du; phi += dp;
    }
    const n = toWorldVec([nX * L.x[0] + nT * L.t[0], nY, nX * L.x[2] + nT * L.t[2]]);
    const over = Math.abs(u) - half;
    return { d: dst, n, u, phi, over, converged: ok, iterations: it };
  }

  // Signed clearance of a point from the finite branch (negative inside).
  function clearance(p) {
    const f = foot(p);
    if (f.over <= 0) return f.d;
    return f.d > 0 ? Math.hypot(f.d, f.over) : f.over;
  }

  const normalAt = (p) => foot(p).n;

  // Hessian of the distance field applied to unit direction t: dn/ds along t.
  function normalRate(p, t) {
    const e = 1e-3;
    const a = normalAt([p[0] + t[0] * e, p[1] + t[1] * e, p[2] + t[2] * e]);
    const b = normalAt([p[0] - t[0] * e, p[1] - t[1] * e, p[2] - t[2] * e]);
    return [(a[0] - b[0]) / (2 * e), (a[1] - b[1]) / (2 * e), (a[2] - b[2]) / (2 * e)];
  }

  // Cross-section frame at centerline parameter u, in world space.
  function frameAt(u) {
    const L = line(u);
    return { c: toWorld(L.c), t: toWorldVec(L.t), x: toWorldVec(L.x), y: toWorldVec([0, 1, 0]), a: R + tp * u, b: (R + tp * u) * ov };
  }
  // Direction of a normal around the branch axis, in radians.
  function azimuth(f) {
    const F = frameAt(f.u);
    return Math.atan2(dot(f.n, F.y), dot(f.n, F.x));
  }
  function surfacePoint(u, phi) {
    const L = line(u), a = R + tp * u, b = a * ov, cp = Math.cos(phi), sp = Math.sin(phi);
    const gx = a * cp * ca - b * sp * sa, gy = a * cp * sa + b * sp * ca;
    return toWorld([L.c[0] + gx * L.x[0], gy, L.c[2] + gx * L.x[2]]);
  }
  // Closed triangle mesh for display, section drawing and import tests.
  function mesh(nu = 48, nphi = 72) {
    const pos = [], idx = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j < nphi; j++) pos.push(...surfacePoint(-half + d.length * i / nu, 2 * Math.PI * j / nphi));
    const id = (i, j) => i * nphi + (j % nphi);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nphi; j++) idx.push(id(i, j), id(i, j + 1), id(i + 1, j + 1), id(i, j), id(i + 1, j + 1), id(i + 1, j));
    const a = pos.length / 3; pos.push(...frameAt(-half).c, ...frameAt(half).c);
    for (let j = 0; j < nphi; j++) idx.push(a, id(0, j + 1), id(0, j), a + 1, id(nu, j), id(nu, j + 1));
    return { positions: new Float64Array(pos), indices: new Uint32Array(idx) };
  }
  // Radius used for a first guess of the tangent route, nothing else.
  const guessRadius = (u) => (R + tp * u) * (1 + ov) / 2;
  return { desc: d, foot, clearance, normalAt, normalRate, frameAt, azimuth, surfacePoint, mesh, guessRadius, half, axis: norm(M[2]) };
}

