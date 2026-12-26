// Checks the motion fixtures by sampling their own analytic motion. The inspector is not involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtures, getFixture, compareReport } from '../../src/fixtures/index.js';
import { read, piercings, planarContact } from './fixtures-geometry.js';

const motions = fixtures.filter((f) => f.category === 'motion');
const crossingAt = (f, t) => piercings(read(f.at(t))).length > 0;
const lerpFrames = (f, t) => {
  const { frames } = f.interval;
  const k = Math.max(1, frames.findIndex((x) => x.t >= t));
  const [a, b] = [frames[k - 1], frames[k]];
  const u = (t - a.t) / (b.t - a.t);
  const p = a.snapshot.arrays.positions.data, q = b.snapshot.arrays.positions.data;
  return p.map((x, i) => x + u * (q[i] - x));
};
const maxDeviation = (f, t) => {
  const line = lerpFrames(f, t), real = f.at(t).arrays.positions.data;
  let worst = 0;
  for (let i = 0; i < line.length; i += 3) worst = Math.max(worst, Math.hypot(line[i] - real[i], line[i + 1] - real[i + 1], line[i + 2] - real[i + 2]));
  return worst;
};

test('frames keep identical connectivity and cover 0 to 1', () => {
  for (const f of motions) {
    const { frames, snapshot0, snapshot1 } = f.interval;
    assert.equal(frames[0].t, 0);
    assert.equal(frames[frames.length - 1].t, 1);
    assert.equal(frames[0].snapshot, snapshot0);
    assert.equal(frames[frames.length - 1].snapshot, snapshot1);
    for (const x of frames) assert.deepEqual(x.snapshot.arrays.indices, snapshot0.arrays.indices, f.id);
  }
});

test('motions declared linear are linear', () => {
  for (const f of motions.filter((x) => x.interval.motion.type === 'linear')) {
    for (const t of [0.1, 0.33, 0.5, 0.77, 0.9]) assert.ok(maxDeviation(f, t) < 1e-15, `${f.id} at ${t}`);
  }
});

test('first touch and release times lie where the fractions say', () => {
  for (const id of ['motion-vertex-face', 'motion-edge-edge', 'motion-intermediate-crossing']) {
    const f = getFixture(id);
    for (const { type, t } of f.expected.events) {
      const [before, after] = type === 'onset' ? [false, true] : [true, false];
      assert.equal(crossingAt(f, t - 1e-4), before, `${id} just before ${t}`);
      assert.equal(crossingAt(f, t + 1e-4), after, `${id} just after ${t}`);
    }
  }
  const pass = getFixture('motion-intermediate-crossing');
  assert.equal(crossingAt(pass, 0), false);
  assert.equal(crossingAt(pass, 0.5), true);
  assert.equal(crossingAt(pass, 1), false);
});

test('first contact type: tip over a face, ridge over ridge', () => {
  const lowest = (mesh, m) => Math.min(...mesh.tris.filter((t) => t.m === m).flatMap((t) => t.P.map((p) => p[1])));
  const tip = read(getFixture('motion-vertex-face').at(0.75));
  assert.equal(lowest(tip, 1), 0);
  assert.equal(tip.pts.filter((p, v) => p[1] === 0 && tip.tris.some((t) => t.m === 1 && t.v.includes(v))).length, 1);

  const ridges = read(getFixture('motion-edge-edge').at(0.5));
  const top = (m) => ridges.pts.filter((p, v) => p[1] === 0 && ridges.tris.some((t) => t.m === m && t.v.includes(v)));
  assert.ok(top(1).length > 2 && top(1).every((p) => p[2] === 0 && p[0] !== 0), 'ridge of A runs along s and has no vertex at s = 0');
  assert.ok(top(11).length > 2 && top(11).every((p) => p[0] === 0 && p[2] !== 0), 'ridge of B runs along t and has no vertex at t = 0');
});

test('hold phase is exact contact, both ends are 0.25 apart', () => {
  const f = getFixture('motion-onset-release');
  const area = (s) => planarContact(read(s), 1, 11).reduce((sum, p) => sum + p.area, 0);
  const [a, b, c, d] = f.interval.frames.map((x) => x.snapshot);
  assert.equal(area(a), 0);
  assert.ok(Math.abs(area(b) - 0.2) < 1e-12);
  assert.deepEqual(b.arrays.positions, c.arrays.positions);
  assert.equal(area(d), 0);
  assert.equal(Math.min(...read(a).tris.filter((t) => t.m === 1).flatMap((t) => t.P.map((p) => p[1]))), 0.25);
});

test('grazing tip meets the ridge at one instant only', () => {
  const f = getFixture('motion-graze');
  const heightOver = (t) => { const z = -0.5 + t; return 0 - (Math.abs(z) <= 0.1 ? -Math.abs(z) / 4 : -0.02); };
  assert.equal(heightOver(0.5), 0);
  assert.ok(heightOver(0.499) > 0 && heightOver(0.501) > 0);
  const mid = read(f.at(0.5));
  assert.deepEqual(mid.pts.filter((p, v) => p[1] <= 0 && mid.tris.some((t) => t.m < 10 && t.v.includes(v))), [[0, 0, 0]]);
  for (const t of [0.3, 0.45, 0.5, 0.55, 0.7]) assert.equal(crossingAt(f, t), false);
});

test('clear motions keep their gap, and the swing respects its deviation bound', () => {
  const lowestA = (positions, snapshot) => {
    let y = Infinity;
    snapshot.arrays.materialIds.data.forEach((m, i) => { if (m < 10) for (let k = 0; k < 3; k++) y = Math.min(y, positions[3 * snapshot.arrays.indices.data[3 * i + k] + 1]); });
    return y;
  };
  const clear = getFixture('motion-clear');
  assert.ok(Math.abs(lowestA(clear.at(1).arrays.positions.data, clear.at(1)) - 0.05) < 1e-15);
  const f = getFixture('motion-bounded-nonlinear'), d = f.interval.motion.deviation;
  let seen = 0;
  for (let i = 0; i <= 50; i++) {
    const t = i / 50, s = f.at(t);
    seen = Math.max(seen, maxDeviation(f, t));
    assert.ok(lowestA(s.arrays.positions.data, s) > 0.04 && lowestA(lerpFrames(f, t), s) - 2 * d > 0.03);
  }
  assert.ok(seen <= d && seen > d / 10, `deviation ${seen} within ${d} and not trivially small`);
  const loose = getFixture('motion-bounded-too-loose');
  assert.ok(loose.interval.motion.deviation > 0.05 && 2 * loose.interval.motion.deviation < 0.3);
});

test('compareReport handles interval reports', () => {
  const { expected } = getFixture('motion-vertex-face');
  const report = {
    schema: 'gasket-closure-interval', verdict: 'fault', reasons: [],
    segments: [{ t0: 0, t1: 0.75, state: 'clear' }, { t0: 0.75, t1: 0.7500001, state: 'allowed-contact' }, { t0: 0.7500001, t1: 1, state: 'crossing' }],
    events: [{ type: 'onset', kind: 'vertex-face', bracket: [0.7499999, 0.7500001] }],
  };
  assert.deepEqual(compareReport(report, expected), []);
  report.events[0].bracket = [0.76, 0.77];
  assert.deepEqual(compareReport(report, expected).map((m) => m.field), ['events']);
});
