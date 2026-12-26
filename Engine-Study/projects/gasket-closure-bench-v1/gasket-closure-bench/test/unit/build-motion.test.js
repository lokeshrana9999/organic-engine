import test from 'node:test';
import assert from 'node:assert/strict';
import { build, motionKeyframes, DEFAULT_REQUEST } from '../../src/build/index.js';
import { sameArray } from './build-helpers.js';

const small = { segmentsA: 16, segmentsB: 20 };
const KEYS = ['approach', 'taper', 'crown', 'offset', 'skewDeg'];

/** Largest distance between built poses and the straight line between keyframes, over samples inside every interval. */
function departure(m, request0, request1, fixture) {
  const r0 = { ...DEFAULT_REQUEST, ...request0 }, r1 = { ...DEFAULT_REQUEST, ...request1 };
  let worst = 0;
  for (let i = 1; i < m.keyframes.length; i++) {
    const a = m.keyframes[i - 1], b = m.keyframes[i];
    const pa = a.snapshot.arrays.positions.data, pb = b.snapshot.arrays.positions.data;
    for (const w of [0.13, 0.5, 0.81]) {
      const t = a.t + (b.t - a.t) * w, r = { ...r0 };
      for (const k of KEYS) r[k] = r0[k] + (r1[k] - r0[k]) * t;
      const p = build(r, fixture).snapshot.arrays.positions.data;
      for (let v = 0; v < p.length; v += 3) {
        worst = Math.max(worst, Math.hypot(...[0, 1, 2].map((k) => p[v + k] - (pa[v + k] + (pb[v + k] - pa[v + k]) * w))));
      }
    }
  }
  return worst;
}

const LINEAR = [
  ['approach', { ...small, approach: 0.3 }, { ...small, approach: 1 }],
  ['taper, crown and approach together', { ...small, segmentsB: 16, approach: 0.45, taper: 0.004 }, { ...small, segmentsB: 16, approach: 0.65, taper: -0.002, crown: 0.003 }],
  ['offset', { ...small, offset: -0.01 }, { ...small, offset: 0.012 }],
];
for (const [name, r0, r1] of LINEAR) for (const fixture of [{ kind: 'flat', scale: 1 }, { kind: 'curved20', scale: 100 }]) {
  test(`linear keyframes are exact to the stated roundoff: ${name}, ${fixture.kind}`, () => {
    const m = motionKeyframes(r0, r1, fixture);
    assert.ok(m.ok, m.message);
    assert.deepEqual(m.motion, { type: 'linear' });
    assert.ok(departure(m, r0, r1, fixture) <= m.roundoff);
    assert.ok(sameArray(m.keyframes[0].snapshot.arrays.positions.data, build(r0, fixture).snapshot.arrays.positions.data));
    assert.ok(sameArray(m.keyframes.at(-1).snapshot.arrays.positions.data, build(r1, fixture).snapshot.arrays.positions.data));
  });
}

test('an aligned approach needs one breakpoint per band column', () => {
  const m = motionKeyframes({ approach: 0 }, { approach: 1 });
  assert.equal(m.breakpoints, 4); // |z'| = 0, 0.01, 0.02, 0.03
  assert.ok(Math.abs(m.keyframes[1].t - 0.5) < 1e-12);
  // The column that lands at a breakpoint is exactly on the plane there, not a rounding error above it.
  for (const k of m.keyframes.slice(1)) for (let v = 1; v < 3 * 5120; v += 3) {
    const y = Math.abs(k.snapshot.arrays.positions.data[v]);
    assert.ok(y === 0 || y > 1e-9);
  }
});

const BOUNDED = [
  ['skew', { ...small, approach: 0.2, skewDeg: -1 }, { ...small, approach: 0.2, skewDeg: 7 }, {}],
  ['skew with approach', { ...small, approach: 0.45 }, { ...small, approach: 0.8, skewDeg: 0.8 }, {}],
  ['too many breakpoints', { ...small, approach: 0.45, taper: 0.004 }, { ...small, approach: 0.75, taper: 0 }, { maxBreakpoints: 10 }],
];
for (const [name, r0, r1, options] of BOUNDED) {
  test(`bounded deviation holds: ${name}`, () => {
    const fixture = { kind: 'curved20', scale: 2 };
    const m = motionKeyframes(r0, r1, fixture, options);
    assert.ok(m.ok, m.message);
    assert.equal(m.motion.type, 'bounded');
    const d = departure(m, r0, r1, fixture);
    assert.ok(d <= m.motion.deviation, `${d} > ${m.motion.deviation}`);
    assert.ok(m.motion.deviation < 1e-3 && m.motion.deviation > 0);
  });
}

test('refuses a connectivity change and an infeasible intermediate pose', () => {
  assert.equal(motionKeyframes({ segmentsA: 16 }, { segmentsA: 20 }).code, 'connectivity-change');
  assert.equal(motionKeyframes({}, { approach: NaN }).status, 'numerical-failure');
  const m = motionKeyframes({ approach: 0.6, offset: 0 }, { approach: 1, offset: 0.03 });
  assert.deepEqual([m.ok, m.code], [false, 'patch-over-border']);
});
