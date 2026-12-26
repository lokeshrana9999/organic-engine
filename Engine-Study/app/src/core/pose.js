// Pose: declared quasi-static proxy. Inputs are the pose controls only; there is no force balance, no
// inertia and no material calibration. Output is a set of moved station frames for the whole arch.
import { spine, CENTRE, PIVOT } from './body.js';
import { DEG, add, sub, mul, mad, dot, len, unit, cross, smooth, matMul, matVec, transpose, rotX, rotY, expRot, logRot, clamp, ID3 } from './vec.js';

export const NODES = 240, REST_SPREAD = 15;
export const PAD_SQUASH = 7;                       // mm of sole compression at full load on one pad
export const squash = (share) => PAD_SQUASH * share;
const HIP = [18, 142], FLEX = [96, 168], ANKLE = [120, 200]; // mm from the bridge centre along the arch
const half = spine.S / 2;

function legRotation(side, spread, swing, flex) {
  const d = (spread - REST_SPREAD) * DEG, out = side === 'L' ? d : -d;
  const H = matMul(rotX(-swing * DEG), rotY(out));
  // Flexion lifts the lower root forward and a little outward.
  const F = expRot([-flex * DEG, (side === 'L' ? 0.45 : -0.45) * flex * DEG, 0]);
  return { H, h: logRot(H), F, f: logRot(F) };
}
/** Ideal short chain: pivot, a middle bend for flexion, sole. Pivot-to-sole distance is exact at zero flexion. */
function padTarget(side, leg) {
  const s = side === 'L' ? -1 : 1, pivot = [s * PIVOT[0], 0, PIVOT[2]], v = sub(spine.at(side === 'L' ? 0 : spine.S).C, pivot);
  return add(add(pivot, matVec(leg.H, mul(v, 0.5))), matVec(leg.H, matVec(leg.F, mul(v, 0.5))));
}

