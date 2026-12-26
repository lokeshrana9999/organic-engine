import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Carrier, Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { makeBulk, makeSheet, makeTube } from 'file:///E:/projects/personal/engine/src/carriers/index.ts';
import { carrierObstacle } from '../before/index.ts';
import { add, dot, len, mul, random, sub } from 'file:///E:/projects/personal/engine/test/support.ts';
import { carrierOf, measurer, outlineDistance, ringed, stem } from './setup.ts';

const bent = carrierOf(makeTube({
  part: 'stem', points: [[0, 0, -90], [12, 0, -30], [10, 8, 30], [-10, 0, 90]], radius: [[0, 16], [0.4, 12], [1, 9]], oval: [[0, 1], [0.5, 0.5], [1, 0.8]], twist: [[0, 0], [1, 60]],
}));
const pad = carrierOf(makeBulk({ part: 'pad', spine: [[0, 0, -30], [0, 0, 30]], sections: [{ at: 0.5, width: 40, height: 24 }] }));
const body = carrierOf(makeBulk({ part: 'body', spine: [[0, 0, -40], [6, 0, 0], [0, 0, 40]], sections: [{ at: 0.3, width: 40, height: 24 }, { at: 0.7, width: 26, height: 30 }] }));
const shapes: [string, Carrier][] = [['round', stem(14, 1, 0)], ['flat', stem(18, 2.4, 30)], ['bent', bent], ['pad', pad], ['body', body]];

/** Points beside a carrier, up to 2 mm inside and 20 mm outside. One in five is next to an end. */
function beside(carrier: Carrier, count: number, seed: number): { p: Vec3; h: number }[] {
  const r = random(seed);
  return Array.from({ length: count }, (_, k) => {
    const v = k % 5 ? r() : k % 2 ? r() * 0.01 : 1 - r() * 0.01, s = carrier.evaluate('side', r(), v), h = k % 3 ? r() * 20 : -r() * 2;
    return { p: add(s.point, mul(s.normal, h)), h };
  });
}

for (const [name, carrier] of shapes) {
  test(`${name}: the closest point is on the carrier, and none is closer`, () => {
    const on = carrierObstacle(carrier), slow = measurer(carrier);
    assert.ok(on.table.error <= 1e-7);
    for (const { p, h } of beside(carrier, 150, 7)) {
      const f = on.foot(p), d = on.clearance(p), a = on.address(p), s = carrier.evaluate(a.chart, a.u, a.v);
      assert.ok(len(sub(f.point, s.point)) < 2e-6 && len(sub(f.normal, s.normal)) < 2e-6, 'the foot is not where its address says');
      assert.ok(Math.abs(len(sub(p, f.point)) - Math.abs(d)) < 1e-9);
      assert.equal(Math.sign(d), Math.sign(h));
      assert.ok(Math.abs(d) < Math.abs(slow(p)) + 2e-6, `${d} against ${slow(p)}`);
      assert.deepEqual(f.curvature, s.curvature);
    }
  });
}

