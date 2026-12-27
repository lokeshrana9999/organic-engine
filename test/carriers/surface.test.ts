// The exact surface: derivatives, normals, curvature, seam, poles and kept length.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Carrier, SurfacePoint, Vec3 } from '../../src/contract/types.ts';
import { makeBulk, makeSheet, makeTube } from '../../src/carriers/index.ts';
import { cross, dist, dot, len, mad, mul, sub, unit } from '../../src/math/vec.ts';
import { GENERAL, LEAF, SHAPES, built, winding } from './shapes.ts';
import { random } from '../support.ts';

const near = (a: number, b: number, tolerance: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} against ${b}, tolerance ${tolerance}`);
const nearPoint = (a: Vec3, b: Vec3, tolerance: number, what: string) => near(dist(a, b), 0, tolerance, what);

/** The same number of seeded addresses on every chart, kept `margin` away from the chart's sides. */
function* addresses(c: Carrier, count: number, margin: number) {
  const next = random(20261226);
  for (const chart of c.charts) {
    for (let i = 0; i < count; i++) {
      yield { chart, u: margin + next() * (1 - 2 * margin), v: margin + next() * (1 - 2 * margin) };
    }
  }
}

const STEP = 1e-5;
const slope = (c: Carrier, chart: string, u: number, v: number, du: number, dv: number, of: 'point' | 'normal') =>
  mul(sub(c.evaluate(chart, u + du, v + dv)[of], c.evaluate(chart, u - du, v - dv)[of]), 1 / (2 * STEP));

for (const [name, make] of Object.entries({ ...SHAPES, ...GENERAL })) {
  test(`${name}: derivatives match finite differences`, () => {
    const c = make();
    for (const { chart, u, v } of addresses(c, 200, 2 * STEP)) {
      const p = c.evaluate(chart.id, u, v), at = `${chart.id} ${u} ${v}`;
      nearPoint(p.du, slope(c, chart.id, u, v, STEP, 0, 'point'), 2e-6 * chart.restSize[0], `du at ${at}`);
      nearPoint(p.dv, slope(c, chart.id, u, v, 0, STEP, 'point'), 2e-6 * chart.restSize[1], `dv at ${at}`);
    }
  });

  test(`${name}: the normal is square to the surface and points out`, () => {
    const c = make(), mesh = c.tessellate(1), away = c.kind === 'sheet' ? 0.1 : 0.4;
    for (const { chart, u, v } of addresses(c, 200, 0)) {
      const p = c.evaluate(chart.id, u, v);
      near(len(p.normal), 1, 1e-12, 'length of the normal');
      near(dot(p.normal, p.du) / chart.restSize[0], 0, 1e-12, 'normal . du');
      near(dot(p.normal, p.dv) / chart.restSize[1], 0, 1e-12, 'normal . dv');
    }
    for (const { chart, u, v } of addresses(c, 25, 0)) {
      const p = c.evaluate(chart.id, u, v);
      near(winding(mesh, mad(p.point, p.normal, away)), 0, 1e-6, `just outside ${chart.id} ${u} ${v}`);
      near(winding(mesh, mad(p.point, p.normal, -away)), 1, 1e-6, `just inside ${chart.id} ${u} ${v}`);
    }
  });

  test(`${name}: curvature matches how the normal turns`, () => {
    const c = make(), places = [...addresses(c, 150, 2 * STEP)];
    // Where a turn has only just begun its rate is far below its peak, and the middle line is integrated to a share of that peak.
    const least = name in GENERAL ? 0.1 * Math.max(...places.filter((p) => p.chart.id !== 'rim').map((p) => Math.max(...c.evaluate(p.chart.id, p.u, p.v).curvature.map(Math.abs)))) : 1e-3;
    for (const { chart, u, v } of places) {
      const p = c.evaluate(chart.id, u, v), nu = slope(c, chart.id, u, v, STEP, 0, 'normal'), nv = slope(c, chart.id, u, v, 0, STEP, 'normal');
      const E = dot(p.du, p.du), F = dot(p.du, p.dv), G = dot(p.dv, p.dv), W = E * G - F * F;
      // Where du and dv nearly line up (corners of a face chart) differences cannot resolve it.
      if (W < 1e-3 * E * G) continue;
      const L = -dot(nu, p.du), M = -dot(nu, p.dv), N = -dot(nv, p.dv), [k1, k2] = p.curvature;
      const size = Math.max(Math.abs(k1), Math.abs(k2), least), at = `${chart.id} ${u} ${v}`;
      near((E * N - 2 * F * M + G * L) / W / size, (k1 + k2) / size, 1e-5, `sum of curvatures at ${at}`);
      near((L * N - M * M) / W / size ** 2, (k1 * k2) / size ** 2, 1e-5, `product of curvatures at ${at}`);
      assert.ok(k1 >= k2);
    }
  });

  test(`${name}: a periodic seam has no jump`, () => {
    const c = make();
    for (const chart of c.charts.filter((q) => q.periodic[0])) {
      for (let i = 0; i <= 40; i++) {
        const v = i / 40, a = c.evaluate(chart.id, 0, v), b = c.evaluate(chart.id, 1, v), before = c.evaluate(chart.id, 1 - 1e-9, v);
        assert.deepEqual(a, b);
        nearPoint(before.point, a.point, 1e-6, 'point across the seam');
        nearPoint(before.normal, a.normal, 1e-6, 'normal across the seam');
        nearPoint(before.du, a.du, 1e-5 * chart.restSize[0], 'du across the seam');
        nearPoint(before.dv, a.dv, 1e-5 * chart.restSize[1], 'dv across the seam');
        assert.equal(c.held(chart.id, 0, v), c.held(chart.id, 1, v));
      }
    }
  });
}

test('curvature is signed as the contract says', () => {
  const post = built(makeTube({ part: 'post', points: [[0, 0, 0], [0, 0, 50]], radius: 4 }));
  // Seen from outside a stem is convex: it bends away from the normal, so it counts negative.
  const flank = post.evaluate('side', 0.3, 0.5).curvature, cap = post.evaluate('side', 0.3, 0.02).curvature;
  near(flank[0], 0, 1e-12, 'along the stem');
  near(flank[1], -0.25, 1e-12, 'around the stem');
  near(cap[0], -0.25, 1e-9, 'cap');
  near(cap[1], -0.25, 1e-9, 'cap');
  // The front of a leaf that bends towards its front is a hollow: positive there, negative behind.
  const leaf = built(makeSheet({
    part: 'leaf', length: 60, width: [[0.5, 20]], thickness: 0.4, bend: 90, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] },
  }));
  const radius = 60 / (Math.PI / 2);
  near(leaf.evaluate('front', 0.5, 0.5).curvature[0], 1 / (radius - 0.2), 1e-9, 'front');
  near(leaf.evaluate('back', 0.5, 0.5).curvature[1], -1 / (radius + 0.2), 1e-9, 'back');
});

test('poles are ordinary points: exact curvature, one normal from every side', () => {
  const ball = built(makeBulk({ part: 'pad', spine: [[0, 0, 0], [0, 0, 10]], sections: [{ at: 0.5, width: 16, height: 12 }], up: [1, 0, 0] }));
  for (const v of [0, 1]) {
    // An ellipsoid with half-axes 8, 6 and 5 bends by 5/36 and 5/64 at the end of the last one.
    for (const u of [0, 0.2, 0.71]) {
      const p = ball.evaluate('side', u, v);
      nearPoint(p.point, [0, 0, 10 * v], 1e-12, 'pole');
      nearPoint(p.normal, [0, 0, v ? 1 : -1], 1e-12, 'normal');
      near(p.curvature[0], -5 / 64, 1e-12, 'flatter way');
      near(p.curvature[1], -5 / 36, 1e-12, 'tighter way');
    }
  }
  for (const make of [SHAPES['oval twisted limb'], SHAPES['tube widening at both ends'], SHAPES.torso]) {
    const c = make();
    for (const v of [0, 1]) {
      const pole = c.evaluate('side', 0, v);
      for (let i = 0; i < 8; i++) {
        const beside = c.evaluate('side', i / 8, Math.abs(v - 1e-7));
        nearPoint(beside.normal, pole.normal, 1e-5, 'normal beside the pole');
        near(beside.curvature[0], pole.curvature[0], 1e-5, 'curvature beside the pole');
        near(beside.curvature[1], pole.curvature[1], 1e-5, 'curvature beside the pole');
      }
    }
  }
});

test('caps meet the tapering body without a crease', () => {
  const c = SHAPES['tube widening at both ends']();
  const jump = (v: number, h: number): number => {
    const a = c.evaluate('side', 0.1, v - h), b = c.evaluate('side', 0.1, v + h);
    return Math.max(len(sub(a.normal, b.normal)), len(sub(a.dv, b.dv)) / c.charts[0].restSize[1]);
  };
  for (let v = 0.0005; v < 1; v += 0.001) near(jump(v, 1e-7), 0, 1e-4, `step at v = ${v}`);
  // Sweep finely enough that the joints themselves are covered: no two close samples may differ.
  let last: SurfacePoint = c.evaluate('side', 0.1, 0);
  for (let i = 1; i <= 20000; i++) {
    const p = c.evaluate('side', 0.1, i / 20000);
    near(dist(p.normal, last.normal), 0, 2e-3, `normal near v = ${i / 20000}`);
    last = p;
  }
});

test('front, rim and back meet in one smooth surface', () => {
  for (const name of ['leaf', 'rolled petal', 'needle leaf']) {
    const c = SHAPES[name]();
    // The middle of each side of the face chart, found again on the rim.
    for (const [u, v, turn] of [[0.5, 0, 0], [0.5, 1, 0.5]]) {
      for (const [face, side] of [['front', 0], ['back', 1]] as const) {
        const a = c.evaluate(face, u, v), b = c.evaluate('rim', turn, side);
        nearPoint(a.point, b.point, 1e-10, `${name} ${face}`);
        nearPoint(a.normal, b.normal, 1e-10, `${name} ${face}`);
      }
    }
  }
});

test('base and tip of a face chart are not pinched', () => {
  for (const name of ['leaf', 'rolled petal', 'needle leaf']) {
    const c = SHAPES[name]();
    for (const v of [0, 1]) {
      const p = c.evaluate('front', 0.5, v), sine = len(cross(unit(p.du), unit(p.dv)));
      assert.ok(len(p.du) > 1e-3 && len(p.dv) > 1, `${name}: du ${len(p.du)}, dv ${len(p.dv)}`);
      assert.ok(sine > 0.5, `${name}: du and dv line up at v = ${v}`);
    }
  }
});

test('a leaf keeps its length and width however it curls', () => {
  /** Length of a line on the middle surface, halfway between front and back. */
  const along = (c: Carrier, at: (t: number) => [number, number]) => {
    const middle = (t: number): Vec3 => mul(mad(c.evaluate('front', ...at(t)).point, c.evaluate('back', ...at(t)).point, 1), 0.5);
    let sum = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) sum += dist(middle(i / n), middle((i + 1) / n));
    return sum;
  };
  for (const turn of [0, 1, 2.2]) {
    const c = built(makeSheet({
      ...LEAF, bend: [[0, -20 * turn], [0.5, 90 * turn], [1, 220 * turn]], twist: 40 * turn, sway: 15 * turn, cup: 30 * turn, curl: { left: 50 * turn, right: -30 * turn },
    }));
    near(along(c, (t) => [0.5, t]), 60, 1e-4, `spine at ${turn}`);
    near(along(c, (t) => [t, 0.5]), 26, 1e-4, `middle width at ${turn}`);
    assert.deepEqual(c.charts[0].restSize, [26, 60]);
  }
});

test('a tube passes through its points at the asked radius', () => {
  const c = built(makeTube({ part: 't', points: [[0, 0, 0], [10, 0, 30], [0, 5, 60]], radius: [[0, 4], [1, 2]] }));
  let least = Infinity;
  for (let i = 0; i <= 2000; i++) {
    const a = c.evaluate('side', 0, i / 2000).point, b = c.evaluate('side', 0.5, i / 2000).point;
    least = Math.min(least, dist(mul(mad(a, b, 1), 0.5), [10, 0, 30]));
  }
  near(least, 0, 0.03, 'centreline to the middle point');
});

test('a bulk body has the size that was asked for', () => {
  const c = built(makeBulk({ part: 'b', spine: [[0, 0, 0], [0, 0, 40]], up: [1, 0, 0], sections: [{ at: 0.25, width: 20, height: 16 }, { at: 0.5, width: 30, height: 18 }] }));
  const p = c.evaluate('side', 0, 0.5).point, q = c.evaluate('side', 0.25, 0.5).point, r = c.evaluate('side', 0, 1 / 3).point;
  nearPoint(p, [15, 0, 20], 1e-9, 'half the width');
  nearPoint(q, [0, 9, 20], 1e-9, 'half the height');
  nearPoint(r, [10, 0, 10], 1e-9, 'the first section');
});

test('held is 1 at the root and falls smoothly to 0', () => {
  for (const name of ['stem', 'leaf']) {
    const c = SHAPES[name]();
    for (const chart of c.charts.filter((q) => q.id !== 'rim')) {
      let last = c.held(chart.id, 0.5, 0);
      assert.equal(last, 1);
      for (let i = 1; i <= 1000; i++) {
        const h = c.held(chart.id, 0.5, i / 1000);
        assert.ok(h <= last && last - h < 0.05, `${name} ${chart.id} at ${i / 1000}: ${last} to ${h}`);
        last = h;
      }
      assert.equal(last, 0);
    }
  }
  const pad = SHAPES['flower base']();
  assert.equal(pad.held('side', 0, 0), 0);
});
