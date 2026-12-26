// Verifier: random closed wandering tubes as one part; my own crossing count against the gate. Also random boxes in straight motion, truth from intervals.
// node fuzz-cross.mjs <seed> <count>
import { check, checkInterval, make, tube, rng, crossings, bad } from './lib.mjs';
const [seed, count] = [+process.argv[2], +process.argv[3]], R = rng(seed * 104729 + 3), t = {};
const add = (k) => { t[k] = (t[k] ?? 0) + 1; };
const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], un = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
for (let k = 0; k < count; k++) {
  const co = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => [6 * (R() - 0.5), 6.28 * R()])), c = (v) => [0, 1, 2].map((j) => 9 * v * (j === 2) + co[j].reduce((s, [a, p], i) => s + a * Math.sin((i + 1) * 3 * v + p), 0));
  const r = 0.15 + 0.5 * R(), ni = 6 + Math.floor(18 * R()), nj = 40 + Math.floor(120 * R());
  let N = [1, 0, 0]; const fr = []; for (let j = 0; j <= nj; j++) { const v = j / nj, T = un(c(v + 1e-4).map((x, i) => x - c(v - 1e-4)[i])), B = un(cr(T, N)); N = cr(B, T); fr.push([c(v), N, B]); }
  const s = make([tube('s', ni, nj, (u, v) => { const [o, n, b] = fr[Math.round(v * nj)], a = 2 * Math.PI * u; return o.map((x, i) => x + r * (Math.cos(a) * n[i] + Math.sin(a) * b[i])); }, fr[0][0], fr[nj][0])]);
  const mine = crossings(s.mesh.positions, s.mesh.indices).length, q = check(s), g = q.items.find((i) => i.name === 'self-crossing');
  add(`tube own ${mine ? 'crossing' : 'clear'} gate ${g.outcome}`);
  if (mine && g.outcome === 'pass') console.log(`FALSE PASS tube seed ${seed} case ${k} own ${mine}`);
  if (!mine && g.outcome !== 'pass') console.log(`gate refuses a tube with none of my crossings: seed ${seed} case ${k} ${bad(q)} ${JSON.stringify(g.measured)}`);
}
const box = (name, lo, hi) => ({ name, P: Array.from({ length: 8 }, (_, i) => [0, 1, 2].map((j) => (i & (1 << j) ? hi[j] : lo[j]))), T: [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]) });
for (let k = 0; k < 4 * count; k++) {
  const h1 = [0, 0, 0].map(() => (R() < 0.3 ? 0.004 : 1) * (0.05 + R())), h2 = [0, 0, 0].map(() => (R() < 0.3 ? 0.004 : 1) * (0.05 + R())), p0 = [0, 0, 0].map(() => 8 * (R() - 0.5)), p1 = [0, 0, 0].map((_, j) => -p0[j] * (0.5 + R()) + 1.5 * (R() - 0.5));
  // Overlap in time on every axis at once.
  let lo = 0, hi = 1, ever = true; for (let j = 0; j < 3; j++) { const d = p1[j] - p0[j], w = h1[j] + h2[j], x = (-w - p0[j]) / d, y = (w - p0[j]) / d; lo = Math.max(lo, Math.min(x, y)); hi = Math.min(hi, Math.max(x, y)); } ever = hi - lo > 1e-6; const near = Math.abs(hi - lo) < 1e-4;
  const C = Math.cos(0.7), S = Math.sin(0.7), rot = (p) => [C * p[0] - S * p[1], S * p[0] + C * p[1], p[2]], sc = (p) => { const b = box('b', p.map((x, j) => x - h2[j]), p.map((x, j) => x + h2[j])), a = box('a', h1.map((x) => -x), h1); return make([{ ...a, P: a.P.map(rot) }, { ...b, P: b.P.map(rot) }], []); };
  const starts = [p0, p1].some((p) => p.every((x, j) => Math.abs(x) <= h1[j] + h2[j])); if (starts) continue;
  const r = checkInterval(sc(p0), sc(p1)); add(`motion ${ever ? 'meets' : near ? 'close' : 'clear'} ${r.outcome}`);
  if (ever && r.outcome === 'pass') console.log(`FALSE PASS motion seed ${seed} case ${k} overlap time ${lo}..${hi}`);
}
console.log(JSON.stringify(t));