test('a long tight coil: no turn is overlooked', () => {
  // 40 turns, 3 mm apart. Points up to 12 mm off, so other turns are never far.
  const points = Array.from({ length: 481 }, (_, i): Vec3 => [10 * Math.cos((Math.PI * i) / 6), 10 * Math.sin((Math.PI * i) / 6), i / 4]);
  const coil = carrierOf(makeTube({ part: 'coil', points, radius: 0.8 })), on = carrierObstacle(coil), r = random(5), NV = 12000, cloud: Vec3[] = [];
  for (let i = 0; i <= NV; i++) for (let j = 0; j < 12; j++) cloud.push(coil.evaluate('side', j / 12, i / NV).point);
  for (let k = 0; k < 120; k++) {
    const s = coil.evaluate('side', r(), r()), h = 12 * r() ** 2 - 0.3, p = add(s.point, mul(s.normal, h)), d = on.clearance(p);
    let least = Infinity;
    for (const c of cloud) least = Math.min(least, (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2 + (c[2] - p[2]) ** 2);
    assert.ok(Math.abs(d) <= Math.sqrt(least) + 1e-6, `${d} but the cloud is ${Math.sqrt(least)} away`);
    if (h < 0) assert.ok(d < 0, `${h} inside, answered ${d}`);
  }
});

test('raised rings, grooves and steps: every point beside them gets the distance to the closest one', () => {
  const L = 200, one = (high: number, wide: number, at = 0.5) => ringed(16, L, [[at, high, wide]]);
  const stems: [string, [number, number][]][] = [
    ['0.5 high, 2 wide', one(0.5, 2)], ['1 high, 1.5 wide', one(1, 1.5)], ['2 high, 3 wide', one(2, 3)], ['3 high, 8 wide', one(3, 8)],
    // Between two places where the table once looked, so that it never saw the ring at all.
    ['narrow, off the grid', one(1, 0.8, 0.4925)],
    ['groove', one(-3, 3)], ['shallow groove', one(-0.6, 5)], ['three close rings', ringed(16, L, [[0.47, 1.5, 3], [0.5, 2, 4], [0.53, 1, 2]])],
    ['step', [[0, 16], [0.49, 16], [0.51, 7], [1, 7]]],
  ];
  for (const [name, radius] of stems) {
    const tube = carrierOf(makeTube({ part: 'stem', points: [[0, 0, -L / 2], [0, 0, L / 2]], radius })), on = carrierObstacle(tube), slow = outlineDistance(tube, 0, 0, -30, 30), r = random(11);
    for (let k = 0; k < 250; k++) {
      const s = tube.evaluate('side', r(), 0.5 + (r() - 0.5) * 0.1), h = k % 5 ? 0.05 + r() * (k % 2 ? 2 : 14) : -0.05 - 0.2 * r(), p = add(s.point, mul(s.normal, h)), d = on.clearance(p), real = slow(p);
      assert.ok(Math.abs(d - real) < 1e-3, `${name}: ${d} at ${p}, but a point of the surface is ${real} away`);
    }
    // From as far as a leaf's root, too.
    assert.ok(Number.isFinite(on.clearance([60, 16.3, 0])), name);
  }
});

test('elsewhere sees a ring that stands out past the surface beside it', () => {
  const tube = carrierOf(makeTube({ part: 'stem', points: [[0, 0, -100], [0, 0, 100]], radius: ringed(16, 200, [[0.5, 1, 2]]) })), on = carrierObstacle(tube);
  // 0.3 mm off the plain stem, 3 mm along from the top of the ring: the ring is at least 2 mm away, and its top 3.08 mm.
  const other = on.elsewhere([16.3, 0, 3], Infinity);
  assert.ok(other > 1.5 && other <= Math.hypot(3, 0.7), String(other));
  // On top of the ring nothing stands out.
  assert.equal(on.elsewhere([17.3, 0, 0], Infinity), Infinity);
});

test('elsewhere finds the other stretch of a stem that hooks back, and only that', () => {
  const hook = carrierOf(makeTube({ part: 'hook', points: [[0, 0, 0], [0, 0, 60], [15, 0, 80], [30, 0, 60], [30, 0, 0]], radius: 4 })), on = carrierObstacle(hook);
  /** Distance from p to the arm that lies in this range of v, by looking everywhere on it. */
  const arm = (p: Vec3, from: number): number => {
    let least = Infinity;
    for (let i = 0; i <= 1500; i++) for (let j = 0; j < 180; j++) least = Math.min(least, len(sub(p, hook.evaluate('side', j / 180, from + (0.4 * i) / 1500).point)));
    return least;
  };
  const p: Vec3 = [6, 0, 20], d = on.clearance(p), other = on.elsewhere(p, Infinity);
  assert.ok(Math.abs(d - arm(p, 0)) < 0.01, `${d}`);
  assert.ok(Math.abs(other - arm(p, 0.6)) < 0.01, `${other}`);
  assert.equal(on.elsewhere(p, 5), Infinity);
  assert.equal(on.clearance(p), d);
  assert.equal(carrierObstacle(stem(18, 2.4, 0)).elsewhere([60, 1, 0], Infinity), Infinity);
});

test('there is an answer beside a pole, where u has no direction', () => {
  for (const carrier of [stem(18, 2.4, 0), pad, body]) {
    const on = carrierObstacle(carrier);
    let none = 0;
    for (const { p } of beside(carrier, 5000, 3)) if (!Number.isFinite(on.clearance(p))) none++;
    assert.equal(none, 0);
    for (const v of [0, 1]) {
      const s = carrier.evaluate('side', 0, v), f = on.foot(add(s.point, mul(s.normal, 3)));
      assert.ok(len(sub(f.point, s.point)) < 1e-5 && dot(f.normal, s.normal) > 1 - 1e-9);
    }
  }
});

test('answers do not depend on what was asked before', () => {
  const points = beside(bent, 60, 9).map((q) => q.p), one = carrierObstacle(bent), two = carrierObstacle(bent);
  const forth = points.map((p) => one.clearance(p)), back = [...points].reverse().map((p) => { two.foot(p); two.axis(p); return two.clearance(p); }).reverse();
  assert.deepEqual(forth, back);
});

test('the axis is the way the stem runs', () => {
  const on = carrierObstacle(stem(18, 1.4, 20));
  for (const z of [-60, 0, 45]) assert.ok(Math.abs(on.axis([60, 5, z])[2]) > 1 - 1e-9);
});

test('facet error covers what facets of that edge cut off, and is 0 when no edge is given', () => {
  const round = stem(14, 1, 0);
  assert.equal(carrierObstacle(round).facetError, 0);
  // On a cylinder of radius 14 a chord of 1 mm sags by 1 / (8 * 14); the round ends bend both ways.
  const got = carrierObstacle(round, { edge: 1 }).facetError;
  assert.ok(got >= 1 / (8 * 14) && got < 2.01 / (8 * 14), String(got));
  assert.throws(() => carrierObstacle(round, { edge: 0 }), /positive/);
});

test('a sheet and a shape without oval rings are refused', () => {
  const sheet = makeSheet({ part: 'leaf', length: 60, width: [[0.5, 20]], thickness: 0.6, base: { position: [0, 0, 0], direction: [0, 0, 1], facing: [1, 0, 0] } });
  assert.ok(sheet.carrier);
  assert.throws(() => carrierObstacle(sheet.carrier), /thin sheet/);
  const round = stem(14, 1, 0), lumpy: Carrier = {
    part: 'lumpy', kind: 'tube', charts: round.charts, held: () => 0, tessellate: (e) => round.tessellate(e),
    evaluate: (c, u, v) => { const s = round.evaluate(c, u, v); return { ...s, point: add(s.point, mul(s.normal, 0.1 * Math.cos(6 * Math.PI * u))) }; },
  };
  assert.throws(() => carrierObstacle(lumpy), /oval rings/);
});
