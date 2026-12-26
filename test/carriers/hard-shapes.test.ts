// Shapes that once came out wrong, or were refused or accepted wrongly, and what must hold for them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeBulk, makeSheet, makeTube, type SheetSpec } from '../../src/carriers/index.ts';
import type { Carrier, Vec3 } from '../../src/contract/types.ts';
import { between, steady } from '../../src/math/interpolate.ts';
import { bestStrip, type Flat } from '../../src/mesh/strip.ts';
import { cross, dot, len, random, sub, unit } from '../support.ts';
import { built, corner, measure, normalAt } from './shapes.ts';

const angleDeg = (a: Vec3, b: Vec3): number => (Math.atan2(len(cross(a, b)), dot(a, b)) * 180) / Math.PI;
const LEVEL = { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] } as const;

/** v of the mesh lines at which a cap meets the body: every mesh has a full ring there. */
function joints(c: Carrier): number[] {
  const m = c.tessellate(3), rows = [...new Set([...m.uv].filter((_, i) => i % 2 === 1))].sort((a, b) => a - b);
  // Beside the joint the radius of curvature along v jumps from the cap's to the body's.
  return rows.slice(1, -1).filter((v) => Math.abs(c.evaluate('side', 0.1, v - 1e-9).curvature[0] - c.evaluate('side', 0.1, v + 1e-9).curvature[0]) > 1e-3);
}

test('a tapered tube has one normal, dv and curvature exactly where a cap meets the body', () => {
  for (const [from, to, length] of [[10, 2, 20], [6, 2, 30], [4, 1.5, 120], [3, 1, 100], [1, 5, 40]]) {
    const c = built(makeTube({ part: 't', points: [[0, 0, 0], [0, 0, length]], radius: [[0, from], [1, to]] })), at = joints(c);
    assert.equal(at.length, 2, `${from} to ${to}: joints at ${at}`);
    // On a straight cone the normal leans by the slope of the flank, joints included.
    const lean = -(to - from) / length / Math.hypot(1, (to - from) / length);
    for (const v of at) {
      const p = c.evaluate('side', 0.1, v);
      assert.ok(Math.abs(p.normal[2] - lean) < 1e-9, `${from} to ${to}: normal.z ${p.normal[2]}, the cone has ${lean}`);
      const beside = [v - 1e-9, v + 1e-9].map((x) => c.evaluate('side', 0.1, x));
      for (const q of beside) {
        assert.ok(angleDeg(p.normal, q.normal) < 1e-5);
        assert.ok(len(sub(p.dv, q.dv)) < 1e-5 * c.charts[0].restSize[1]);
      }
      // Curvature jumps here, and the joint itself must have the value of one of its two sides.
      assert.ok(beside.some((q) => Math.abs(p.curvature[0] - q.curvature[0]) + Math.abs(p.curvature[1] - q.curvature[1]) < 1e-6), `${from} to ${to}`);
    }
  }
});

test('no vertex normal of a random tapered tube leaves its neighbourhood', () => {
  const next = random(31), pick = (a: number, b: number) => a + (b - a) * next();
  for (let i = 0; i < 40; i++) {
    const c = built(makeTube({ part: 't', points: [[0, 0, 0], [pick(-6, 6), pick(-6, 6), 40], [pick(-9, 9), 0, 80]], radius: [[0, pick(1, 5)], [pick(0.2, 0.8), pick(1, 5)], [1, pick(1, 5)]] }));
    const m = c.tessellate(4);
    for (let k = 0; k < m.pointId.length; k++) {
      const u = m.uv[2 * k], v = m.uv[2 * k + 1], beside = c.evaluate('side', u, v < 0.5 ? v + 1e-9 : v - 1e-9);
      assert.ok(angleDeg(normalAt(m, k), beside.normal) < 1e-3, `tube ${i}, v = ${v}`);
    }
  }
});

test('the rest length of a leaf rim is the length halfway up it', () => {
  for (const spec of [
    { width: [[0.5, 20]], thickness: 0.5 }, { width: [[0.2, 10], [0.7, 34]], thickness: 1.2, bend: 70, cup: 40 }, { width: [[0.3, 14], [0.7, 22]], thickness: 0.8, twist: 60, curl: { left: 50, right: -30 } },
  ] as Partial<SheetSpec>[]) {
    const c = built(makeSheet({ part: 's', length: 50, base: LEVEL, ...spec } as SheetSpec)), rim = c.charts[c.charts.length - 1], n = 4000;
    let around = 0;
    for (let i = 0; i < n; i++) around += len(c.evaluate(rim.id, (i + 0.5) / n, 0.5).du) / n;
    assert.ok(Math.abs(rim.restSize[0] - around) < 1e-3 * around, `${JSON.stringify(spec)}: ${rim.restSize[0]} against ${around}`);
  }
});

