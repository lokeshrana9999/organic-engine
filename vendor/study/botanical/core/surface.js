// Base surface S(x, y) over the rest plane, evaluated in closed form at each vertex.
//
// Blade: the rest x axis is arc length on a 3D midrib M with frame T, B, N built from a pitch
// angle theta(x) and a yaw angle phi(x). Sections are circular arcs of curvature k_s:
//   S = M + sin(k y)/k B + (1 - cos(k y))/k N + omega n
// where n is the section normal and omega the edge waviness.
// Patch: a cylinder, which is an isometric bend.

const RAD = Math.PI / 180;
/** Tip curl starts at this fraction of the blade length. */
export const CURL_START = 0.6;
const WAVE_PHASE = { left: 0.4, right: 1.9 };

/** Pitch, yaw and their derivatives along the rest x axis. */
function makeAngles(form) {
  const L = form.length, arch = form.arch * RAD, bend = form.bend * RAD, curl = form.tipCurl * RAD;
  return (x, out) => {
    const s = x / L;
    let th = arch * (0.5 - s), thx = -arch / L;
    const t = (s - CURL_START) / (1 - CURL_START);
    if (t > 0) { // 2t^3 - t^4: starts with zero curvature, tightens steadily to the tip
      th += curl * t * t * t * (2 - t);
      thx += curl * t * t * (6 - 4 * t) / ((1 - CURL_START) * L);
    }
    out.th = th; out.thx = thx; out.ph = bend * s; out.phx = bend / L;
  };
}

/**
 * Midrib positions on a fine table (4-point Gauss quadrature of T), read back with quintic Hermite
 * interpolation of position, tangent and curvature. The table step is L/400, which leaves an error
 * near machine precision (tested against direct quadrature).
 */
function makeMidrib(form, xMin) {
  const angles = makeAngles(form), h = form.length / 400;
  const back = Math.ceil(Math.max(0, -xMin) / h) + 2, count = back + 402;
  const P = new Float64Array(count * 3), T = new Float64Array(count * 3), K = new Float64Array(count * 3);
  const A = new Float64Array(count * 6); // theta, phi and their cosines and sines at the nodes
  const a = {};
  const gx = [0.06943184420297371, 0.33000947820757187, 0.6699905217924281, 0.9305681557970263];
  const gw = [0.17392742256872692, 0.32607257743127307, 0.32607257743127307, 0.17392742256872692];
  const step = (from, sign, target, source) => {
    let dx = 0, dy = 0, dz = 0;
    for (let g = 0; g < 4; g++) {
      angles(from + sign * h * gx[g], a);
      const c = Math.cos(a.th) * gw[g];
      dx += c * Math.cos(a.ph); dy += c * Math.sin(a.ph); dz += Math.sin(a.th) * gw[g];
    }
    P[target * 3] = P[source * 3] + sign * h * dx;
    P[target * 3 + 1] = P[source * 3 + 1] + sign * h * dy;
    P[target * 3 + 2] = P[source * 3 + 2] + sign * h * dz;
  };
  for (let i = back + 1; i < count; i++) step((i - 1 - back) * h, 1, i, i - 1);
  for (let i = back - 1; i >= 0; i--) step((i + 1 - back) * h, -1, i, i + 1);
  for (let i = 0; i < count; i++) {
    angles((i - back) * h, a);
    const ct = Math.cos(a.th), st = Math.sin(a.th), cp = Math.cos(a.ph), sp = Math.sin(a.ph);
    A.set([a.th, a.ph, ct, st, cp, sp], i * 6);
    T.set([ct * cp, ct * sp, st], i * 3);
    K.set([-a.thx * st * cp - a.phx * ct * sp, -a.thx * st * sp + a.phx * ct * cp, a.thx * ct], i * 3);
  }
  return { angles, h, back, count, P, T, K, A };
}

/**
 * Evaluates base positions, unit normals and tangents (S_x, S_y).
 * `reach` is the T component of S_x: it falls to zero where the base sheet itself folds.
 */
export function evaluateBase(kind, form, points) {
  return kind === 'patch' ? evaluatePatch(form, points) : evaluateBlade(form, points);
}

function allocate(n) {
  const v = () => new Float64Array(3 * n);
  return { positions: v(), normals: v(), sx: v(), sy: v(), kxx: new Float64Array(n), kxy: new Float64Array(n), kyy: new Float64Array(n), minReach: 1, minReachVertex: 0 };
}

