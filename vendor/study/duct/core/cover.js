// Removable inspection end cover: a collar from the outlet rim to an independently tilted shoulder,
// then a rounded closure whose centre is a square grid instead of a fan.
import { add, sub, mul, mad, dot, cross, rotate, DEG } from './math.js';
import { integrate, sampleRing, curvePoint, curveDerivatives } from './section.js';
import { DuctIssue, STATUS } from './errors.js';

const INNER = 0.5; // normalized radius where the rounded rings hand over to the square grid

/** Writes cover vertices into `out` starting at topology.coverBase. `end` is the outlet frame. */
export function writeCover(out, top, end, controls, cover) {
  const { nM, nC, gridCells: k } = top, { centroid } = integrate(controls);
  // Rings are scaled toward the centroid, which needs every wall point visible from it.
  for (let j = 0; j < 192; j++) {
    const [p, q] = curvePoint(controls, j / 192), { d } = curveDerivatives(controls, j / 192);
    if ((p - centroid[0]) * d[1] - (q - centroid[1]) * d[0] <= 0) {
      throw new DuctIssue(STATUS.UNSUPPORTED, 'COVER_SECTION_NOT_STAR', 'The outlet section folds behind its own centroid, so the scaled closure rings would overlap.',
        { stage: 'cover', locks: ['outlet loop', 'cover'], witness: { m: j / 192 } });
    }
  }
  const place = (c, N, B, p, q) => mad(mad(c, N, p), B, q);
  const rimCentre = place(end.position, end.normal, end.binormal, ...centroid);
  // Tilt turns the shoulder about N, then about the tilted B.
  const a = cover.tiltDeg[0] * DEG, b = cover.tiltDeg[1] * DEG;
  let N2 = end.normal, B2 = rotate(end.binormal, end.normal, a), T2 = rotate(end.tangent, end.normal, a);
  N2 = rotate(N2, B2, b); T2 = rotate(T2, B2, b);
  const shoulder = place(mad(rimCentre, end.tangent, cover.offset), end.normal, end.binormal, ...cover.lateral);
  const ring = sampleRing(controls, nM), rel = (j) => [ring[2 * j] - centroid[0], ring[2 * j + 1] - centroid[1]];
  let lowest = Infinity, lowAt = 0;
  const rows = [];
  for (let j = 0; j < nM; j++) {
    const [p, q] = rel(j), X0 = place(rimCentre, end.normal, end.binormal, p, q);
    const X1 = place(shoulder, N2, B2, p * cover.shoulderScale, q * cover.shoulderScale), rise = dot(sub(X1, X0), end.tangent);
    if (rise < lowest) { lowest = rise; lowAt = j; }
    rows.push([X0, X1, rise]);
  }
  if (lowest <= 0.02 * cover.offset) {
    throw new DuctIssue(STATUS.INFEASIBLE, 'COVER_SHOULDER_BELOW_RIM', 'The tilted shoulder reaches back to the outlet rim, so the collar would fold through it.',
      { stage: 'cover', locks: ['cover tilt', 'cover offset'], requested: cover.offset, achieved: cover.offset - lowest / 0.98, unit: 'du',
        witness: { m: lowAt / nM, rise: lowest, position: rows[lowAt][1] },
        suggest: `Raise the cover offset above ${(cover.offset - lowest / 0.98).toFixed(3)} du or reduce the tilt.` });
  }
  const write = (i, X) => { out[3 * i] = X[0]; out[3 * i + 1] = X[1]; out[3 * i + 2] = X[2]; };
  const base = top.coverBase, H = cover.closureHeight * cover.shoulderScale;
  for (let j = 0; j < nM; j++) {
    const [X0, X1, rise] = rows[j], D0 = mul(end.tangent, rise), D1 = mul(T2, rise);
    for (let i = 0; i <= nC; i++) {
      const t = i / nC, t2 = t * t, t3 = t2 * t;
      write(base + i * nM + j, i === 0 ? X0 : i === nC ? X1
        : add(add(mul(X0, 1 - 3 * t2 + 2 * t3), mul(X1, 3 * t2 - 2 * t3)), add(mul(D0, t - 2 * t2 + t3), mul(D1, t3 - t2))));
    }
  }
  const phi = Math.acos(INNER), flat = (p, q, rho) => place(mad(shoulder, T2, H * Math.sqrt(1 - rho * rho)), N2, B2, p * cover.shoulderScale, q * cover.shoulderScale);
  for (let i = 1; i <= nC; i++) for (let j = 0; j < nM; j++) {
    const rho = Math.cos((phi * i) / nC), [p, q] = rel(j);
    write(base + (nC + i) * nM + j, flat(p * rho, q * rho, rho));
  }
  // Transfinite square grid on the unit disc, then pushed through the same scaled section.
  const c = (m) => [Math.cos(2 * Math.PI * m), Math.sin(2 * Math.PI * m)], q4 = (n) => c(1 / 8 + n / 4);
  const patch = top.patches[3], corner = [q4(0), q4(1), q4(2), q4(3)];
  for (let i = 1; i < k; i++) for (let j = 1; j < k; j++) {
    const u = i / k, v = j / k, e0 = c(1 / 8 + u / 4), e1 = c(3 / 8 + v / 4), e2 = c(5 / 8 + (1 - u) / 4), e3 = c(7 / 8 + (1 - v) / 4);
    const xy = [0, 1].map((n) => (1 - v) * e0[n] + v * e2[n] + (1 - u) * e3[n] + u * e1[n]
      - ((1 - u) * (1 - v) * corner[0][n] + u * (1 - v) * corner[1][n] + u * v * corner[2][n] + (1 - u) * v * corner[3][n]));
    const r = Math.hypot(xy[0], xy[1]), rho = INNER * r;
    const [p, q] = r < 1e-12 ? centroid : curvePoint(controls, Math.atan2(xy[1], xy[0]) / (2 * Math.PI));
    write(patch.at(i, j), flat((p - centroid[0]) * rho, (q - centroid[1]) * rho, rho));
  }
  return { shoulder, normal: T2, lowestRise: lowest, tilt: Math.acos(Math.min(1, dot(T2, end.tangent))) / DEG, axes: [N2, B2], height: H, cross: cross(N2, B2) };
}
