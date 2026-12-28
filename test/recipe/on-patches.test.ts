// Parts and places on the patches of a part: where they lie, what a cut and another name do to them, and what is refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PatchesCarrier } from '../../src/carriers/index.ts';
import { check } from '../../src/check/index.ts';
import { NO_CHART, type Carrier, type Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { dist } from '../../src/math/vec.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { buildRecipe, emptyRecipe, needsOf, planRecipe, type Built, type ClipSpec, type Recipe } from '../../src/recipe/index.ts';
import { deleteTriangle, triangleAt } from '../kit/damage.ts';
import { expectFault, withDamage } from '../kit/outcome.ts';

type Loose = Record<string, any>;
/** Four panels over a triangle, 60 mm high. */
const cushion = (join: 'smooth' | 'crease'): Loose => ({
  type: 'patches', points: { a: [-40, -25, 0], b: [40, -25, 0], c: [0, 45, 0], t: [0, 0, 60] },
  curves: Object.fromEntries(['ab', 'bc', 'ca', 'at', 'bt', 'ct'].map((n) => [n, { from: n[0], to: n[1], join }])),
  patches: { p: { sides: ['ab', 'bt', '-at'] }, q: { sides: ['bc', 'ct', '-bt'] }, r: { sides: ['ca', 'at', '-ct'] }, low: { sides: ['ab', 'bc', 'ca'] } },
});
/** A flat plate of two patches, 80 by 30 and 2 thick, that meet at x = 0. */
const plate: Loose = {
  type: 'patches', thickness: 2, points: { a: [0, 0, 0], b: [40, 0, 0], c: [40, 30, 0], d: [0, 30, 0], e: [-40, 0, 0], f: [-40, 30, 0] },
  curves: { mid: { from: 'a', to: 'd', join: 'smooth' }, ab: { from: 'a', to: 'b' }, bc: { from: 'b', to: 'c' }, cd: { from: 'c', to: 'd' }, ae: { from: 'a', to: 'e' }, ef: { from: 'e', to: 'f' }, fd: { from: 'f', to: 'd' } },
  patches: { right: { sides: ['ab', 'bc', 'cd', '-mid'] }, left: { sides: ['mid', '-fd', '-ef', '-ae'] } },
};
const start = (spec: Loose, ops: readonly Loose[], vertices = 4000): Recipe => applyOps(emptyRecipe(), [{ op: 'add', part: 'skin', spec }, ...ops, { op: 'set', path: 'detail.vertices', value: vertices }] as unknown as Op[]);
const edit = (r: Recipe, ...ops: Loose[]): Recipe => applyOps(r, ops as unknown as Op[]);
const tube = (on: Loose, more: Loose = {}): Loose => ({ op: 'add', part: 'stub', spec: { type: 'tube', radius: 4, length: 25, angle: 90, on: { part: 'skin', ...on }, ...more } });
const cut = (patch: string, by: string, at: number, into: [string, string], line: string): Loose => ({ op: 'split', part: 'skin', patch, by, at, into, line });
const made = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; };
const sound = (r: Recipe): Built => { const b = made(r), got = check(b.subject); assert.ok(got.valid, JSON.stringify(got.items.filter((i) => !['pass', 'skipped'].includes(i.outcome)).map((i) => i.issues[0]))); return b; };
const refused = (code: string, f: () => unknown): string => { let said = ''; assert.throws(f, (e: Loose) => { said = JSON.stringify(e.issues ?? e.issue ?? e.message); return said.includes(code); }); return said; };
const carrier = (r: Recipe, part: string): Carrier => { const { ok, issues } = planRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok.carriers.get(part)!; };
/** Places all over a part. */
const places = (c: Carrier): Vec3[] => c.charts.flatMap(({ id }) => [0.1, 0.5, 0.9].flatMap((u) => [0, 0.4, 1].map((v) => c.evaluate(id, u, v).point)));
/** The corners of a place on patches. */
const corners = (r: Recipe, name: string): Vec3[] => {
  const p = (r.places as Loose)[name], c = carrier(r, 'skin') as PatchesCarrier, piece = c.pieces.get(p.patch)!;
  return p.along.flatMap((at: number) => p.across.map((x: number) => { const at2 = c.addressIn(piece, at, x)!; return c.evaluate(c.chartOf(piece.patch, 'front'), at2[0], at2[1]).point; }));
};
const furthest = (a: readonly Vec3[], b: readonly Vec3[]): number => { assert.equal(a.length, b.length); return Math.max(...a.map((p, i) => dist(p, b[i]))); };

