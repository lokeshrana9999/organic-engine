// Seeded random motions against an independent exact sampler. Sampling cannot prove a
// motion safe, but it can refute a certificate: inside a segment certified `clear` it must
// never find a common point, inside `allowed-contact` it must never find a crossing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectInterval } from '../../src/inspect/interval.js';
import { LINEAR, mesh, triangle, sheet, random, ExactSampler, checkTiling } from './interval-helpers.js';

function refute(r, sampler, pairs, bits, label) {
  let crossed = false;
  const n = 2 ** bits;
  for (let m = 0; m <= n; m++) {
    const here = r.segments.filter((s) => s.t0 <= m / n && m / n <= s.t1);
    for (const [i, j] of pairs) {
      const state = sampler.state(i, j, m, bits);
      if (state === 'cross') crossed = true;
      for (const s of here) {
        if (s.state === 'clear') assert.ok(state !== 'cross' && state !== 'touch', `${label}: ${state} at ${m}/${n} in a clear segment`);
        if (s.state === 'allowed-contact') assert.notEqual(state, 'cross', `${label}: crossing at ${m}/${n} in an allowed-contact segment`);
      }
    }
  }
  if (crossed) assert.equal(r.verdict, 'fault', `${label}: a sampled crossing must be found`);
}

// `lattice` coordinates make exact coincidences common, `flat` keeps both parts on their
// side of a shared plane, `free` is generic.
const KINDS = {
  lattice: (rnd) => () => Math.floor(rnd() * 5) - 2,
  flat: (rnd) => () => Math.floor(rnd() * 3) - 1,
  free: (rnd) => () => rnd() * 2 - 1,
};

for (const [kind, make] of Object.entries(KINDS)) {
  test(`random triangle pairs, ${kind}`, () => {
    const rnd = random(20240611), c = make(rnd), seen = {};
    for (let n = 0; n < 700; n++) {
      const pose = () => [0, 1, 2, 3, 4, 5].map((k) => { const p = [c(), c(), c()]; if (kind === 'flat') p[1] = k < 3 ? Math.abs(p[1]) : -Math.abs(p[1]); return p; });
      const snap = (P) => mesh([triangle(P.slice(0, 3), 1), triangle(P.slice(3), 2)]);
      const a = snap(pose()), b = snap(pose());
      const r = inspectInterval(a, b, undefined, LINEAR);
      checkTiling(assert, r);
      seen[r.verdict] = (seen[r.verdict] ?? 0) + 1;
      if (kind === 'flat') assert.ok(!r.segments.some((s) => s.code === 'transversal'));
      refute(r, new ExactSampler(a, b), [[0, 1]], 6, `${kind} ${n}`);
    }
    if (kind === 'free') assert.ok(!seen.unresolved, 'generic motion is always decided');
    else assert.ok(seen.unresolved < 60, `unresolved: ${seen.unresolved}`);
    assert.ok(seen.clear > 0 && (seen.fault > 0 || kind === 'flat'));
  });
}

test('random bumpy sheets approaching, sliding and folding', () => {
  const rnd = random(99), verdicts = {};
  for (let n = 0; n < 40; n++) {
    const amp = n % 2 ? 0.25 : 0.5;
    const bump = () => Math.round(rnd() * 16) / 16 * amp;
    const end = n % 4 < 2 ? 0 : -0.25;
    // Dyadic nodes: thirds would add overlaps of one rounding error, which are below the floor.
    const pose = (y, x) => mesh([
      sheet({ x: [-1 + x, 1 + x], nx: 4, nz: 2, up: false, material: 1, height: () => y + bump() }),
      sheet({ nx: 2, nz: 4, material: 2, height: () => -bump() }),
    ]);
    const a = pose(1, 0), b = pose(end, Math.round(rnd() * 8) / 8);
    const r = inspectInterval(a, b, undefined, LINEAR);
    checkTiling(assert, r);
    verdicts[r.verdict] = (verdicts[r.verdict] ?? 0) + 1;
    const pairs = [];
    const nt = a.arrays.indices.data.length / 3, T = a.arrays.indices.data;
    for (let i = 0; i < nt; i++) for (let j = i + 1; j < nt; j++) if (![0, 1, 2].some((k) => [0, 1, 2].some((q) => T[3 * i + k] === T[3 * j + q]))) pairs.push([i, j]);
    refute(r, new ExactSampler(a, b), pairs, 4, `sheets ${n}`);
  }
  assert.ok(verdicts.fault > 0 && (verdicts.clear ?? 0) + (verdicts['allowed-contact'] ?? 0) > 0, JSON.stringify(verdicts));
});

test('12k triangles in resting contact stay within the time target', () => {
  const at = (y, x) => mesh([sheet({ x: [-1 + x, 1 + x], y, nx: 55, nz: 54, up: false, material: 1 }), sheet({ nx: 55, nz: 54, material: 2 })]);
  const rest = inspectInterval(at(0, 0), at(0, 0), undefined, LINEAR);
  assert.equal(rest.verdict, 'allowed-contact');
  const open = inspectInterval(at(1, 0), at(0.01, 0.1), undefined, LINEAR);
  assert.equal(open.verdict, 'clear');
  // Generous limit, so that a loaded machine does not fail the suite.
  assert.ok(rest.stats.totalMs < 20000 && open.stats.totalMs < 5000, `${rest.stats.totalMs} / ${open.stats.totalMs} ms`);
});
