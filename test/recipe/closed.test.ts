// Surfaces and tubes that close on themselves, and surfaces that branch (#51, fixture F02).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { CheckSubject, Mesh, Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { Route } from '../../src/math/curve.ts';
import { roundSlopes, hermite } from '../../src/math/interpolate.ts';
import { dist, dot } from '../../src/math/vec.ts';
import { buildRecipe, emptyRecipe, needsOf, type Built, type Recipe } from '../../src/recipe/index.ts';
import { turnTriangle, triangleAt } from '../kit/damage.ts';
import { expectFault, withDamage } from '../kit/outcome.ts';

type Spec = Record<string, any>;
const recipeOf = (parts: Record<string, Spec>, detail: object = { vertices: 3000 }): Recipe => applyOps(emptyRecipe(), [...Object.entries(parts).map(([part, spec]) => ({ op: 'add', part, spec })), ...Object.entries(detail).map(([k, value]) => ({ op: 'set', path: `detail.${k}`, value }))] as Op[]);
const sound = (parts: Record<string, Spec>, detail?: object): Built => {
  const { ok, issues } = buildRecipe(recipeOf(parts, detail));
  assert.ok(ok, JSON.stringify(issues));
  const r = check(ok.subject);
  assert.ok(r.valid, JSON.stringify(r.items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped').map((i) => i.issues.slice(0, 2))));
  return ok;
};
const codes = (parts: Record<string, Spec>): string[] => { const { ok, issues } = buildRecipe(recipeOf(parts)); assert.equal(ok, undefined); return issues.map((i) => i.code); };
const volume = (m: Mesh): number => { let six = 0; for (let i = 0; i < m.indices.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => m.positions.subarray(3 * m.indices[i + k], 3 * m.indices[i + k] + 3)); six += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } return six / 6; };

const round = (degrees: number, z: number, r = 20): Vec3 => [r * Math.cos((degrees * Math.PI) / 180), r * Math.sin((degrees * Math.PI) / 180), z];
const hoop = (point: string, z: number, r = 20): object => ({ from: point, to: point, through: Array.from({ length: 7 }, (_, i) => round(45 * (i + 1), z, r)) });
const arc = (from: string, to: string, a: number, b: number, z: number): object => ({ from, to, through: [0.25, 0.5, 0.75].map((k) => round(a + (b - a) * k, z)) });
const sleeve = (join = 'smooth'): Spec => ({ type: 'patches', thickness: 2, points: { a: round(0, 0), b: round(0, 60) }, curves: { low: hoop('a', 0), top: hoop('b', 60), seam: { from: 'a', to: 'b', join } }, patches: { wall: { sides: ['low', 'seam', '-top', '-seam'] } } });

/** A pair of trousers: one opening at the waist and one at each leg, four patches meeting at the crotch. */
const trousers = ((): Spec => {
  const at = (cx: number, z: number, rx: number, ry: number, deg: number): Vec3 => { const [x, y] = round(deg, 0, 1); return [cx + rx * x, ry * y, z]; };
  const bow = (from: string, to: string, cx: number, z: number, rx: number, ry: number, a: number, b: number): object => ({ from, to, through: [0.25, 0.5, 0.75].map((k) => at(cx, z, rx, ry, a + (b - a) * k)) });
  const points: Spec = { c: [0, 0, 42], wr: at(0, 90, 26, 16, 0), wl: at(0, 90, 26, 16, 180), wf: at(0, 90, 26, 16, 270), wb: at(0, 90, 26, 16, 90) }, curves: Spec = {}, patches: Spec = {};
  for (const [k, cx, out, inner, s] of [['r', 20, 0, 180, 1], ['l', -20, 180, 0, -1]] as const) {
    Object.assign(points, { [`${k}o`]: at(cx, 0, 11, 11, out), [`${k}i`]: at(cx, 0, 11, 11, inner), [`${k}f`]: at(cx, 0, 11, 11, 270), [`${k}b`]: at(cx, 0, 11, 11, 90) });
    for (const [f, d, y] of [['f', 270, -1], ['b', 90, 1]] as const) {
      const turn = f === 'f' ? 360 : 0, o = k === 'r' ? turn : 180, n = k === 'r' ? 180 : turn;
      Object.assign(curves, { [`w${k}${f}`]: bow(`w${f}`, `w${k}`, 0, 90, 26, 16, d, o), [`${k}${f}o`]: bow(`${k}${f}`, `${k}o`, cx, 0, 11, 11, d, o), [`${k}${f}i`]: bow(`${k}${f}`, `${k}i`, cx, 0, 11, 11, d, n), [`d${k}${f}`]: { from: `w${f}`, to: `${k}${f}`, through: [[s * 13, y * 15, 50]] } });
      Object.assign(patches, { [`out${k}${f}`]: { sides: [`w${k}${f}`, `out${k}`, `-${k}${f}o`, `-d${k}${f}`] }, [`in${k}${f}`]: { sides: [`m${f}`, `in${k}`, `-${k}${f}i`, `-d${k}${f}`] } });
    }
    Object.assign(curves, { [`out${k}`]: { from: `w${k}`, to: `${k}o` }, [`in${k}`]: { from: 'c', to: `${k}i`, through: [[s * 7, 0, 28]], start: [s, 0, 0] } });
  }
  for (const [f, y] of [['f', -1], ['b', 1]] as const) curves[`m${f}`] = { from: `w${f}`, to: 'c', through: [[0, y * 14, 62]], end: [0, -y, 0] };
  return { type: 'patches', thickness: 2, points, curves, patches };
})();
/** Patches all round one point. */
const star = (n: number): Spec => {
  const p = (r: number, a: number, h: number): Vec3 => round((360 * a) / n, h, r), points: Spec = { m: [0, 0, 12] }, curves: Spec = {}, patches: Spec = {};
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    Object.assign(points, { [`e${i}`]: p(30, i, 0), [`c${i}`]: p(36, i + 0.5, 0) });
    Object.assign(curves, { [`s${i}`]: { from: 'm', to: `e${i}`, through: [p(16, i, 9)] }, [`a${i}`]: { from: `e${i}`, to: `c${i}` }, [`b${i}`]: { from: `c${i}`, to: `e${j}` } });
    patches[`q${i}`] = { sides: [`s${i}`, `a${i}`, `b${i}`, `-s${j}`] };
  }
  return { type: 'patches', thickness: 2, points, curves, patches };
};