test('a tube and a place on a patch stay where they are through cuts, other names and a finer mesh', () => {
  const before = edit(start(cushion('smooth'), [tube({ patch: 'p', at: 0.55, across: 0.5 })]), { op: 'set', path: 'places', value: { spot: { part: 'skin', patch: 'p', along: [0.5, 0.6], across: [0.4, 0.8] } } });
  const once = edit(before, cut('p', 'along', 0.4, ['p1', 'p2'], 'l1')), twice = edit(once, cut('p2', 'across', 0.8, ['p3', 'p4'], 'l2'), { op: 'rename', part: 'skin', patch: 'p3', to: 'home' }, { op: 'set', path: 'detail.vertices', value: 9000 });
  assert.equal((once.parts.stub.on as Loose).patch, 'p2');
  assert.deepEqual([(twice.parts.stub.on as Loose).patch, (twice.places as Loose).spot.patch], ['home', 'home']);
  for (const now of [once, twice]) {
    assert.ok(furthest(places(carrier(before, 'stub')), places(carrier(now, 'stub'))) < 1e-5);
    assert.ok(furthest(corners(before, 'spot'), corners(now, 'spot')) < 1e-5);
  }
  assert.ok(needsOf(twice).includes('grown-on-patches'));
  sound(twice);
});

test('a cut changes nothing of the surface, and what lies on both halves keeps the whole', () => {
  const before = start(cushion('smooth'), []), whole = edit(before, { op: 'set', path: 'places', value: { wide: { part: 'skin', patch: 'p', along: [0.2, 0.7] } } }), after = edit(whole, cut('p', 'along', 0.5, ['p1', 'p2'], 'l1'));
  assert.deepEqual(made(after).subject.mesh.positions, made(before).subject.mesh.positions);
  assert.equal((after.places as Loose).wide.patch, 'p');
});

test('a tube on a closed line of a plate grows out of all of it', () => {
  const k = 12, b = 3, z = 4;
  sound(start({ type: 'patches', thickness: 2, points: { A: [-40, -30, 0], B: [40, -30, 0], C: [40, 30, 0], D: [-40, 30, 0], a: [-k, -k, z], b: [k, -k, z], c: [k, k, z], d: [-k, k, z] },
    curves: { AB: { from: 'A', to: 'B' }, BC: { from: 'B', to: 'C' }, CD: { from: 'C', to: 'D' }, DA: { from: 'D', to: 'A' }, s: { from: 'a', to: 'b', through: [[0, -k - b, z]] }, e: { from: 'b', to: 'c', through: [[k + b, 0, z]] }, n: { from: 'c', to: 'd', through: [[0, k + b, z]] }, w: { from: 'd', to: 'a', through: [[-k - b, 0, z]] }, Aa: { from: 'A', to: 'a' }, Bb: { from: 'B', to: 'b' }, Cc: { from: 'C', to: 'c' }, Dd: { from: 'D', to: 'd' } },
    patches: { mid: { sides: ['s', 'e', 'n', 'w'] }, S: { sides: ['AB', 'Bb', '-s', '-Aa'] }, E: { sides: ['BC', 'Cc', '-e', '-Bb'] }, N: { sides: ['CD', 'Dd', '-n', '-Cc'] }, W: { sides: ['DA', 'Aa', '-w', '-Dd'] } } }, [tube({ loop: ['s', 'e', 'n', 'w'], over: 1 }, { radius: 8 })]));
});