test('a collar or flange much shorter than the edge is meshed finer only where it is, and at any edge', () => {
  const collar = built(makeTube({
    part: 't', points: [[0, 0, 0], [-6.43, 17.82, 50], [2.32, 13.18, 100]], radius: [[0, 9.356], [0.6015, 9.341], [0.60705, 21.897], [0.6101, 7.28], [1, 6.441]],
  }));
  const flange = built(makeTube({
    part: 'x', points: [[-12.85, 22.56, 12.82], [-22.87, 35.47, 13.28], [-29.64, 46.73, 15.55]],
    radius: [[0, 13.93], [0.24472, 12.27], [0.44938, 61.886], [0.45463, 12.415], [0.85175, 6.865], [0.96252, 5.388], [1, 20.209]],
  }));
  for (const [c, edges, most] of [[collar, [9.36, 3.74, 1.87], 12000], [flange, [20, 8], 80000]] as [Carrier, number[], number][]) {
    let coarser = 0;
    for (const edge of edges) {
      const m = c.tessellate(edge), count = m.indices.length / 3;
      assert.ok(count < most && count >= coarser, `edge ${edge}: ${count} triangles after ${coarser}`);
      assert.ok(measure(m).leastFacing > 0.19, `edge ${edge}`);
      coarser = count;
    }
  }
});

test('rest length along v is measured down the middle of the chart, also on a bent tube', () => {
  const c = built(makeTube({ part: 't', points: [[0, 0, 0], [20, 0, 20], [0, 0, 40]], radius: 4, up: [1, 0, 0] }));
  const along = (u: number): number => {
    let sum = 0;
    for (let i = 0; i < 4000; i++) sum += len(sub(c.evaluate('side', u, (i + 1) / 4000).point, c.evaluate('side', u, i / 4000).point));
    return sum;
  };
  assert.ok(Math.abs(c.charts[0].restSize[1] - along(0.5)) < 1e-3, `${c.charts[0].restSize[1]} against ${along(0.5)}`);
  assert.ok(Math.abs(along(0.25) - along(0.5)) > 5, 'the tube is bent enough to tell the two apart');
});

test('one tight bend is refused wherever it sits along a long stem', () => {
  for (const [length, jog, radius] of [[1000, 2, 2.5], [400, 0.5, 1]]) {
    const seen = [0.3, 0.42, 0.497, 0.5, 0.5031, 0.77].map((share) => {
      const z = length * share;
      const made = makeTube({ part: 's', points: [[0, 0, 0], [0, 0, z], [jog, 0, z + jog], [jog, 0, z + 2 * jog], [jog, 0, length]], radius });
      assert.equal(made.status, 'infeasible', `length ${length}, bend at ${share}`);
      assert.equal(made.issues[0].code, 'bend-too-tight');
      return made.issues[0].observed!;
    });
    assert.ok(Math.max(...seen) / Math.min(...seen) < 1.01, `the same bend measures the same: ${seen}`);
  }
  // The same jog with a stem thin enough for it is fine, and its mesh follows the bend.
  const c = built(makeTube({ part: 's', points: [[0, 0, 0], [0, 0, 500], [2, 0, 502], [2, 0, 504], [2, 0, 1000]], radius: 1 })), m = c.tessellate(20);
  const rings = [...m.positions].filter((_, i) => i % 3 === 2).filter((z) => z > 500 && z < 504);
  assert.ok(rings.length >= 8, 'mesh lines lie in the bend');
});

