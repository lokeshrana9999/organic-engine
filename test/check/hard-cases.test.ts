// Shapes that once fooled the checker, each beside the honest shape it is easily mistaken for.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, checkClip, checkInterval } from '../../src/check/index.ts';
import { NO_CHART } from '../../src/contract/types.ts';
import type { CheckReport, CheckSubject, Mesh, Vec3 } from '../../src/contract/types.ts';
import { cross, random, sub, unit } from '../support.ts';
import * as motion from './interval-fixtures.ts';
import { box, codes, contact, grid, item, map, subject, turned, type Piece } from './shapes.ts';

const show = (r: CheckReport): string => JSON.stringify([r.items.map((i) => [i.name, i.outcome, i.measured, i.issues]), r.contacts]);
const valid = (s: CheckSubject, what = ''): CheckReport => {
  const r = check(s);
  assert.equal(r.valid, true, `${what} ${show(r)}`);
  return r;
};
const fails = (s: CheckSubject, name: string, code: string, what = ''): CheckReport => {
  const r = check(s);
  assert.equal(item(r, name).outcome, 'fail', `${what} ${show(r)}`);
  assert.ok(codes(r, name).includes(code), `${what} ${show(r)}`);
  assert.equal(r.valid, false);
  return r;
};
const DEG = Math.PI / 180;

/** Closed sheet of n by k cells over [0, L] by [y0, y0 + W], `thick` high above its underside z(x). */
function leaf(name: string, L: number, W: number, y0: number, thick: number, n: number, k: number, z: (x: number) => number): Piece {
  const points: Vec3[] = [], triangles: [number, number, number][] = [];
  const at = (side: number, j: number, i: number): number => (side * (k + 1) + j) * (n + 1) + i;
  const quad = (p: number, q: number, r: number, s: number): void => { triangles.push([p, q, r], [p, r, s]); };
  for (const side of [0, 1]) for (let j = 0; j <= k; j++) for (let i = 0; i <= n; i++) points.push([(i * L) / n, y0 + (j * W) / k, z((i * L) / n) + side * thick]);
  for (let j = 0; j < k; j++) for (let i = 0; i < n; i++) {
    quad(at(1, j, i), at(1, j, i + 1), at(1, j + 1, i + 1), at(1, j + 1, i));
    quad(at(0, j, i), at(0, j + 1, i), at(0, j + 1, i + 1), at(0, j, i + 1));
  }
  for (let i = 0; i < n; i++) {
    quad(at(0, 0, i), at(0, 0, i + 1), at(1, 0, i + 1), at(1, 0, i));
    quad(at(0, k, i + 1), at(0, k, i), at(1, k, i), at(1, k, i + 1));
  }
  for (let j = 0; j < k; j++) {
    quad(at(0, j + 1, 0), at(0, j, 0), at(1, j, 0), at(1, j + 1, 0));
    quad(at(0, j, n), at(0, j + 1, n), at(1, j + 1, n), at(1, j, n));
  }
  return { name, points, triangles };
}

// ---------------------------------------------------------------- contact

test('a thin leaf that rests and then dives through is not resting', () => {
  // Nothing of a leaf this thin is ever deeper than half its thickness, which is under the mark.
  for (const thick of [0.03, 0.038]) for (const share of [0.05, 0.1, 0.2]) for (const [W, y0] of [[6, 0], [4, 1.03]]) {
    const pair = (drop: number) => subject([
      leaf('low', 23, 6, 0, thick, 23, 6, () => -thick),
      leaf('up', 20, W, y0, thick, 40, 5, (x) => -0.001 - drop * Math.max(0, (x - 20 * (1 - share)) / (20 * share))),
    ], contact('low', 'up'));
    const what = `${thick} mm, ${share} of the length`;
    assert.equal(valid(pair(0), what).contacts[0].state, 'resting');
    fails(pair(0.4), 'penetration', 'same-side-contact', what);
  }
});

test('open sheets that cross along a row of vertices are not resting', () => {
  const flat = grid('a', 6, 6, (i, j) => [i - 3, j - 3, 0]);
  const upright = (z0: number) => grid('b', 6, 6, (i, j) => [i - 2.8, 0.3, z0 + j / 3]);
  // From z = -1 to 1, one row of its vertices lies in the flat sheet exactly.
  for (const z0 of [-1, -0.9]) {
    const r = check(subject([flat, upright(z0)], contact('a', 'b')));
    assert.equal(r.valid, false, show(r));
    assert.notEqual(r.contacts[0].state, 'resting');
  }
  // Lying flat on something and facing it is still fine.
  const slab = box('b', [-5, -5, -2], [5, 5, 0]), facing = grid('a', 6, 6, (i, j) => [(i - 3) * 0.7, (3 - j) * 0.71, 0]);
  assert.equal(valid(subject([slab, facing], contact('a', 'b'))).contacts[0].state, 'resting');
});

