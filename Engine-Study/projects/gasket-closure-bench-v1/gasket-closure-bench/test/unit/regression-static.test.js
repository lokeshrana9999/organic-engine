// Defects found by adversarial review of the static inspector. Each test failed before its fix, unless marked as a guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from '../../src/index.js';
import { transformSnapshot } from '../../src/core/snapshot.js';
import { facing, linspace, curved20, straight, M } from '../../src/fixtures/mesh.js';
import { Soup, snapshot, seal } from './inspect-meshes.js';
import { mesh } from './interval-helpers.js';

/** The snapshot without its first triangle of the given material. */
function without(snapshot, material) {
  const s = structuredClone(snapshot), ids = [...s.arrays.materialIds.data], t = ids.indexOf(material), indices = [...s.arrays.indices.data];
  indices.splice(3 * t, 3);
  ids.splice(t, 1);
  s.arrays.indices.data = Uint32Array.from(indices);
  s.arrays.materialIds.data = Uint32Array.from(ids);
  return s;
}

const codes = (r) => r.reasons.map((x) => x.code);

/**
 * Two sheets whose sealing faces are flat on A and patterned on B: two contact strips
 * that overlap in s but are parted by a channel. The channel floor is missing in B, its
 * rim is a declared `side` loop. Inside and outside are connected through the channel.
 * `nick` > 0 adds a tiny edge along the seam where A ends, shorter than the tolerance.
 */
function channel(nick) {
  const soup = new Soup(), loops = [], zb = -0.15, zl = -0.11, tg = -0.1, tm = -0.09, tA = -0.08, zhi = -0.03, up = 0.02;
  const flat = () => 0, high = () => up, brim = () => 0.1, left = (i) => (i <= 2 ? 0 : up), right = (i) => (i >= 1 ? 0 : up);
  for (const side of 'AB') {
    const A = side === 'A', X = [-0.5, -0.36, A ? -0.3 : -0.32, -0.1, 0.1, 0.3, 0.5], sg = A ? 1 : -1;
    const rows = A
      ? [[-0.3, brim], [-0.2, high], [zb, flat], [zl, flat], [zhi, flat], [0.2, high], [0.3, brim]]
      : [[-0.3, brim], [-0.2, high], [zb, right], [tg, right], [tm, high], [tA, left], [zhi, left], [0.2, high], [0.3, brim]];
    const grid = rows.map(([z, h]) => X.map((x, i) => soup.v(A && i === 0 && (z === zb || z === zl) ? x + nick : x, sg * h(i), z)));
    const put = (a, b, c, m) => {
      const [p, q, r] = [a, b, c].map((v) => [soup.p[3 * v], soup.p[3 * v + 2]]);
      const down = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
      if (down === A) soup.t(a, b, c, m); else soup.t(a, c, b, m);
    };
    for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i + 1 < X.length; i++) {
      const z = rows[r][0], mid = (z + rows[r + 1][0]) / 2;
      if (!A && (z === tg || z === tm) && i < 2) continue;
      const m = (A ? 0 : 10) + (mid < -0.2 ? 3 : mid > 0.2 ? 4 : 1);
      const [a, b, c, d] = [grid[r][i], grid[r][i + 1], grid[r + 1][i + 1], grid[r + 1][i]];
      if (A && i === 0 && z === zl) {
        const v1 = soup.v(X[0], 0, tA), v0 = nick ? soup.v(X[0] + nick, 0, tA) : v1;
        put(v0, b, c, m); put(v0, a, b, m); put(v1, c, d, m);
        if (nick) put(v1, v0, c, m);
        continue;
      }
      put(a, b, c, m); put(a, c, d, m);
    }
    if (!A) loops.push({ id: 'hole', role: 'side', closed: true, vertices: [[3, 0], [3, 1], [3, 2], [4, 2], [5, 2], [5, 1], [5, 0], [4, 0]].map(([r, i]) => grid[r][i]) });
  }
  const allowedPairs = [1, 3, 4].flatMap((a) => [11, 13, 14].map((b) => ({ a, b, hinge: false })));
  return snapshot(soup, { allowedPairs, loops, seal: { ...seal(), surfaceA: [1], surfaceB: [11] } });
}

test('a tiny end edge does not turn a rim that crosses the sheet into end rounding (false pass)', () => {
  const r = inspect(channel(4e-6));
  assert.equal(r.verdict, 'open');
  assert.equal(r.path.sides.A.status, 'leak');
  assert.equal(r.path.endRoundingRims, 0);
});

test('line contact along part of a mesh edge does not block the rest of the edge', () => {
  const r = inspect(channel(0));
  assert.equal(r.verdict, 'open', codes(r).join());
  assert.ok(codes(r).includes('leak-route'));
});