export function solvePose(pose, { rigidFlower = false } = {}) {
  const issues = [], legs = { L: legRotation('L', pose.spreadL, pose.swingL, pose.flexL), R: legRotation('R', pose.spreadR, pose.swingR, pose.flexR) };
  const target = { L: padTarget('L', legs.L), R: padTarget('R', legs.R) };
  const lift = { L: pose.liftL, R: pose.liftR }, up = { L: lift.L > 0, R: lift.R > 0 };
  if (up.L && up.R) issues.push({ status: 'infeasible', code: 'no-support', message: 'Both pads are asked to lift. One pad must stay planted.', locks: ['liftL', 'liftR'] });
  for (const s of ['L', 'R']) if (pose[`pin${s}`] && up[s]) issues.push({ status: 'infeasible', code: 'pin-against-lift', message: `The ${s === 'L' ? 'left' : 'right'} pad is pinned to the ground and also asked to lift ${lift[s]} mm.`, locks: [`pin${s}`, `lift${s}`], requested: lift[s], achieved: 0, unit: 'mm' });
  // A lifting pad unloads over its first 4 mm, so the artist's share fades continuously to full single support.
  const ease = { L: smooth(0, 4, lift.L), R: smooth(0, 4, lift.R) };
  const share = clamp(pose.load * (1 - ease.L) + (1 - pose.load) * 0 + ease.R * (1 - pose.load), 0, 1), loads = { L: share, R: 1 - share };
  const zL = lift.L - squash(loads.L) * (1 - ease.L), zR = lift.R - squash(loads.R) * (1 - ease.R);

  // Roll about y so both soles reach the heights just requested.
  const d = sub(target.R, target.L), r = Math.hypot(d[0], d[2]), q = clamp((zR - zL) / r, -1, 1), roll = Math.atan2(d[2], d[0]) - Math.asin(q);
  const maxRoll = 24 * DEG, Rb = rotY(clamp(roll, -maxRoll, maxRoll));
  if (Math.abs(roll) > maxRoll) issues.push({ status: 'infeasible', code: 'roll-limit', message: `This lift and spread need the body to roll ${(roll / DEG).toFixed(1)}°, past the ${maxRoll / DEG}° limit.`, locks: ['liftL', 'liftR', 'flexL', 'flexR'], requested: roll / DEG, achieved: maxRoll / DEG, unit: 'deg' });

  // Moved station frames in the body frame, integrated outwards from the bridge centre.
  const ds = spine.S / NODES, rest = Array.from({ length: NODES + 1 }, (_, i) => spine.at(i * ds)), mid = NODES / 2;
  const planted = { L: 1 - ease.L, R: 1 - ease.R };
  const turn = (i) => {
    const side = i < mid ? 'L' : 'R', g = Math.abs(rest[i].s - CENTRE), leg = legs[side];
    const wh = rigidFlower ? smooth(112, 150, g) : smooth(HIP[0], HIP[1], g), wf = smooth(FLEX[0], FLEX[1], g), wa = smooth(ANKLE[0], ANKLE[1], g);
    let R = matMul(expRot(mul(leg.h, wh)), expRot(mul(leg.f, wf)));
    if (wa > 0) { // the sole turns back to the ground while planted; a lifted sole keeps part of the leg's turn
      const flat = transpose(Rb), away = logRot(matMul(flat, transpose(R)));
      R = matMul(expRot(mul(away, wa * (planted[side] + (1 - planted[side]) * 0.35))), R);
    }
    return R;
  };
  const R = rest.map((_, i) => turn(i)), P = new Array(NODES + 1); P[mid] = rest[mid].C.slice();
  const step = (i, j) => { const T = add(matVec(R[i], rest[i].T), matVec(R[j], rest[j].T)), c = len(sub(rest[j].C, rest[i].C)); return mul(unit(T), j > i ? c : -c); };
  for (let i = mid; i < NODES; i++) P[i + 1] = add(P[i], step(i, i + 1));
  for (let i = mid; i > 0; i--) P[i - 1] = add(P[i], step(i, i - 1));
  // Hold the two rotation centres where the body frame puts them. What is left after moving the bridge
  // as a whole is spread smoothly from the bridge centre to each hip, and from hip to ankle.
  const gp = Math.abs(66.2), ip = { L: null, R: null };
  { let bl = 1e9, br = 1e9; rest.forEach((f, i) => { if (i < mid && Math.abs(f.C[0] + gp) < bl) { bl = Math.abs(f.C[0] + gp); ip.L = i; } if (i > mid && Math.abs(f.C[0] - gp) < br) { br = Math.abs(f.C[0] - gp); ip.R = i; } }); }
  const pivotNow = (s) => { const f = rest[ip[s]], v = sub([s === 'L' ? -PIVOT[0] : PIVOT[0], 0, PIVOT[2]], f.C); return add(P[ip[s]], matVec(R[ip[s]], v)); };
  const eP = { L: sub([-PIVOT[0], 0, PIVOT[2]], pivotNow('L')), R: sub([PIVOT[0], 0, PIVOT[2]], pivotNow('R')) }, shift = mul(add(eP.L, eP.R), 0.5);
  const eS = { L: sub(target.L, add(P[0], shift)), R: sub(target.R, add(P[NODES], shift)) };
  const gHip = Math.abs(rest[ip.L].s - CENTRE), frames = new Array(NODES + 1); let maxShift = 0;
  for (let i = 0; i <= NODES; i++) {
    const side = i < mid ? 'L' : 'R', g = Math.abs(rest[i].s - CENTRE), a = smooth(0, gHip, g), b = smooth(gHip * 0.8, ANKLE[1], g), own = sub(eP[side], shift);
    const c = add(mul(own, a * (1 - b)), mul(eS[side], b)); maxShift = Math.max(maxShift, len(c));
    P[i] = add(add(P[i], shift), c);
  }
  // Ground reach: the planted pad (or both, by load) keeps its rest position on the ground.
  const world = (p) => matVec(Rb, p), wL = world(P[0]), wR = world(P[NODES]), rx = { L: rest[0].C, R: rest[NODES].C };
  let kL = planted.L, kR = planted.R; if (pose.pinL && !pose.pinR) kR = 0; if (pose.pinR && !pose.pinL) kL = 0; if (kL + kR < 1e-6) kL = 1;
  const off = [0, 1].map((k) => (kL * (rx.L[k] - wL[k]) + kR * (rx.R[k] - wR[k])) / (kL + kR)); off.push(kL >= kR ? zL - wL[2] : zR - wR[2]);
  const pads = { L: add(wL, off), R: add(wR, off) };
  if (pose.pinL && pose.pinR) {
    const want = len(sub(rx.R, rx.L)), have = Math.hypot(pads.R[0] - pads.L[0], pads.R[1] - pads.L[1]);
    if (Math.abs(have - want) > 0.5) issues.push({ status: 'infeasible', code: 'pins-against-spread', message: `Both pads are pinned ${want.toFixed(1)} mm apart, but this spread and swing need ${have.toFixed(1)} mm. Release one pin or return the spread.`, locks: ['pinL', 'pinR', 'spreadL', 'spreadR', 'swingL', 'swingR'], requested: have, achieved: want, unit: 'mm' });
  }
  for (let i = 0; i <= NODES; i++) {
    const M = matMul(Rb, R[i]), C = add(world(P[i]), off);
    frames[i] = { s: rest[i].s, C, R: M, T: matVec(M, rest[i].T), n: matVec(M, rest[i].n), y: matVec(M, [0, 1, 0]) };
  }
  // Orthonormal station planes that follow the solved centre line keep the sweep free of shear.
  for (let i = 0; i <= NODES; i++) {
    const a = frames[Math.max(0, i - 1)].C, b = frames[Math.min(NODES, i + 1)].C, f = frames[i], g = Math.abs(f.s - CENTRE), k = 0.8 * (1 - smooth(ANKLE[0], ANKLE[1], g));
    const T = unit(add(mul(f.T, 1 - k), mul(unit(sub(b, a)), k))), y = unit(mad(f.y, T, -dot(f.y, T))), n = cross(y, T);
    // rest frame is right-handed as (T, y, n) with n = T x y
    const nn = dot(n, f.n) < 0 ? mul(n, -1) : n; f.T = T; f.y = y; f.n = nn;
  }
  const pivots = ['L', 'R'].map((s) => add(world([s === 'L' ? -PIVOT[0] : PIVOT[0], 0, PIVOT[2]]), off));
  return {
    frames, ds, pads, pivots, roll: clamp(roll, -maxRoll, maxRoll) / DEG, loads, squash: { L: squash(loads.L) * planted.L, R: squash(loads.R) * planted.R }, planted, Rb, off, issues, maxShift,
    clearance: { L: Math.max(0, pads.L[2]), R: Math.max(0, pads.R[2]) }, legs, pivotSpacing: len(sub(pivots[1], pivots[0])), reach: { L: len(sub(pads.L, pivots[0])), R: len(sub(pads.R, pivots[1])) },
  };
}