/** A 12-sided thorn 10 mm long, point down, `depth` into the ground, leaning by `lean` radians. */
const thorn = (half: number, depth: number, lean: number): Piece => {
  const r = 10 * Math.tan(half * DEG), points: Vec3[] = [[0, 0, 0], [0, 0, 10]], triangles: [number, number, number][] = [];
  for (let i = 0; i < 12; i++) {
    points.push([r * Math.cos(30 * i * DEG), r * Math.sin(30 * i * DEG), 10]);
    triangles.push([0, 2 + ((i + 1) % 12), 2 + i], [1, 2 + i, 2 + ((i + 1) % 12)]);
  }
  const c = Math.cos(lean), s = Math.sin(lean);
  return map({ name: 'thorn', points, triangles }, ([x, y, z]) => [x * c + z * s + 0.113, y + 0.071, z * c - x * s - depth]);
};

test('a thorn may stand on its tip, but not go through a leaf', () => {
  const slab = box('ground', [-5, -5, -2], [5, 5, 0]);
  for (const half of [1, 3, 5, 7, 20]) for (const lean of [0, 0.05, 0.3]) {
    const s = (depth: number) => subject([slab, thorn(half, depth, lean)], contact('ground', 'thorn')), what = `${half} degrees, leaning ${lean}`;
    for (const depth of [0.005, 0.015]) assert.equal(valid(s(depth), what).contacts[0].state, 'resting');
    fails(s(0.03), 'penetration', 'penetration', what);
  }
  const thin = map(leaf('ground', 8, 8, -4, 0.03, 8, 8, () => -0.03), ([x, y, z]) => [x - 4, y, z]);
  assert.equal(check(subject([thin, thorn(5, 0.01, 0.02)], contact('ground', 'thorn'))).contacts[0].state, 'resting');
  fails(subject([thin, thorn(5, 0.05, 0.02)], contact('ground', 'thorn')), 'penetration', 'same-side-contact');
});

test('random thin sheets: lying on each other rests, going through does not', () => {
  for (let seed = 1; seed <= 90; seed++) {
    const next = random(seed), p = (a: number, b: number): number => a + (b - a) * next(), whole = (a: number, b: number): number => Math.floor(p(a, b + 1));
    const kind = ['rest', 'dive', 'blade', 'edge'][seed % 4], thick = [p(0.012, 0.08), p(0.012, 0.08)], sink = p(0, Math.min(0.02, thick[0] / 2, thick[1] / 2) * 0.95);
    const yaw = p(-1.5, 1.5), c = Math.cos(yaw), s = Math.sin(yaw), dx = p(-1, 1), dy = p(-1, 1), tilt = p(-1.2, 1.2);
    const turn = ([x, y, z]: Vec3): Vec3 => [x * c - y * s + dx, x * s + y * c + dy, z];
    const low = map(leaf('low', 24, 14, -7, thick[0], whole(10, 30), whole(4, 14), () => -thick[0]), ([x, y, z]) => [x - 12, y, z]);
    const L = p(6, 16), W = p(2, 8), n = whole(8, 30), k = whole(3, 12), from = (L / 2) * p(0, 0.8), drop = p(0.15, 2), up0 = p(0.05, 2);
    const blade = (y0: number) => leaf('up', L, 3, y0, thick[1], n, k, () => -thick[1] / 2);
    const up = kind === 'edge' ? map(blade(-sink), ([x, y, z]) => turn([x - L / 2, -z, y]))
      : kind === 'blade' ? map(blade(-up0), ([x, y, z]) => turn([x - L / 2, y * Math.sin(tilt) - z * Math.cos(tilt), y * Math.cos(tilt) + z * Math.sin(tilt) - 0.02]))
      : map(leaf('up', L, W, -W / 2, thick[1], n, k, (x) => (kind === 'dive' ? -drop * Math.max(0, (x - L / 2 - from) / (L / 2 - from)) : 0) - sink), ([x, y, z]) => turn([x - L / 2, y, z]));
    const r = check(subject([low, up], contact('low', 'up')));
    assert.equal(r.contacts[0].state, kind === 'rest' || kind === 'edge' ? 'resting' : 'fault', `seed ${seed}, ${kind}: ${show(r)}`);
  }
});