function evaluateBlade(form, points) {
  const { n, addresses, x: X, y: Y, ux, uy, vx, vy } = points;
  let xMin = 0;
  for (let i = 0; i < n; i++) if (X[i] < xMin) xMin = X[i];
  const rib = makeMidrib(form, xMin), { h, back, P, T: TT, K, A: F } = rib, a = {};
  const out = allocate(n), { positions, normals, sx, sy, kxx, kyy } = out;
  const kLeft = form.cupping * RAD / form.widthLeft, kRight = form.cupping * RAD / form.widthRight;
  const amp = form.waviness, freq = 2 * Math.PI * form.wavinessCount;
  let lastX = NaN, thx = 0, phx = 0, ct = 1, st = 0, cp = 1, sp = 0, mx = 0, my = 0, mz = 0;
  for (let i = 0; i < n; i++) {
    const x = X[i], y = Y[i];
    if (x !== lastX) {
      lastX = x;
      rib.angles(x, a); thx = a.thx; phx = a.phx;
      const q = x / h + back, j = Math.min(rib.count - 2, Math.max(0, Math.floor(q))), t = q - j;
      // Angle addition from the nearest node: the difference is tiny, so short series are exact.
      const k = 6 * (t > 0.5 ? j + 1 : j), dt = a.th - F[k], dp = a.ph - F[k + 1], dt2 = dt * dt, dp2 = dp * dp;
      const c1 = 1 - dt2 / 2 * (1 - dt2 / 12 * (1 - dt2 / 30)), s1 = dt * (1 - dt2 / 6 * (1 - dt2 / 20 * (1 - dt2 / 42)));
      const c2 = 1 - dp2 / 2 * (1 - dp2 / 12 * (1 - dp2 / 30)), s2 = dp * (1 - dp2 / 6 * (1 - dp2 / 20 * (1 - dp2 / 42)));
      ct = F[k + 2] * c1 - F[k + 3] * s1; st = F[k + 3] * c1 + F[k + 2] * s1;
      cp = F[k + 4] * c2 - F[k + 5] * s2; sp = F[k + 5] * c2 + F[k + 4] * s2;
      const t2 = t * t, t3 = t2 * t, t4 = t3 * t, t5 = t4 * t;
      const p1 = 10 * t3 - 15 * t4 + 6 * t5, m0 = (t - 6 * t3 + 8 * t4 - 3 * t5) * h, m1 = (-4 * t3 + 7 * t4 - 3 * t5) * h;
      const k0 = 0.5 * (t2 - 3 * t3 + 3 * t4 - t5) * h * h, k1 = 0.5 * (t3 - 2 * t4 + t5) * h * h;
      const A = 3 * j, C = A + 3;
      mx = P[A] + p1 * (P[C] - P[A]) + m0 * TT[A] + m1 * TT[C] + k0 * K[A] + k1 * K[C];
      my = P[A + 1] + p1 * (P[C + 1] - P[A + 1]) + m0 * TT[A + 1] + m1 * TT[C + 1] + k0 * K[A + 1] + k1 * K[C + 1];
      mz = P[A + 2] + p1 * (P[C + 2] - P[A + 2]) + m0 * TT[A + 2] + m1 * TT[C + 2] + k0 * K[A + 2] + k1 * K[C + 2];
    }
    // Circular section. Half angles keep 1 - cos accurate for tiny curvature.
    const k = y < 0 ? kRight : kLeft;
    let ca = 1, sa = 0, b = y, c = 0;
    if (k !== 0) {
      const sh = Math.sin(0.5 * k * y), ch = Math.cos(0.5 * k * y);
      sa = 2 * sh * ch; ca = 1 - 2 * sh * sh; b = sa / k; c = 2 * sh * sh / k;
    }
    // Waviness omega = A |v|^3 E(u) sin(2 pi c u + phase), with its rest-plane gradient.
    let om = 0, omx = 0, omy = 0;
    const u = addresses[2 * i], v = addresses[2 * i + 1];
    if (amp !== 0 && u > 0 && u < 1 && v !== 0) {
      const av = Math.abs(v), phase = freq * u + (v < 0 ? WAVE_PHASE.right : WAVE_PHASE.left);
      const S = Math.sin(phase), Cc = Math.cos(phase);
      const e0 = u < 0.25 ? u / 0.25 : 1, e1 = u > 0.65 ? (1 - u) / 0.35 : 1;
      const E = e0 * e0 * (3 - 2 * e0) * e1 * e1 * (3 - 2 * e1);
      const Eu = (u < 0.25 ? 6 * e0 * (1 - e0) / 0.25 : 0) * e1 * e1 * (3 - 2 * e1)
        - (u > 0.65 ? 6 * e1 * (1 - e1) / 0.35 : 0) * e0 * e0 * (3 - 2 * e0);
      const v3 = av * av * av;
      om = amp * v3 * E * S;
      const ou = amp * v3 * (Eu * S + E * freq * Cc), ov = amp * 3 * v * av * E * S;
      omx = ou * ux[i] + ov * vx[i]; omy = ou * uy[i] + ov * vy[i];
    }
    // Tangents in the local frame (T, B, N), using
    //   T' = theta' N + phi' cos B,  B' = phi' (-cos T + sin N),  N' = -theta' T - phi' sin B.
    const nxT = -ca * thx + sa * phx * ct, nxB = -ca * phx * st, nxN = -sa * phx * st;
    const xT = 1 - b * phx * ct - c * thx + om * nxT;
    const xB = -c * phx * st - omx * sa + om * nxB;
    const xN = b * phx * st + omx * ca + om * nxN;
    const g = 1 - k * om, yB = g * ca - omy * sa, yN = g * sa + omy * ca;
    if (xT < out.minReach) { out.minReach = xT; out.minReachVertex = i; }
    // S_x x S_y (S_y has no T component).
    let nT = xB * yN - xN * yB, nB = -xT * yN, nN = xT * yB;
    const len = Math.sqrt(nT * nT + nB * nB + nN * nN); nT /= len; nB /= len; nN /= len;
    const j = 3 * i, pB = b - om * sa, pN = c + om * ca;
    // T = (ct cp, ct sp, st), B = (-sp, cp, 0), N = (-st cp, -st sp, ct)
    positions[j] = mx - pB * sp - pN * st * cp;
    positions[j + 1] = my + pB * cp - pN * st * sp;
    positions[j + 2] = mz + pN * ct;
    normals[j] = nT * ct * cp - nB * sp - nN * st * cp;
    normals[j + 1] = nT * ct * sp + nB * cp - nN * st * sp;
    normals[j + 2] = nT * st + nN * ct;
    sx[j] = xT * ct * cp - xB * sp - xN * st * cp;
    sx[j + 1] = xT * ct * sp + xB * cp - xN * st * sp;
    sx[j + 2] = xT * st + xN * ct;
    sy[j] = -yB * sp - yN * st * cp;
    sy[j + 1] = yB * cp - yN * st * sp;
    sy[j + 2] = yN * ct;
    kxx[i] = thx * ca; kyy[i] = k; // leading curvature terms, used only for shading normals
  }
  return out;
}

