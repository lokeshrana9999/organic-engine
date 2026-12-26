// Verifier: random convex spikes, blades and feet against a flat thin leaf, truth from half spaces, not from the checker.
// node fuzz-contact.mjs <seed> <count>
import { check, make, shell, tube, rng, brief } from './lib.mjs';
const [seed, count] = [+process.argv[2], +process.argv[3]], R = rng(seed * 7919 + 13);
const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const planes = (p) => p.T.map(([a, b, c]) => { const n = unit(cross(sub(p.P[b], p.P[a]), sub(p.P[c], p.P[a]))); return [n, dot(n, p.P[a])]; });
const inside = (pl, q) => Math.min(...pl.map(([n, d]) => d - dot(n, q)));
/** Lower bound of the depth: many points of one surface, then a climb from the best. */
function depth(p, pl) {
  let best = 0;
  for (const [a, b, c] of p.T) {
    const A = p.P[a], U = sub(p.P[b], A), V = sub(p.P[c], A), at = (s, t) => inside(pl, [0, 1, 2].map((j) => A[j] + s * U[j] + t * V[j]));
    let s0 = 0.33, t0 = 0.33, v = -Infinity;
    for (let i = 0; i <= 14; i++) for (let j = 0; j + i <= 14; j++) { const x = at(i / 14, j / 14); if (x > v) { v = x; s0 = i / 14; t0 = j / 14; } }
    for (let h = 0.07; h > 1e-6; h *= 0.6) for (let k = 0; k < 12; k++) { const s = s0 + h * (2 * R() - 1), t = t0 + h * (2 * R() - 1); if (s < 0 || t < 0 || s + t > 1) continue; const x = at(s, t); if (x > v) { v = x; s0 = s; t0 = t; } }
    best = Math.max(best, v);
  }
  return best;
}
const tally = {};
for (let k = 0; k < count; k++) {
  const th = [0.006, 0.015, 0.03, 0.036, 0.06, 0.3][Math.floor(R() * 6)], nu = 1 + Math.floor(R() * 9), nv = 1 + Math.floor(R() * 7), kind = ['wire', 'thorn', 'blade', 'foot'][Math.floor(R() * 4)];
  const leaf = shell('leaf', nu, nv, (u, v, s) => [6 * u - 3, 5 * v - 2.5, s ? 0 : -th]);
  // A convex prism or frustum from its low end up. Low end at height `low` relative to the leaf's top face.
  const n = 3 + Math.floor(R() * 6), r0 = kind === 'wire' ? 0.002 + 0.04 * R() : kind === 'thorn' ? 1e-4 : 0.05 + 0.8 * R(), r1 = kind === 'thorn' ? 0.1 + R() : r0 * (1 + 0.2 * R()), flat = kind === 'blade' ? 0.01 + 0.05 * R() : 1, H = 1 + 2 * R(), tilt = R() < 0.4 ? 0 : 1.2 * R(), spin = 7 * R(), way = 7 * R(), px = 1.6 * (2 * R() - 1), py = 1.2 * (2 * R() - 1);
  const f = (u, v) => { const a = 2 * Math.PI * u, r = r0 + (r1 - r0) * v; let x = r * Math.cos(a), y = r * flat * Math.sin(a), z = H * v; [x, y] = [x * Math.cos(spin) - y * Math.sin(spin), x * Math.sin(spin) + y * Math.cos(spin)]; [x, z] = [x * Math.cos(tilt) + z * Math.sin(tilt), -x * Math.sin(tilt) + z * Math.cos(tilt)]; return [x * Math.cos(way) - y * Math.sin(way) + px, x * Math.sin(way) + y * Math.cos(way) + py, z]; };
  const c0 = [px, py, 0], c1 = f(0, 1).map((_, j) => Array.from({ length: n }, (_, i) => f(i / n, 1)[j]).reduce((a, b) => a + b) / n), B = tube('b', n, 1 + Math.floor(R() * 4), f, c0, c1), lowest = Math.min(...B.P.map((p) => p[2]));
  const want = R() < 0.5 ? -0.015 * R() : -th - 0.03 * R() - (R() < 0.3 ? 0.4 * R() : 0.001);
  for (const p of B.P) p[2] += want - lowest;
  const lpl = [[[0, 0, 1], 0], [[0, 0, -1], th], [[1, 0, 0], 3], [[-1, 0, 0], 3], [[0, 1, 0], 2.5], [[0, -1, 0], 2.5]], bpl = planes(B);
  const d = Math.max(depth(B, lpl), depth(leaf, bpl));
  // Pierced: comes out below by more than a hair, and everything of it near the leaf stays over the leaf.
  const cut = B.P.every((p) => p[2] > 0.001 || (Math.abs(p[0]) < 2.9 && Math.abs(p[1]) < 2.4)), pierced = cut && want < -th - 5e-4;
  const pad = R() < 0.5;
  if (pad) { const o = B.P.length, s = 0.2 + 0.25 * R(), x = 2.2, y = 1.9; B.P.push(...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [x + (i & 1 ? s : -s), y + (i & 2 ? s : -s), i & 4 ? 2 : -Math.min(0.004, 0.4 * th)])); B.T.push(...[[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].flatMap(([a, b, c, e]) => [[a + o, b + o, c + o], [a + o, c + o, e + o]])); if (Math.max(...B.P.slice(0, o).map((p) => p[0])) > x - s - 0.05 && Math.max(...B.P.slice(0, o).map((p) => p[1])) > y - s - 0.05) continue; }
  // Turn the whole scene, so that nothing is axis-aligned.
  const q = unit([R() - 0.5, R() - 0.5, R() - 0.5]), w = 6 * R(), C = Math.cos(w), S = Math.sin(w), rot = (p) => { const x = cross(q, p), e = dot(q, p) * (1 - C); return p.map((v, j) => v * C + x[j] * S + q[j] * e); };
  const r = check(make([{ ...leaf, P: leaf.P.map(rot) }, { ...B, P: B.P.map(rot) }], [['leaf', 'b']]));
  const truth = pierced ? 'pierced' : d > 0.0202 ? 'deep' : want >= -Math.min(0.019, th * 0.45) && d < 0.0198 ? 'honest' : 'grey', key = `${truth}/${kind}/${r.valid ? 'accepted' : r.contacts[0].state}`;
  tally[key] = (tally[key] ?? 0) + 1;
  if ((truth === 'pierced' || truth === 'deep') && r.valid) console.log(`FALSE PASS seed ${seed} case ${k}: ${truth} ${kind} thick ${th} low ${want.toFixed(4)} depth>=${d.toFixed(4)} tilt ${tilt.toFixed(2)} r0 ${r0.toFixed(4)} r1 ${r1.toFixed(3)} n ${n} flat ${flat.toFixed(3)} pad ${pad} leaf ${nu}x${nv}: ${brief(r)}`);
  if (truth === 'honest' && !r.valid) console.log(`refused honest seed ${seed} case ${k}: ${kind} thick ${th} low ${want.toFixed(4)} depth>=${d.toFixed(4)} tilt ${tilt.toFixed(2)} r0 ${r0.toFixed(4)} n ${n} flat ${flat.toFixed(3)} pad ${pad} leaf ${nu}x${nv}: ${brief(r)}`);
}
console.log(JSON.stringify(Object.fromEntries(Object.entries(tally).sort())));