// ---------------------------------------------------------------- shape of one part

test('a body with practically no thickness is not a body', () => {
  const tetra = (h: number): Piece => ({ name: 't', points: [[0, 0, 0], [10, 0, 0], [3, 8, 0], [4, 3, h]], triangles: [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]] });
  for (const h of [1e-12, 1e-8, 1e-6]) for (const p of [tetra(h), turned('t', [[5, 0], [4.9, h]], 12, true, true)]) assert.equal(check(subject([p])).valid, false, `${h} mm`);
  valid(subject([tetra(0.01)]));
});

/** A closed sheet folded into straight pleats that meet at `deg` degrees, with `cells` rows of triangles to a wall. */
const pleats = (deg: number, cells: number): Piece => {
  const half = (deg * DEG) / 2, wide = Math.sin(half) * 3, high = Math.cos(half) * 3;
  const z = (x: number): number => { const q = x / wide, k = Math.floor(q + 1e-9), f = q - k; return (k % 2 ? 1 - f : f) * high; };
  return leaf('leaf', 8 * wide, 8, 0, 0.1 / Math.sin(half), 8 * cells, 4, z);
};
/** A rod with straight ribs, pointed outside and inside. */
const ribbed = (ribs: number, outer: number, inner: number): Piece => {
  const n = 2 * ribs, points: Vec3[] = [], triangles: [number, number, number][] = [];
  for (let k = 0; k <= 5; k++) for (let i = 0; i < n; i++) { const a = (Math.PI * i) / ribs, r = i % 2 ? inner : outer; points.push([r * Math.cos(a), r * Math.sin(a), 3 * k]); }
  for (let k = 0; k < 5; k++) for (let i = 0; i < n; i++) { const a = k * n + i, b = k * n + ((i + 1) % n); triangles.push([a, b, b + n], [a, b + n, a + n]); }
  points.push([0, 0, 0], [0, 0, 15]);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; triangles.push([j, i, 6 * n], [5 * n + i, 5 * n + j, 6 * n + 1]); }
  return { name: 'rod', points, triangles };
};

test('sharp pleats and ribs are shape, not folds, at any density', () => {
  for (const deg of [80, 65, 55, 40, 20, 10]) for (const cells of [1, 2, 4]) valid(subject([pleats(deg, cells)]), `${deg} degrees, ${cells} cells`);
  for (const [ribs, outer, inner] of [[5, 5, 2], [8, 5, 2], [12, 5, 2], [16, 5, 3], [24, 5, 2]]) valid(subject([ribbed(ribs, outer, inner)]), `${ribs} ribs`);
});

// ---------------------------------------------------------------- addresses

test('a small part whose addresses are all wrong is not hidden by a large good one', () => {
  // Big: 20 by 20 mm. Small: 1 by 1 mm, a four hundredth of the area.
  const s = subject([grid('big', 10, 10, (i, j) => [2 * i, 2 * j, 0]), grid('small', 4, 4, (i, j) => [30 + i / 4, j / 4, 0])]);
  const P = s.mesh.positions, uv = s.mesh.uv.map((_, i) => { const v = i >> 1; return i % 2 ? P[3 * v + 1] / (s.mesh.vertexPart[v] ? 1 : 20) : (P[3 * v] - (s.mesh.vertexPart[v] ? 30 : 0)) / (s.mesh.vertexPart[v] ? 1 : 20); });
  const right = (part: string, u: number, v: number): Vec3 => (part === 'big' ? [20 * u, 20 * v, 0] : [30 + u, v, 0]);
  const good: CheckSubject = { ...s, mesh: { ...s.mesh, uv }, resolve: (part, _c, u, v) => right(part, u, v) };
  valid(good);
  const wrong: [string, CheckSubject][] = [
    ['another pose', { ...good, resolve: (part, _c, u, v) => (part === 'small' ? [30 + u, v, 5] : right(part, u, v)) }],
    ['nowhere', { ...good, resolve: (part, _c, u, v) => (part === 'small' ? undefined : right(part, u, v)) }],
    ['all the same', { ...good, mesh: { ...good.mesh, uv: uv.map((x, i) => (s.mesh.vertexPart[i >> 1] ? 0.5 : x)) } }],
  ];
  for (const [what, bad] of wrong) assert.deepEqual(item(fails(bad, 'address', 'address-lost', what), 'address').issues[0].parts, ['small']);
});