const hoopThrough = (r: number, n = 8, rise: (a: number) => number = () => 0): Vec3[] => Array.from({ length: n }, (_, i) => { const [x, y] = round((360 * i) / n, 0, r); return [x, y, rise((2 * Math.PI * i) / n)]; });
const ring = (radius: unknown, more: object = {}): Spec => ({ type: 'tube', points: hoopThrough(30), closed: true, radius, ...more });

// ---------------------------------------------------------------- patches

test('a cylinder of two patches with 5 and 8 divisions on the edges they share is valid', () => {
  const b = sound({ s: {
    type: 'patches', thickness: 2, points: { a: round(0, 0), b: round(0, 60), c: round(180, 0), d: round(180, 60) },
    curves: { l1: arc('a', 'c', 0, 180, 0), l2: arc('c', 'a', 180, 360, 0), t1: arc('b', 'd', 0, 180, 60), t2: arc('d', 'b', 180, 360, 60), ab: { from: 'a', to: 'b' }, cd: { from: 'c', to: 'd' } },
    patches: { x: { sides: ['l1', 'cd', '-t1', '-ab'], rows: 5 }, y: { sides: ['l2', 'ab', '-t2', '-cd'], rows: 8 } },
  } }, { edge: 8 }), { mesh: m } = b;
  // Fifths and eighths have only their ends in common, on both of the shared edges.
  for (const [chart, u] of [['x.front', 1], ['y.front', 0]] as const) {
    const on = [...m.pointId.keys()].filter((i) => m.parts[0].charts[m.vertexChart[i]]?.id === chart && Math.abs(m.uv[2 * i] - u) < 1e-12);
    assert.equal(new Set(on.map((i) => m.pointId[i])).size, 5 + 8);
  }
});

test('one patch closed on itself is a sleeve, smooth or creased along its seam, and as round as its hoops', () => {
  for (const join of ['smooth', 'crease']) {
    const b = sound({ s: sleeve(join) }), c = b.carriers.get('s')!, wrong = [0.1, 0.35, 0.6, 0.85].flatMap((u) => [0, 0.5, 1].map((v) => { const [x, y] = c.evaluate('wall.front', u, v).point; return Math.abs(Math.hypot(x, y) - 21); }));
    assert.ok(Math.max(...wrong) < 0.06, `${Math.max(...wrong)} mm`);
    // The seam is one line of points: u = 0 on one side of it and 1 on the other.
    const { mesh: m } = b, at = (u: number): Set<number> => new Set([...m.pointId.keys()].filter((i) => m.vertexChart[i] === 0 && m.uv[2 * i] === u).map((i) => m.pointId[i]));
    assert.deepEqual([...at(0)].sort(), [...at(1)].sort());
  }
});