test('a profile never leaves the range of the two stations it is between', () => {
  const next = random(9);
  for (let n = 0; n < 200; n++) {
    const x = [0], y = [next() * 100 - 50];
    for (let k = 0; k < 2 + n % 5; k++) { x.push(x[k] + 0.001 + next()); y.push(n % 3 ? next() * 100 - 50 : y[k]+ next() * 20); }
    const fn = steady(x, y);
    for (const at of between(x, 40)) {
      const k = Math.max(0, x.findIndex((q) => q >= at) - 1), lo = Math.min(y[k], y[k + 1]), hi = Math.max(y[k], y[k + 1]);
      const [v] = fn(at);
      assert.ok(v >= lo - 1e-9 && v <= hi + 1e-9, `${v} at ${at} is outside ${lo} to ${hi}`);
    }
    // Continuous up to the second derivative, and the derivatives belong to the values.
    for (let k = 1; k + 1 < x.length; k++) {
      const h = 1e-7 * Math.min(x[k] - x[k - 1], x[k + 1] - x[k]), a = fn(x[k] - h), b = fn(x[k] + h), size = Math.abs(a[1]) + 100 / Math.min(x[k] - x[k - 1], x[k + 1] - x[k]);
      assert.ok(Math.abs(a[1] - b[1]) < 1e-4 * size && Math.abs(fn(x[k])[2]) < 1e-6);
    }
    const q = (x[0] + x[1]) / 3, e = 1e-6 * (x[1] - x[0]);
    assert.ok(Math.abs((fn(q + e)[0] - fn(q - e)[0]) / (2 * e) - fn(q)[1]) < 1e-3 * (1 + Math.abs(fn(q)[1])));
    assert.ok(Math.abs((fn(q + e)[1] - fn(q - e)[1]) / (2 * e) - fn(q)[2]) < 1e-3 * (1 + Math.abs(fn(q)[2])) + 1e-3 * Math.abs(fn(q)[1]) / (x[1] - x[0]));
  }
  // A straight run of stations stays straight.
  assert.ok(Math.abs(steady([0, 0.3, 1], [1, 1.6, 3])(0.7)[0] - 2.4) < 1e-12);
});

test('a leaf that is asked to be flat past its base is flat there', () => {
  const c = built(makeSheet({ part: 'l', length: 60, width: [[0.5, 20]], thickness: 0.3, base: LEVEL, cup: [[0, 40], [0.1, 40], [0.15, 0], [1, 0]] }));
  for (let i = 0; i <= 40; i++) for (const u of [0.05, 0.5, 0.9]) {
    const p = c.evaluate('front', u, 0.3 + (0.7 * i) / 40);
    if (p.point[0] > 0.15 * 60) assert.ok(angleDeg(p.normal, [0, 0, 1]) < 1e-6, `leans at ${p.point}`);
  }
  // Cupped at the base, towards the front only: nothing of the leaf goes behind its own plane.
  for (let i = 0; i <= 40; i++) for (const u of [0.05, 0.95]) assert.ok(c.evaluate('front', u, i / 40).point[2] > 0.1);
  // A turn that is asked for between 0.45 and 0.55 happens there and nowhere else.
  const bent = built(makeSheet({ part: 'l', length: 60, width: [[0.5, 20]], thickness: 0.1, base: LEVEL, bend: [[0, 0], [0.45, 0], [0.5, 300], [0.55, 0], [1, 0]] }));
  assert.ok(angleDeg(bent.evaluate('front', 0.5, 0.1).normal, [0, 0, 1]) < 1e-9);
  assert.ok(angleDeg(bent.evaluate('front', 0.5, 0.9).normal, bent.evaluate('front', 0.5, 0.7).normal) < 1e-9);
});

const pointed = (more: Partial<SheetSpec>): Carrier =>
  built(makeSheet({ part: 'leaf', length: 100, width: [[0.15, 60]], tipRadius: 0.02, baseRadius: 0.02, thickness: 0.4, base: LEVEL, ...more }));

test('a broad leaf with a needle-sharp base and tip meshes at every edge', () => {
  for (const wide of [20, 60, 100]) for (const radius of [0.02, 0.1]) {
    const c = pointed({ width: [[0.15, wide]], tipRadius: radius, baseRadius: radius });
    for (const edge of [10, 5, 3]) {
      const f = measure(c.tessellate(edge));
      assert.ok(f.openEdges === 0 && f.euler === 2 && f.leastFacing > 0.19 && f.thinnest > 1e-3, `width ${wide}, radius ${radius}, edge ${edge}: ${JSON.stringify(f)}`);
    }
  }
  const curled = pointed({ bend: [[0, -80], [0.4, 120], [1, 160]], cup: 50, twist: 60, curl: { left: 80 } });
  const f = measure(curled.tessellate(5));
  assert.ok(f.openEdges === 0 && f.leastFacing > 0.19, JSON.stringify(f));
});