// ---------------------------------------------------------------- joins

type Surface = (turn: number, along: number) => Vec3;
interface Cut { sides: number; step: number; kink?: number; at?: number; steps?: number; over?: number; band?: number; radius?: number }
/**
 * A surface around a seam ring at along = 0, cut there into the parts a and b. Everything past `at` is
 * tipped by `kink` degrees about the ring's own tangent, all at once or in `steps` spread over a length.
 */
function cut(f: Surface, o: Cut): CheckSubject {
  const { sides, step, kink = 0, at = 0, steps = 1, over = 0, band, radius = 2 } = o, rows = 8;
  const places = Array.from({ length: steps }, (_, i) => at + (steps > 1 ? (over * i) / (steps - 1) : 0));
  const tip = (a: number, s: number, x: Vec3): Vec3 => {
    const q = f(a, s), t = unit(sub(f(a + 1e-5, s), f(a - 1e-5, s))), d = sub(x, q), w = cross(t, d), k = (kink * DEG) / steps, e = t[0] * d[0] + t[1] * d[1] + t[2] * d[2];
    return [0, 1, 2].map((i) => q[i] + d[i] * Math.cos(k) + w[i] * Math.sin(k) + t[i] * e * (1 - Math.cos(k))) as unknown as Vec3;
  };
  const point = (a: number, s: number): Vec3 => places.reduceRight((x, z) => (s > z + 1e-12 ? tip(a, z, x) : x), f(a, s));
  const all = [...new Set([...Array.from({ length: 2 * rows + 1 }, (_, i) => (i - rows) * step), ...places])].sort((x, y) => x - y);
  const key = (p: Vec3): string => p.map((x) => x.toFixed(9)).join();
  const piece = (name: string, along: number[]): Piece => {
    const blend = new Set(band === undefined ? [] : along.filter((s) => Math.abs(s) <= band + 1e-9).flatMap((s) => Array.from({ length: sides }, (_, i) => key(point(i / sides, s)))));
    return { ...grid(name, sides, along.length - 1, (i, j) => point((i % sides) / sides, along[j])), blend: (p) => blend.has(key(p)) };
  };
  return subject([piece('a', all.filter((s) => s <= 0)), piece('b', all.filter((s) => s >= 0))], { fused: [['a', 'b']], joins: [{ a: 'a', b: 'b', radius }] });
}
const TURN = 2 * Math.PI;
const tube: Surface = (a, s) => [2 * Math.cos(TURN * a), 2 * Math.sin(TURN * a), s];
/** A ring of radius R and tube radius r; with `slant` the seam runs askew. */
const ring = (R: number, r: number, slant = 0): Surface => (a, s) => {
  const g = s + slant * Math.sin(TURN * a), q = R + r * Math.cos(TURN * a);
  return [q * Math.cos(g), q * Math.sin(g), r * Math.sin(TURN * a)];
};
const crease = (r: CheckReport): number => item(r, 'join').measured.largestCreaseDeg;

test('a crease inside the blend is found, not only at its borders', () => {
  for (const sides of [12, 24]) for (const step of [0.25, 0.5]) {
    const s = (kink: number) => cut(tube, { sides, step, kink, at: 1, band: 1.8 });
    valid(s(0));
    valid(s(3));
    for (const kink of [12, 40]) {
      const r = fails(s(kink), 'join', 'join-crease', `${kink} degrees, ${sides} sides`);
      assert.ok(Math.abs(crease(r) - kink) < 1.2, `${kink}: ${crease(r)}`);
      assert.ok(Math.abs(item(r, 'join').issues[0].at![2] - 1) < 1e-9, 'it is where it was put');
    }
  }
});

test('a crease broken into steps too small to see is still a crease', () => {
  for (const over of [0.0001, 0.01]) for (const [kink, steps] of [[12, 3], [30, 7], [60, 13], [90, 19]]) for (const at of [0, 0.5]) {
    const r = fails(cut(tube, { sides: 24, step: 0.5, kink, at, steps, over, band: 1.8 }), 'join', 'join-crease', `${kink} over ${over} at ${at}`);
    assert.ok(Math.abs(crease(r) - kink) < 2, `${kink}: ${crease(r)}`);
  }
  // The same turn taken over a quarter of the radius is a fillet.
  valid(cut(tube, { sides: 24, step: 0.25, kink: 30, steps: 12, over: 0.5, band: 1.8 }));
});