function evaluatePatch(form, points) {
  const { n, x: X, y: Y } = points, out = allocate(n);
  const dir = (form.bendDirection ?? 0) * RAD, cd = Math.cos(dir), sd = Math.sin(dir);
  const k = form.bendAngle * RAD / form.length, x0 = form.length / 2;
  for (let i = 0; i < n; i++) {
    const p = (X[i] - x0) * cd + Y[i] * sd, q = -(X[i] - x0) * sd + Y[i] * cd;
    const sh = Math.sin(0.5 * k * p), ch = Math.cos(0.5 * k * p), sa = 2 * sh * ch, ca = 1 - 2 * sh * sh;
    const a = k !== 0 ? sa / k : p, z = k !== 0 ? 2 * sh * sh / k : 0, j = 3 * i;
    out.positions.set([x0 + a * cd - q * sd, a * sd + q * cd, z], j);
    out.normals.set([-sa * cd, -sa * sd, ca], j);
    out.sx.set([cd * ca * cd + sd * sd, cd * ca * sd - sd * cd, cd * sa], j);
    out.sy.set([sd * ca * cd - cd * sd, sd * ca * sd + cd * cd, sd * sa], j);
    out.kxx[i] = k * cd * cd; out.kxy[i] = k * cd * sd; out.kyy[i] = k * sd * sd;
  }
  return out;
}