test('three openings, and 3, 5 or 7 patches round one point with one normal there', () => {
  sound({ s: trousers }, { edge: 2.5 });
  for (const n of [3, 5, 7]) {
    const c = sound({ s: star(n) }).carriers.get('s')!, normals = Array.from({ length: n }, (_, i) => c.evaluate(`q${i}.front`, 0, 0).normal);
    for (const q of normals) assert.ok(dot(q, normals[0]) > 1 - 1e-9);
  }
});

test('a curve without a way round, a Moebius strip and sides that cannot close are refused', () => {
  const s = sleeve();
  assert.deepEqual(codes({ s: { ...s, curves: { ...s.curves, low: { from: 'a', to: 'a' } } } })[0], 'closed-curve');
  assert.deepEqual(codes({ s: { ...s, patches: { wall: { sides: ['seam', '-seam', 'low'] } } } })[0], 'closed-patch');
  const strip = { type: 'patches', thickness: 2, points: { a: round(0, 0), b: round(0, 60) }, curves: { low: { from: 'a', to: 'b', through: [round(120, 0), round(240, 60)] }, top: { from: 'b', to: 'a', through: [round(120, 60), round(240, 0)] }, seam: { from: 'a', to: 'b' } }, patches: { wall: { sides: ['low', '-seam', '-top', '-seam'] } } };
  assert.ok(codes({ s: strip }).includes('one-sided'));
});

const plain = ({ resolve: _, ...s }: CheckSubject): CheckSubject => s;
test('damage: a twin of the seam that moved, a seam that only touches, and a pinched corner are found', () => {
  const b = sound({ s: sleeve() }), s = plain(b.subject), { mesh: m } = s, v = [...m.pointId.keys()].find((i) => m.vertexChart[i] === 0 && m.uv[2 * i] === 1 && Math.abs(m.uv[2 * i + 1] - 0.5) < 0.05)!, at = [...m.positions.subarray(3 * v, 3 * v + 3)] as unknown as Vec3;
  const positions = m.positions.slice(), pointId = m.pointId.slice();
  positions[3 * v] += 0.2;
  expectFault({ ...s, mesh: { ...m, positions } }, { item: 'topology', code: 'split-point', near: { at, within: 5 }, before: s });
  pointId[v] = Math.max(...pointId) + 1;
  for (const [item, code] of [['topology', 'open-edge'], ['patches', 'edge-points-differ']]) expectFault({ ...s, mesh: { ...m, positions, pointId } }, { item, code, near: { at, within: 5 }, before: s });

  // The fan round a corner where five patches meet, with two points across from each other drawn into one.
  const five = plain(sound({ s: star(5) }).subject), f = five.mesh, middle = [...f.pointId.keys()].find((i) => f.uv[2 * i] === 0 && f.uv[2 * i + 1] === 0 && f.parts[0].charts[f.vertexChart[i]].id === 'q0.front')!, hub = f.pointId[middle], around = new Set<number>();
  for (let i = 0; i < f.indices.length; i += 3) { const t = [0, 1, 2].map((k) => f.pointId[f.indices[i + k]]); if (t.includes(hub)) for (const q of t) if (q !== hub) around.add(q); }
  const place = (q: number): Vec3 => [...f.positions.subarray(3 * f.pointId.indexOf(q), 3 * f.pointId.indexOf(q) + 3)] as unknown as Vec3, [one] = around, two = [...around].reduce((x, y) => (dist(place(y), place(one)) > dist(place(x), place(one)) ? y : x)), pinched = { ...f, positions: f.positions.slice(), pointId: f.pointId.slice() };
  f.pointId.forEach((q, i) => { if (q === two) { pinched.pointId[i] = one; pinched.positions.set(place(one), 3 * i); } });
  expectFault({ ...five, mesh: pinched }, { item: 'topology', code: 'non-manifold-edge', near: { at: place(hub), within: 5 }, before: five });
});

// ---------------------------------------------------------------- rings

