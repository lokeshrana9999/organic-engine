import test from 'node:test';
import assert from 'node:assert/strict';
import { orient3d, orient2d, orient3dBig, toIntegerGrid, decompose, isDegenerate } from '../../src/inspect/predicates.js';

const lcg = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);

test('decompose is lossless, including subnormals', () => {
  for (const x of [1, -0.1, Math.PI, 5e-324, -(2 ** -1050), 1.7e308]) {
    const [m, e] = decompose(x);
    assert.equal(Number(m) * 2 ** Math.max(e, -1000) * 2 ** Math.min(e + 1000, 0), x);
  }
  assert.throws(() => decompose(NaN), RangeError);
});

test('orient3d sign convention and unit cases', () => {
  const a = [0, 0, 0], b = [1, 0, 0], c = [0, 1, 0];
  assert.equal(orient3d(a, b, c, [0, 0, 1]), 1);
  assert.equal(orient3d(a, b, c, [0, 0, -1]), -1);
  assert.equal(orient3d(a, b, c, [7, 3, 0]), 0);
  assert.equal(orient3d(a, b, c, [0.3, 0.3, 5e-324]), 1);
  assert.equal(orient3d(a, b, c, [0.3, 0.3, -1e-300]), -1);
});

test('orient3d equals the BigInt sign on near-degenerate random input', () => {
  const r = lcg(7);
  for (let i = 0; i < 20000; i++) {
    const p = () => [r(), r(), r()];
    const a = p(), b = p(), c = p(), u = r(), v = r();
    const d = [0, 1, 2].map((k) => a[k] + u * (b[k] - a[k]) + v * (c[k] - a[k]));
    if (i % 3 === 0) d[i % 9 % 3] += (r() - 0.5) * 1e-16;
    const g = toIntegerGrid([a, b, c, d]).points;
    const s = orient3d(a, b, c, d);
    assert.equal(s, orient3dBig(...g));
    assert.equal(orient3d(b, a, c, d), -s || 0);
  }
});

test('orient2d projection keeps ccw positive on every axis', () => {
  assert.equal(orient2d([0, 0, 0], [0, 1, 0], [0, 0, 1], 0), 1);
  assert.equal(orient2d([0, 0, 0], [0, 0, 1], [1, 0, 0], 1), 1);
  assert.equal(orient2d([0, 0, 0], [1, 0, 0], [0, 1, 0], 2), 1);
  assert.ok(isDegenerate([0, 0, 0], [1, 1, 1], [3, 3, 3]));
  assert.ok(!isDegenerate([0, 0, 0], [1, 1, 1], [3, 3, 3 + 1e-15]));
});
