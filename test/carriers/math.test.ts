// The curve and profile helpers the carriers stand on.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Vec3 } from '../../src/contract/types.ts';
import { Route } from '../../src/math/curve.ts';
import { monotone, smooth } from '../../src/math/interpolate.ts';
import { ArcTable, gaussLegendre } from '../../src/math/quadrature.ts';
import { TurningSpine } from '../../src/math/spine.ts';
import { cross, dist, dot, len, mul, sub } from '../../src/math/vec.ts';

test('Gauss-Legendre is exact for polynomials up to degree 2n - 1', () => {
  for (const n of [1, 4, 32]) {
    const { x, w } = gaussLegendre(n), degree = 2 * n - 1;
    assert.ok(Math.abs(x.reduce((s, t, i) => s + w[i] * t ** degree, 0) - 1 / (degree + 1)) < 1e-14);
  }
});

test('an arc table inverts its own integral', () => {
  const table = new ArcTable([0, 0.5, 1, 2], (t) => 1 + t);
  assert.ok(Math.abs(table.total - 4) < 1e-14);
  for (const t of [0, 0.1, 0.5, 1.3, 2]) assert.ok(Math.abs(table.invert(t + (t * t) / 2) - t) < 1e-14);
});

test('monotone profiles pass through their stations without overshoot', () => {
  const x = [0, 0.1, 0.5, 0.6, 1], y = [5, 4.9, 2, 1.9, 1];
  for (const ends of ['free', 'zero'] as const) {
    const f = monotone(x, y, ends);
    x.forEach((t, i) => assert.ok(Math.abs(f(t)[0] - y[i]) < 1e-14));
    for (let i = 0; i <= 1000; i++) assert.ok(f(i / 1000)[1] <= 1e-12, `rises at ${i / 1000}`);
    if (ends === 'zero') assert.deepEqual([f(0)[1], Math.abs(f(1)[1]) < 1e-12], [0, true]);
  }
  assert.ok(Math.abs(monotone([0, 1], [4, 1], 'free')(0.3)[1] + 3) < 1e-14, 'two stations make a straight taper');
});

test('smooth profiles have a continuous second derivative', () => {
  const f = smooth([0, 0.3, 0.7, 1], [1, 4, 2, 3]);
  for (const t of [0.3, 0.7]) assert.ok(Math.abs(f(t - 1e-9)[2] - f(t + 1e-9)[2]) < 1e-4);
  assert.ok(Math.abs(f(0)[2]) < 1e-12 && Math.abs(f(1)[2]) < 1e-12);
});

test('a route runs at unit speed with a frame that never spins', () => {
  const r = new Route([[0, 0, 0], [10, 4, 2], [12, 15, 9], [3, 20, 20]]), h = 1e-4;
  for (let i = 1; i < 60; i++) {
    const s = (r.length * i) / 60, p = r.at(s), a = r.at(s - h), b = r.at(s + h);
    const slope = (k: 'point' | 'tangent' | 'bend' | 'side'): Vec3 => mul(sub(b[k], a[k]), 1 / (2 * h));
    assert.ok(dist(slope('point'), p.tangent) < 1e-7);
    assert.ok(dist(slope('tangent'), p.bend) < 1e-7);
    assert.ok(dist(slope('bend'), p.bendRate) < 1e-6);
    assert.ok(Math.abs(dot(slope('side'), p.other)) < 1e-7, 'the frame spins');
    assert.ok(Math.abs(dot(p.side, p.tangent)) < 1e-14 && Math.abs(len(p.side) - 1) < 1e-14);
    assert.ok(dist(cross(p.tangent, p.side), p.other) < 1e-14);
  }
  const past = r.at(r.length + 5), end = r.at(r.length);
  assert.ok(Math.abs(dist(past.point, end.point) - 5) < 1e-12, 'goes on straight past the end');
  assert.ok(len(end.bend) < 1e-12, 'no curvature at the end');
});

test('a turning spine matches the circle and helix it should be', () => {
  const start = { P: [0, 0, 0], T: [1, 0, 0], B: [0, 1, 0], N: [0, 0, 1] } as const;
  const at = (k: number) => () => [k, 0, 0] as const;
  const ring = new TurningSpine(2 * Math.PI * 5, start, { bend: at(1 / 5), twist: at(0), sway: at(0) });
  assert.ok(len(ring.at(ring.length).P) < 1e-11, 'a full turn comes back');
  assert.ok(dist(ring.at(Math.PI * 5).P, [0, 0, 10]) < 1e-11, 'half a turn reaches across');
  // Varying rates: the fourth-order step must agree with one taken in far smaller pieces.
  const rates = {
    bend: (s: number) => [0.1 * Math.sin(s / 7), Math.cos(s / 7) / 70, 0] as const,
    twist: (s: number) => [0.02 * s, 0.02, 0] as const,
    sway: at(0.05),
  };
  const whole = new TurningSpine(20, start, rates).at(20);
  let P: Vec3 = start.P, T: Vec3 = start.T, B: Vec3 = start.B, N: Vec3 = start.N;
  const n = 200_000, h = 20 / n;
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) * h, k = rates.bend(s)[0], t = rates.twist(s)[0], g = 0.05;
    const turn = (x: Vec3, a: Vec3, p: number, b: Vec3, q: number, f: number): Vec3 =>
      [x[0] + f * (a[0] * p + b[0] * q), x[1] + f * (a[1] * p + b[1] * q), x[2] + f * (a[2] * p + b[2] * q)];
    const T1 = turn(T, N, k, B, g, h / 2), B1 = turn(B, N, t, T, -g, h / 2), N1 = turn(N, T, -k, B, -t, h / 2);
    P = turn(P, T1, 1, T1, 0, h);
    [T, B, N] = [turn(T, N1, k, B1, g, h), turn(B, N1, t, T1, -g, h), turn(N, T1, -k, B1, -t, h)];
  }
  assert.ok(dist(whole.P, P) < 1e-7 && dist(whole.T, T) < 1e-7 && dist(whole.N, N) < 1e-7);
});