test('smooth joins on saddles are smooth on coarse meshes too, and creased ones are not', () => {
  const shapes: [string, Surface, number][] = [['tight ring', ring(4, 2), 2], ['wide ring', ring(6, 2.5), 2.5], ['slanted seam', ring(6, 2.5, 0.3), 2.5]];
  for (const [name, f, radius] of shapes) for (const [sides, round] of [[12, 18], [16, 24], [24, 36]]) {
    const s = (kink: number) => cut(f, { sides, step: TURN / round, kink, radius });
    valid(s(0), `${name} ${sides}`);
    for (const kink of [8, -12]) fails(s(kink), 'join', 'join-crease', `${name} ${sides} ${kink}`);
  }
});

test('a mesh too coarse to tell a crease from curvature is unresolved', () => {
  // A waisted stem of 10 sides whose curvature changes sign within a few rows of 1.2 mm.
  const waist: Surface = (a, s) => { const r = 2 + 0.6 * Math.sin(s); return [r * Math.cos(TURN * a), r * Math.sin(TURN * a), s]; };
  const r = check(cut(waist, { sides: 10, step: 1.2, kink: 8 }));
  assert.equal(r.valid, false);
  assert.equal(item(r, 'join').outcome, 'unresolved', show(r));
  assert.deepEqual(codes(r, 'join'), ['join-unresolved']);
});

test('the declared radius of a join is held against its seam', () => {
  const s = (radius: number, band?: number) => cut(tube, { sides: 24, step: 0.5, radius, band });
  valid(s(2, 1.5));
  valid(s(0.5));
  for (const radius of [7, 1e6]) {
    const r = fails(s(radius, 3.5), 'join', 'bad-declaration');
    assert.ok(codes(r, 'join').includes('blend-too-wide'), show(r));
  }
  // A tiny radius must not make the crease test blind.
  fails(cut(tube, { sides: 24, step: 0.5, kink: 12, radius: 1e-6 }), 'join', 'join-crease');
  const twice = (radius: number) => ({ ...s(2), joins: [{ a: 'a', b: 'b', radius: 2 }, { a: 'b', b: 'a', radius }] });
  valid(twice(2));
  fails(twice(1.5), 'join', 'bad-declaration');
});

// ---------------------------------------------------------------- motion

const bump = (h: number) => motion.box('low', [-1, -1, -1], [1, 1, h], [4, 4, 1]);
const over = (thick: number) => motion.box('up', [-8, -2, 0], [-2, 2, thick], [6, 4, 1]);
const C = [{ a: 'low', b: 'up' }];
const slide = (low: motion.Shape, up: motion.Shape, move: motion.Move) => [motion.subject([low, up], C), motion.subject([low, up], C, { up: move })] as const;
/** The still check at evenly spaced instants of a motion. */
const stillFault = ([a, b]: readonly [CheckSubject, CheckSubject], n: number): number | undefined => {
  for (let i = 0; i <= n; i++) {
    const u = i / n, mesh: Mesh = { ...a.mesh, positions: a.mesh.positions.map((x, k) => x + u * (b.mesh.positions[k] - x)) };
    if (check({ ...a, mesh }).contacts.some((c) => c.state === 'fault')) return u;
  }
  return undefined;
};

test('a sheet that something pokes through on the way is not certified', () => {
  for (const [thick, h] of [[0.015, 0.013], [0.015, 0.012], [0.01, 0.009]]) {
    const pair = slide(bump(h), over(thick), motion.shift([10, 0, 0]));
    assert.notEqual(stillFault(pair, 16), undefined, 'the still check sees it');
    assert.equal(checkInterval(...pair).outcome, 'fail', `${thick} over ${h}`);
  }
  assert.equal(checkInterval(...slide(bump(0.013), over(0.05), motion.shift([10, 0, 0]))).outcome, 'pass', 'a sheet thick enough');
});