/** Eight patches round a sleeve with rounded corners, 40 long: 18 by 22 inside and 2 thick. */
const sleeve = (): Loose => {
  const [X, Y, R, H] = [10, 12, 6, 40], ring: [string, number, number][] = [['a', X, R - Y], ['b', X, Y - R], ['c', X - R, Y], ['d', R - X, Y], ['e', -X, Y - R], ['f', -X, R - Y], ['g', R - X, -Y], ['h', X - R, -Y]], middle: Loose = { b: [X - R, Y - R, 1], d: [R - X, Y - R, 3], f: [R - X, R - Y, 5], h: [X - R, R - Y, 7] };
  const points: Loose = {}, curves: Loose = {}, patches: Loose = {};
  ring.forEach(([n, x, y], i) => {
    const m = ring[(i + 1) % 8][0], c = middle[n];
    for (const [s, z] of [['0', 0], ['1', H]] as const) {
      points[n + s] = [x, y, z];
      curves[n + m + s] = { from: n + s, to: m + s, ...(c ? { through: [-0.5, 0, 0.5].map((t) => [c[0] + R * Math.cos(((c[2] + t) * Math.PI) / 4), c[1] + R * Math.sin(((c[2] + t) * Math.PI) / 4), z]) } : {}) };
    }
    curves[`${n}z`] = { from: `${n}0`, to: `${n}1`, join: 'smooth' };
    patches[n + m] = { sides: [`${n}${m}0`, `${m}z`, `-${n}${m}1`, `-${n}z`] };
  });
  return { type: 'patches', thickness: 2, points, curves, patches };
};

test('a flap follows the inside of a sleeve round its corners and reaches both side walls', () => {
  const share = 0.25, r = start(sleeve(), [
    cut('fg', 'along', 1 - share, ['fg1', 'fg2'], 'fgv'), cut('fg2', 'across', 0.5, ['fg3', 'fg4'], 'l1'), cut('gh', 'across', 0.5, ['gh1', 'gh2'], 'l2'), cut('ha', 'along', share, ['ha1', 'ha2'], 'hav'), cut('ha1', 'across', 0.5, ['ha3', 'ha4'], 'l3'),
    { op: 'add', part: 'flap', spec: { type: 'sheet', length: 14, angle: 90, thickness: 1.6, width: [[0.25, 12.4], [0.6, 16.1], [0.94, 16.1]], tipRadius: 1, on: { part: 'skin', face: 'back', curve: ['l1', 'l2', 'l3'] } } },
  ]), { mesh } = sound(r).subject, flap = mesh.parts.findIndex((p) => p.name === 'flap'), wall = carrier(r, 'skin'), own = [...mesh.vertexPart.keys()].filter((i) => mesh.vertexPart[i] === flap).map((i): Vec3 => [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]]).filter((p) => p[1] > -6 && Math.abs(p[0]) > 8);
  for (const [side, chart] of [[1, 'ab.back'], [-1, 'ef.back']] as const) {
    const there = Array.from({ length: 41 * 41 }, (_, i) => wall.evaluate(chart, (i % 41) / 40, 0.4 + (0.2 * Math.floor(i / 41)) / 40).point), gap = own.filter((p) => side * p[0] > 0).reduce((m, p) => there.reduce((n, q) => Math.min(n, dist(p, q)), m), Infinity);
    assert.ok(gap < 0.4, `${chart} ${gap}`);
  }
});

/** A tab of 16 by 1.2 mm across the line x = 16 on the flat plate. */
const tab = (): Recipe => start(plate, [cut('right', 'across', 0.2, ['one', 'rest'], 'x1'), cut('rest', 'across', 0.75, ['middle', 'two'], 'x2'), cut('middle', 'along', 0.4, ['near', 'far'], 'root'),
  { op: 'add', part: 'tab', spec: { type: 'sheet', length: 15, angle: 90, thickness: 1.2, width: [[0.6, 16]], on: { part: 'skin', curve: ['root'] } } }]);