/** Interpolated moved frame at arc station s. */
export function frameAt(P, s, out = {}) {
  const x = clamp(s / P.ds, 0, NODES), i = Math.min(NODES - 1, Math.floor(x)), w = x - i, a = P.frames[i], b = P.frames[i + 1], C = [0, 0, 0], n = [0, 0, 0], y = [0, 0, 0], T = [0, 0, 0];
  // Hermite centre line, linear axes: position is C1 in s so the skin shades without station bands.
  const w2 = w * w, w3 = w2 * w, h1 = 3 * w2 - 2 * w3, h0 = 1 - h1, g0 = (w3 - 2 * w2 + w) * P.ds, g1 = (w3 - w2) * P.ds;
  for (let k = 0; k < 3; k++) { C[k] = h0 * a.C[k] + h1 * b.C[k] + g0 * a.T[k] + g1 * b.T[k]; n[k] = a.n[k] + w * (b.n[k] - a.n[k]); y[k] = a.y[k] + w * (b.y[k] - a.y[k]); T[k] = a.T[k] + w * (b.T[k] - a.T[k]); }
  const ln = Math.hypot(...n), ly = Math.hypot(...y), lt = Math.hypot(...T);
  for (let k = 0; k < 3; k++) { n[k] /= ln; y[k] /= ly; T[k] /= lt; }
  out.C = C; out.n = n; out.y = y; out.T = T; return out;
}
/** Moves an address (s, on, oy). */
export function place(P, a, out) { const f = frameAt(P, a[0], out); return [f.C[0] + f.n[0] * a[1] + f.y[0] * a[2], f.C[1] + f.n[1] * a[1] + f.y[1] * a[2], f.C[2] + f.n[2] * a[1] + f.y[2] * a[2]]; }
/** Rotation that carries rest directions at station s into the moved body. */
export function turnAt(P, s) {
  const f = frameAt(P, s), r = spine.at(s), o = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[3 * i + j] = f.T[i] * r.T[j] + f.n[i] * r.n[j] + f.y[i] * (j === 1 ? 1 : 0);
  return o;
}
export { half, ID3 };