test('a part embedded in a body with a hole in its mesh never passes', () => {
  const debris = facing({ name: 'debris', extra: (m) => m.box([-0.1, 0.1], [0.1, 0.2], [-0.05, 0.05], M.debris) });
  assert.equal(inspect(debris).verdict, 'fault');
  const r = inspect(without(debris, M.A.back));
  assert.equal(r.verdict, 'unresolved');
  assert.ok(r.numerical.failures.some((f) => f.code === 'enclosure-not-checked'));
});

test('a body with a hole away from the seal is closed with a note', () => {
  const r = inspect(without(facing({ name: 'hole' }), M.A.back));
  assert.equal(r.verdict, 'closed');
  assert.deepEqual(codes(r), ['closed', 'open-mesh']);
  assert.equal(r.reasons[1].count, 3);
  assert.deepEqual(codes(inspect(facing({ name: 'whole' }))), ['closed']);
});

test('sheets that touch at a rim and never swap heights do not cross', () => {
  // The lower sheet ends at x = -1 where the upper one is folded. Heights: upper >= lower everywhere.
  const upper = { points: [[-1.5, 0.5, -1], [-1.5, 0, 1], [-1, 0.25, -1], [-1, 0, 1], [0.5, 0, -1], [0.5, 0, 1]], faces: [[0, 2, 1], [2, 3, 1], [2, 4, 3], [4, 5, 3]], material: 1 };
  const lower = {
    points: [[-1, 0, -1], [-1, 0, 1], [-0.5, 0, -1], [-0.5, -0.5, 1], [0, 0, -1], [0, 0, 1], [0.5, 0, -1], [0.5, -0.5, 1], [1, 0, -1], [1, 0, 1]],
    faces: [[0, 1, 3], [0, 3, 2], [2, 3, 4], [4, 3, 5], [4, 5, 6], [6, 5, 7], [6, 7, 9], [6, 9, 8]], material: 2,
  };
  const r = inspect(mesh([upper, lower]));
  assert.equal(r.counts.crossing, 0, JSON.stringify(r.events.find((e) => e.class === 'crossing')));
  // Pushed together by any visible amount the same sheets do cross.
  const pushed = { ...upper, points: upper.points.map(([x, y, z]) => [x, y - 1e-3, z]) };
  assert.equal(inspect(mesh([pushed, lower])).verdict, 'fault');
});

test('rounding of a rotated closed pose with unequal meshes is unresolved, neither crossing nor open', () => {
  for (const bend of [curved20, straight]) for (const [a, b] of [[4, 5], [8, 5], [8, 7], [16, 5]]) {
    const s = facing({ name: 'unequal', bend, A: { sNodes: linspace(-0.5, 0.5, a) }, B: { sNodes: linspace(-0.5, 0.5, b) } });
    assert.equal(inspect(s).verdict, 'closed');
    for (const angle of [10, 33, 100]) for (const translate of [[0, 0, 0], [0, 60, 0], [100, 0, 0]]) for (const scale of [1, 5]) {
      const r = inspect(transformSnapshot(s, { scale, rotate: [[1, 2, -3], angle], translate }));
      assert.equal(r.verdict, 'unresolved', JSON.stringify([bend.name, a, b, angle, translate, scale, codes(r)]));
    }
  }
});

test('a thin but clearly deep crossing stays a crossing', () => {
  // Guard for the crossing depth used by the test above.
  // The witness line is short and the edges are nearly parallel, yet far above the floor.
  const flat = { points: [[-1, 0, -1], [-1, 0, 1], [1, 0, 0]], faces: [[0, 1, 2]], material: 2 };
  const spike = { points: [[0, 1e-9, 0], [0.2, 1e-9, 1e-3], [0.1, -1e-9, 0]], faces: [[0, 1, 2]], material: 1 };
  assert.equal(inspect(mesh([flat, spike])).verdict, 'fault');
});

test('the leak route is located at the defect, not along the free edge of the band', () => {
  const x = linspace(-0.5, 0.5, 5);
  for (const at of [0, 1, 3, 5]) {
    const s = facing({ name: 'lifted', A: { sNodes: x, lift: (v) => (v === x[at] ? 0.04 : 0) }, B: { sNodes: x } });
    const r = inspect(s), lo = x[Math.max(0, at - 1)] + 0.5, hi = x[Math.min(5, at + 1)] + 0.5;
    assert.equal(r.verdict, 'open');
    assert.ok(Math.abs(r.coverage.firstFailingStation - lo) < 1e-9 && Math.abs(r.coverage.largestInterruption - (hi - lo)) < 1e-9);
    assert.ok(r.path.bandS[0] >= lo - 1e-9 && r.path.bandS[1] <= hi + 1e-9, `${r.path.bandS} not in ${lo}..${hi}`);
  }
});