test('random sliding contacts: no pass where the still check finds a fault', () => {
  const counts: Record<string, number> = {};
  for (let seed = 1; seed <= 80; seed++) {
    const next = random(seed), p = (a: number, b: number): number => a + (b - a) * next();
    const thick = seed % 3 ? p(0.006, 0.06) : p(0.1, 1), sink = p(-0.01, 0.024), x = p(-5, 0);
    const low = seed % 2 ? motion.box('low', [-12, -4, -1], [12, 4, 0], [12, 4, 1]) : bump(0);
    const up = motion.box('up', [x - p(0.1, 3), -p(0.1, 2), -sink], [x + p(0.1, 3), p(0.1, 2), thick - sink], [3, 2, 1]);
    const move = seed % 5 < 2 ? motion.turnZ(p(-1, 1), [p(-2, 2), 0, 0]) : motion.shift([p(-6, 9), p(-2, 2), seed % 5 === 2 ? p(-0.02, 0.02) : 0]);
    const pair = slide(low, up, move), r = checkInterval(...pair);
    counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
    if (r.outcome === 'pass') assert.equal(stillFault(pair, 12), undefined, `seed ${seed}`);
  }
  assert.ok(counts.pass > 20 && counts.fail > 5, JSON.stringify(counts));
});

test('the motion check answers on any input', () => {
  const cube = motion.box('cube', [0, 0, 0], [1, 1, 1]), good = motion.subject([cube]);
  const mesh = (edit: Partial<Record<keyof Mesh, unknown>>): CheckSubject => ({ ...good, mesh: { ...good.mesh, ...edit } as Mesh });
  const holed = mesh({ indices: good.mesh.indices.slice(3), trianglePart: good.mesh.trianglePart.slice(1) });
  const broken: [string, unknown][] = [
    ['nothing', undefined], ['null', null], ['no mesh', { contacts: [], joins: [] }], ['no contacts', { mesh: good.mesh, joins: [] }],
    ['an empty contact', { ...good, contacts: [null] }], ['no point ids', mesh({ pointId: undefined })], ['centimetres', mesh({ units: 'cm' })],
    ['far away', mesh({ positions: good.mesh.positions.map((x) => x * 1e9) })], ['very far away', mesh({ positions: good.mesh.positions.map((x) => x * 1e30) })],
    ['a join to nothing', { ...good, joins: [{ a: 'cube', b: 'ghost', radius: 1 }] }], ['a hole', holed],
  ];
  for (const [what, s] of broken) {
    const r = checkInterval(s as CheckSubject, s as CheckSubject);
    assert.ok(r.outcome === 'fail' || r.outcome === 'unresolved', `${what}: ${JSON.stringify(r)}`);
    assert.ok(r.issues.length > 0 && r.issues.every((i) => i.code !== 'internal-error'), `${what}: ${JSON.stringify(r)}`);
    assert.equal(check(s as CheckSubject).valid, false, what);
  }
  for (const frames of [undefined, null, [], [null, null], [{ time: 0 }, { time: 1 }]]) assert.notEqual(checkClip(frames as never).item.outcome, 'pass');
});

test('the limits of the motion check cannot be switched off by accident', () => {
  const shapes = [motion.box('low', [0, 0, 0], [1, 1, 1], [8, 8, 8]), motion.box('up', [0, 0, 2], [1, 1, 3], [8, 8, 8])];
  const pair = [motion.subject(shapes), motion.subject(shapes, [], { up: motion.shift([0, 0, 1]) })] as const;
  assert.equal(checkInterval(...pair).outcome, 'pass');
  assert.deepEqual(checkInterval(...pair, { maxMs: undefined, maxPieces: undefined }), checkInterval(...pair), 'undefined means the usual limits');
  for (const options of [{ maxMs: NaN }, { maxPieces: NaN }, { maxPieces: -1 }, { maxMs: '5' as unknown as number }]) {
    const r = checkInterval(...pair, options);
    assert.deepEqual([r.outcome, r.issues[0].code], ['unresolved', 'bad-options']);
    assert.equal(checkClip([{ time: 0, subject: pair[0] }, { time: 1, subject: pair[1] }], options).item.outcome, 'unresolved');
  }
  // An answer that depends on the machine says so.
  assert.equal(checkInterval(...pair, { maxMs: 0 }).issues[0].code, 'out-of-time');
  assert.equal(checkInterval(...pair, { maxPieces: 5 }).issues[0].code, 'out-of-work');
});

test('blended surface is told by its missing chart', () => {
  const s = cut(tube, { sides: 12, step: 0.5, band: 1 });
  assert.ok(s.mesh.vertexChart.includes(NO_CHART) && s.mesh.vertexChart.includes(0), 'the band above is really there');
});