test('a line that runs on into its start has one slope and one second derivative there', () => {
  for (const y of [[0, 3, 1], [0, 2, 5, 1], [4, 0, 1, 7, 2, 2, 5]]) {
    const x = y.map((_, i) => i + 0.3 * Math.sin(i)).concat(y.length + 0.4), rows = [...y, y[0]], f = hermite(x, rows, roundSlopes(x, rows)), a = f(0), b = f(x.at(-1)!);
    for (const k of [0, 1, 2]) assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${a} ${b}`);
  }
  // Out of one plane its frame comes back turned, and the section undoes that.
  const route = new Route(hoopThrough(30, 9, (a) => 12 * Math.sin(2 * a) + 5 * Math.cos(a)), undefined, undefined, true), [p, q] = [route.at(0), route.at(route.length)];
  assert.ok(dist(p.point, q.point) < 1e-9 && dot(p.tangent, q.tangent) > 1 - 1e-12 && dist(p.bend, q.bend) < 1e-9);
  assert.ok(Math.abs(Math.acos(dot(p.side, q.side)) - Math.abs(route.turned)) < 1e-6 && Math.abs(route.turned) > 1e-3);
});

test('a ring of round section is valid and has the volume of a torus', () => {
  const b = sound({ r: ring(5) }, { vertices: 20000 }), whole = 2 * Math.PI ** 2 * 30 * 25, got = volume(b.mesh);
  assert.ok(Math.abs(got / whole - 1) < 0.005, `${got} for ${whole}`);
  assert.deepEqual(needsOf(recipeOf({ r: ring(5) })), ['rings']);
});

test('rings out of a plane, knotted, turned and rounded are valid, and parts grow on them across the seam', () => {
  const knot = Array.from({ length: 18 }, (_, i): Vec3 => { const a = (2 * Math.PI * i) / 18, r = 20 + 8 * Math.cos(3 * a); return [r * Math.cos(2 * a), r * Math.sin(2 * a), 10 * Math.sin(3 * a)]; });
  sound({ r: ring(2, { points: knot, oval: 1.6 }) }, { edge: 0.8 });
  sound({ r: ring([[0, 4], [0.5, 6], [1, 4]], { points: hoopThrough(40, 8, (a) => 8 * Math.sin(2 * a)), oval: 0.6, turn: [[0, 0], [1, 360]] }) });
  sound({ r: ring(5, { section: 'rounded', oval: 1.5, roundness: 0.4 }) });
  for (const at of [0, 0.5, 1]) sound({ r: ring(5), b: { type: 'tube', on: { part: 'r', at, around: 0 }, angle: 90, radius: 2, length: 20 } });
});

test('patterns go round a ring a whole number of times, and what does not close is refused by name', () => {
  sound({ r: ring(5, { effects: { w: { do: 'displace', amount: 0.6, field: { make: 'waves', count: 12, direction: 0 } }, t: { do: 'relief', amount: 0.4, field: { make: 'rings', count: 12 } } } }) }, { vertices: 8000 });
  const not = (more: object, radius: unknown = 4): string => codes({ r: ring(radius, more) })[0];
  assert.equal(not({ effects: { w: { do: 'relief', amount: 0.4, field: { make: 'rings', count: 12.5 } } } }), 'ring-does-not-close');
  assert.equal(not({ effects: { w: { do: 'displace', amount: 0.4, field: { make: 'noise', spacing: 8 } } } }), 'ring-does-not-close');
  assert.equal(not({}, [[0, 4], [1, 5]]), 'ring-does-not-close');
  assert.equal(not({ turn: [[0, 0], [1, 90]] }), 'ring-does-not-close');
  assert.equal(not({ hollow: { wall: 1 } }), 'no-ends');
  assert.equal(not({ effects: { b: { do: 'bend', amount: 20 } } }), 'no-ends');
  assert.equal(not({ points: hoopThrough(30, 2) }), 'ring-too-short');
  assert.equal(not({ points: [...hoopThrough(30), [30, 0, 0]] }), 'same-place');
  assert.ok(codes({ r: ring(5), s: { type: 'strip', on: { part: 'r', at: 0.1 }, length: 40, width: [[0.5, 4]] } }).includes('cannot-rest-here'));
});

test('damage: a triangle of a ring turned over beside its seam is found, and one recipe gives one mesh', () => {
  const b = sound({ r: ring(5) }), t = triangleAt(b.mesh, 'r', [35, 0, 0], [1, 0, 0]), hurt = turnTriangle(b.mesh, t);
  expectFault(withDamage(b.subject, hurt), { item: 'topology', code: 'inconsistent-winding', near: { at: hurt.at, within: 6 }, before: b.subject });
  assert.deepEqual(sound({ r: ring(5) }).mesh.positions, b.mesh.positions);
});

test('the worked example is valid and names what it needs', () => {
  const r = applyOps(emptyRecipe(), EXAMPLES.sleeves.ops as unknown as Op[]), { ok, issues } = buildRecipe(r);
  assert.ok(ok && check(ok.subject).valid, JSON.stringify(issues));
  assert.deepEqual(needsOf(r), ['closed-patches', 'patches', 'rings']);
});