test('the strip between two lines avoids triangles that are turned over', () => {
  // The outer line rounds a sharp tip and then sags; seen from the inner point furthest along, the
  // tip lies behind the sag. Going by the parameter alone would join the two.
  const outer: Flat[] = [[0, 0], [0.1, 0.05], [2, 0.6], [5, 2], [8, 6], [10, 11]], inner: Flat[] = [[3, 0], [7, 0.1], [11, 5]];
  const steps = bestStrip(inner, [0, 0.45, 1], outer, [0, 0.05, 0.1, 0.3, 0.6, 1]);
  assert.equal(steps.length, inner.length + outer.length - 2);
  assert.equal(steps.filter(Boolean).length, inner.length - 1);
  let j = 0, k = 0;
  for (const alongInner of steps) {
    const [a, b, c] = alongInner ? [inner[j], inner[++j], outer[k]] : [inner[j], outer[k + 1], outer[k++]];
    assert.ok((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0, `turned over at ${j}, ${k}`);
  }
});

test('input of the wrong kind is refused with a reason, never thrown', () => {
  const wrong = (x: unknown) => x as never;
  const spine: Vec3[] = [[0, 0, 0], [0, 0, 9]];
  for (const junk of [null, undefined, 5, 'x', []]) {
    for (const make of [makeTube, makeSheet, makeBulk]) {
      const made = make(wrong(junk));
      assert.equal(made.status, 'invalid-input');
      assert.ok(made.issues.some((i) => i.code === 'not-an-object'), JSON.stringify(made.issues));
    }
    if (junk === undefined) continue;
    const bulk = makeBulk({ part: 'b', spine, sections: [wrong(junk)] });
    assert.equal(bulk.status, 'invalid-input');
    assert.ok(bulk.issues.some((i) => i.code === 'not-an-object' && i.message.includes('sections[0]')), JSON.stringify(bulk.issues));
    assert.equal(makeTube({ part: 't', points: spine, radius: 1, hold: wrong(junk) }).status, 'invalid-input');
    assert.equal(makeSheet({ part: 's', length: 9, width: [[0.5, 3]], thickness: 0.2, base: wrong(junk) }).status, 'invalid-input');
  }
});

test('relief on a tapered tube puts every vertex on the exact offset surface', () => {
  const c = built(makeTube({ part: 't', points: [[0, 0, 0], [0, 0, 30]], radius: [[0, 6], [1, 2]] })), m = c.tessellate(1.5);
  for (let i = 0; i < m.pointId.length; i++) {
    const p = corner(m, i), r = Math.hypot(p[0], p[1]);
    if (p[2] < 0 || p[2] > 30 || r < 1) continue;
    const cone = unit([(p[0] / r) * 30, (p[1] / r) * 30, 4]);
    assert.ok(angleDeg(cone, normalAt(m, i)) < 1e-4, `vertex ${i} at z = ${p[2]}`);
  }
});

test('a shoulder or curl much shorter than the edge is meshed finer instead of refused', () => {
  // The leaf, the shoulder at 2 mm and the steps once threw mesh-folds.
  const shoulder = built(makeTube({ part: 't', points: [[0, 0, 0], [0, 0, 100]], radius: [[0, 5], [0.5, 5], [0.502, 20], [1, 20]] }));
  const steps = built(makeTube({ part: 't', points: [[0, 0, 0], [0, 0, 100]], radius: [[0, 32.7], [0.0433, 65.5], [0.3592, 37.7], [0.3613, 10.1], [1, 42.3]] }));
  const curled = built(makeSheet({
    part: 's', length: 27.621, width: [[0.174, 17.736], [0.46, 19.356], [0.792, 5.271]], thickness: 0.944, base: LEVEL,
    bend: [[0, 125.244], [0.128, -280.933], [0.534, -135.605], [0.937, 26.229], [1, -2.577]], twist: [[0, -160.781], [0.23, -19.275], [0.64, 141.402], [0.797, 124.529], [1, 199.177]],
    sway: [[0, 54.662], [0.251, -63.934], [0.461, 56.566], [0.909, -72.378], [1, -72.308]], cup: [[0, 76.359], [0.272, 8.335], [0.644, -2.869], [0.91, -47.9], [1, -61.56]],
    curl: { left: -87.676, right: 55.833 }, tipRadius: 0.444, baseRadius: 0.023,
  }));
  for (const [c, edge] of [[curled, 4], [curled, 3], [shoulder, 10], [shoulder, 5], [shoulder, 2], [shoulder, 1], [steps, 5]] as [Carrier, number][]) {
    const m = c.tessellate(edge);
    for (let t = 0; t < m.indices.length; t += 3) {
      const v = [0, 1, 2].map((k) => m.indices[t + k]), [a, b, d] = v.map((i) => corner(m, i)), n = unit(cross(sub(b, a), sub(d, a)));
      for (const i of v) assert.ok(dot(n, normalAt(m, i)) > 0, `edge ${edge}, triangle ${t / 3}`);
    }
  }
});