test('a thin tab on a line passes, and a sharp edge in place of its rounding does not', () => {
  const s = sound(tab()).subject, { mesh } = s, positions = mesh.positions.slice(), side = 16.6, top = 1;
  let moved = 0;
  for (let i = 0; i < mesh.vertexChart.length; i++) {
    const [x, y, z] = [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]];
    if (mesh.vertexChart[i] !== NO_CHART || x < 16 || Math.abs(y - 15) > 4) continue;
    if (z - top < x - side) positions[3 * i + 2] = top; else positions[3 * i] = side;
    moved++;
  }
  assert.ok(moved > 50);
  const { items } = check({ ...s, mesh: { ...mesh, positions } }), join = items.find((i) => i.name === 'join')!;
  assert.equal(join.outcome, 'fail', JSON.stringify(join.issues[0]));
  assert.ok(dist(join.issues[0].at!, [side, 15, top]) < 6, JSON.stringify(join.issues[0]));
});

test('a triangle that is missing beside a part on an edge is found', () => {
  const s = sound(start(plate, [tube({ patch: 'right', at: 0, across: 0 })])).subject, t = triangleAt(s.mesh, 'skin', [0, 4, 1]);
  expectFault(withDamage(s, deleteTriangle(s.mesh, t)), { item: 'patches', code: 'edge-open', near: { at: [0, 4, 1], within: 10 }, before: withDamage(s, { mesh: s.mesh } as never) });
});

test('what is in use is not removed, and the refusal names its users', () => {
  const r = start(cushion('smooth'), [cut('p', 'along', 0.4, ['p1', 'p2'], 'l1'), tube({ patch: 'p2', at: 0.4, across: 0 })]);
  for (const what of [{ patch: 'p' }, { curve: 'l1' }]) assert.match(refused('still-in-use', () => edit(r, { op: 'remove', part: 'skin', ...what })), /stub/);
  assert.equal(Object.keys((edit(r, { op: 'remove', part: 'stub' }, { op: 'remove', part: 'skin', curve: 'l1' }).parts.skin as Loose).cuts ?? {}).length, 0);
  refused('unknown-patch', () => edit(r, cut('none', 'along', 0.5, ['x', 'y'], 'l9')));
  refused('already-cut', () => edit(r, cut('p', 'along', 0.5, ['x', 'y'], 'l9')));
});

test('a place on patches that says too little, or fits no part of that kind, is refused', () => {
  const code = (on: Loose, more?: Loose): string => { const { ok, issues } = buildRecipe(start(cushion('smooth'), [tube(on, more)])); assert.equal(ok, undefined); return issues[0].code; };
  assert.equal(code({ at: 0.5 }), 'missing');
  assert.equal(code({ patch: 'p', loop: ['ab', 'bc', 'ca'] }), 'two-places');
  assert.equal(code({ loop: ['ab', 'bc'] }), 'loop-open');
  assert.equal(code({ curve: ['ab'] }), 'wrong-place');
});

test('a clip of a tube on a patch that moves is certified all the way', () => {
  const r = start(cushion('smooth'), [tube({ patch: 'p', at: 0.35, across: 0.3 }, { length: 22, radius: 3, effects: { b: { do: 'bend', amount: 0 } } })], 3000), clip = { id: 'move', label: 'Move', seconds: 0.5, loop: false, drives: [{ path: 'parts.stub.effects.b.amount', to: [[0, 0], [0.5, 50]] }, { path: 'parts.skin.points.t.2', to: [[0, 60], [0.5, 63]] }] } as ClipSpec;
  const { ok, issues } = makeFilm(made(r), planRecipe(r).ok!, r, clip);
  assert.ok(ok, JSON.stringify(issues));
  assert.deepEqual(ok.items.filter((i) => i.outcome !== 'pass').map((i) => [i.name, i.issues[0]?.message]), []);
  assert.equal((ok.items.find((i) => i.name === 'interval')!.measured as Loose).certifiedShare, 1);
});

test('the worked example is valid', () => { assert.equal(sound(applyOps(emptyRecipe(), EXAMPLES.bracket.ops as unknown as Op[])).subject.joins.length, 2); });
