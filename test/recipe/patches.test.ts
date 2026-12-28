// One part made of several patches that share named curves (#32, fixtures F01 and F03).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePatches, PatchesCarrier, type PatchesSpec } from '../../src/carriers/index.ts';
import { check } from '../../src/check/index.ts';
import type { CheckSubject, Mesh, Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { cross, dist, dot, len, sub, unit } from '../../src/math/vec.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { ABILITIES, buildRecipe, emptyRecipe, needsOf, planRecipe, type Built, type ClipSpec, type Recipe } from '../../src/recipe/index.ts';
import { deleteTriangle, triangleAt } from '../kit/damage.ts';
import { expectFault, withDamage } from '../kit/outcome.ts';

type Join = 'smooth' | 'crease';
/** Four panels that close all round. */
const cushion = (join: Join, more: object = {}): Record<string, any> => ({
  type: 'patches', points: { a: [-40, -25, 0], b: [40, -25, 0], c: [0, 45, 0], t: [0, 0, 60] },
  curves: Object.fromEntries((['ab', 'bc', 'ca', 'at', 'bt', 'ct'] as const).map((n) => [n, { from: n[0], to: n[1], join }])),
  patches: { p: { sides: ['ab', 'bt', '-at'] }, q: { sides: ['bc', 'ct', '-bt'] }, r: { sides: ['ca', 'at', '-ct'] }, low: { sides: ['ab', 'bc', 'ca'] } }, ...more,
});
/** Two panels side by side with a rise in the middle, open round the outside. */
const pair = (rise: number, join: Join, rows: (number | undefined)[] = [], more: object = {}): Record<string, any> => ({
  type: 'patches', thickness: 2, points: { a: [0, 0, rise], b: [40, 0, 0], c: [40, 30, 0], d: [0, 30, rise], e: [-40, 0, 0], f: [-40, 30, 0] },
  curves: { mid: { from: 'a', to: 'd', join }, ab: { from: 'a', to: 'b' }, bc: { from: 'b', to: 'c' }, cd: { from: 'c', to: 'd' }, ae: { from: 'a', to: 'e' }, ef: { from: 'e', to: 'f' }, fd: { from: 'f', to: 'd' } },
  patches: { right: { sides: ['ab', 'bc', 'cd', '-mid'], ...(rows[0] ? { rows: rows[0] } : {}) }, left: { sides: ['mid', '-fd', '-ef', '-ae'], ...(rows[1] ? { rows: rows[1] } : {}) } }, ...more,
});
const recipeOf = (spec: object, detail: object = { vertices: 3000 }): Recipe => applyOps(emptyRecipe(), [{ op: 'add', part: 'skin', spec }, ...Object.entries(detail).map(([k, value]) => ({ op: 'set', path: `detail.${k}`, value }))] as Op[]);
const made = (recipe: Recipe): Built => { const { ok, issues } = buildRecipe(recipe); assert.ok(ok, JSON.stringify(issues)); return ok; };
const sound = (spec: object, detail?: object): Built => { const b = made(recipeOf(spec, detail)), r = check(b.subject); assert.ok(r.valid, JSON.stringify(r.items.filter((i) => i.outcome !== 'pass').map((i) => i.issues.slice(0, 2)))); assert.equal(r.items.find((i) => i.name === 'patches')!.outcome, 'pass'); return b; };
const refusal = (spec: object) => { const { ok, issues } = buildRecipe(recipeOf(spec)); assert.equal(ok, undefined); return issues[0]; };
const carrierOf = (spec: Record<string, any>): PatchesCarrier => { const { type: _, ...rest } = spec, got = makePatches({ part: 'skin', ...rest } as PatchesSpec); assert.equal(got.status, 'ok', JSON.stringify(got.issues)); return got.carrier as PatchesCarrier; };
/** The two charts of a mesh along the edge of that name, as steps of points. */
const pointsOn = (m: Mesh, chart: string, on: (u: number, v: number) => boolean): number[] => m.pointId.length ? [...m.pointId.keys()].filter((i) => m.parts[m.vertexPart[i]].charts[m.vertexChart[i]]?.id === chart && on(m.uv[2 * i], m.uv[2 * i + 1])).map((i) => m.pointId[i]) : [];

test('a cushion of four panels is valid with creased seams and with smooth ones', () => {
  const [creased, smooth] = (['crease', 'smooth'] as const).map((join) => sound(cushion(join)));
  assert.ok(smooth.carriers.get('skin')!.charts.length === 4 && creased.subject.edges!.length === 6);
  // Along a smooth seam the two normals are one, along a creased one they are not.
  for (const [b, most] of [[smooth, 1e-3], [creased, 180]] as const) {
    const c = b.carriers.get('skin')!, worst = Math.max(...b.subject.edges!.flatMap((e) => [0.2, 0.5, 0.8].map((t) => { const at = (s: typeof e.a): Vec3 => c.evaluate(s.chart, s.from[0] + t * (s.to[0] - s.from[0]), s.from[1] + t * (s.to[1] - s.from[1])).normal; return (Math.acos(Math.min(1, dot(at(e.a), at(e.b)))) * 180) / Math.PI; })));
    assert.ok(worst <= most && (most < 1 || worst > 20), `${worst} degrees`);
  }
});

test('a crease between flat panels keeps them flat, and a declared crease is no fault', () => {
  const b = sound(pair(20, 'crease')), c = b.carriers.get('skin')!, n = c.evaluate('right.front', 0.5, 0.5).normal;
  for (const [u, v] of [[0.02, 0.5], [0.9, 0.1]]) assert.ok(dot(c.evaluate('right.front', u, v).normal, n) > 1 - 1e-9);
  assert.ok(check(b.subject).items.find((i) => i.name === 'patches')!.issues.length === 0);
});

test('5 divisions on one side of an edge and 8 on the other: one row of points, no gap, no doubled point', () => {
  const b = sound(pair(0, 'smooth', [5, 8]), { edge: 6 }), { mesh: m } = b, right = pointsOn(m, 'right.front', (u) => u < 1e-12), left = pointsOn(m, 'left.front', (_, v) => v < 1e-12);
  assert.equal(new Set(right).size, right.length);
  assert.deepEqual([...right].sort((x, y) => x - y), [...left].sort((x, y) => x - y));
  // Fifths and eighths have only their ends in common.
  assert.equal(right.length, 5 + 8);
});

test('one panel much finer than the other and the whole bent by 60 degrees is valid, along the axis it names', () => {
  const axis = { from: [-40, 15, 0], to: [40, 15, 0] }, b = sound(pair(20, 'crease', [5, 24], { axis, effects: { arch: { do: 'bend', amount: 60 } } }), { edge: 4 }), c = b.carriers.get('skin')!, plain = carrierOf(pair(20, 'crease'));
  // The two far ends face 60 degrees further apart than before.
  const end = (q: { evaluate: PatchesCarrier['evaluate'] }, chart: string, u: number, v: number): Vec3 => q.evaluate(chart, u, v).normal, turn = (q: { evaluate: PatchesCarrier['evaluate'] }): number => { const x = end(q, 'right.front', 1, 0.5), y = end(q, 'left.front', 0.5, 1); return (Math.atan2(cross(x, y)[1], dot(x, y)) * 180) / Math.PI; };
  assert.ok(Math.abs(Math.abs(turn(c) - turn(plain)) - 60) < 0.01, `${turn(plain)} to ${turn(c)}`);
});

test('its slopes, normals and bends are those of its points', () => {
  const effects = [{ name: 'a', do: 'bend', amount: 50 }, { name: 't', do: 'twist', amount: 30 }], axis = { from: [-40, 0, 0], to: [40, 0, 0] };
  for (const spec of [cushion('smooth'), cushion('smooth', { axis, effects }), pair(10, 'crease', [], { axis, effects }), pair(0, 'smooth')]) {
    const c = carrierOf(spec), h = 1e-5;
    for (const { id } of c.charts) for (const [u, v] of [[0.21, 0.33], [0.4, 0.13], [0.07, 0.6]]) {
      const s = c.evaluate(id, u, v), at = (x: number, y: number): Vec3 => c.evaluate(id, x, y).point, du = sub(at(u + h, v), at(u - h, v)).map((x) => x / 2 / h) as unknown as Vec3, dv = sub(at(u, v + h), at(u, v - h)).map((x) => x / 2 / h) as unknown as Vec3;
      assert.ok(dist(du, s.du) < 1e-4 * (1 + len(du)) && dist(dv, s.dv) < 1e-4 * (1 + len(dv)), `${id} ${u} ${v}: ${du} ${s.du}, ${dv} ${s.dv}`);
      assert.ok(Math.abs(Math.abs(dot(unit(cross(du, dv)), s.normal)) - 1) < 1e-6);
      // How the normal turns gives the same sum of both bends.
      const n = (x: number, y: number): Vec3 => c.evaluate(id, x, y).normal, nu = sub(n(u + h, v), n(u - h, v)), nv = sub(n(u, v + h), n(u, v - h)), E = dot(s.du, s.du), F = dot(s.du, s.dv), G = dot(s.dv, s.dv), L = -dot(nu, s.du) / 2 / h, M = -(dot(nu, s.dv) + dot(nv, s.du)) / 4 / h, N = -dot(nv, s.dv) / 2 / h, twice = (E * N - 2 * F * M + G * L) / (E * G - F * F);
      assert.ok(Math.abs(twice - s.curvature[0] - s.curvature[1]) < 1e-3 * (1 + Math.abs(twice)), `${id} ${u} ${v}: ${twice} ${s.curvature}`);
    }
  }
});

test('shells in the shape of a pipe: their smooth seams add no crease and their walls are as thick as asked', () => {
  // F01: a quarter pipe in two patches, whose curves are close to circles of 20 mm.
  const r = 20, on = (deg: number, x: number): Vec3 => [x, r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)], arc = (from: string, to: string, a: number, x: number) => ({ from, to, through: [0.25, 0.5, 0.75].map((t) => on(a + 45 * t, x)) });
  const b = sound({ type: 'patches', thickness: 2, points: { a: on(0, 0), b: on(0, 60), c: on(45, 60), d: on(45, 0), e: on(90, 60), f: on(90, 0) },
    curves: { ab: { from: 'a', to: 'b' }, dc: { from: 'd', to: 'c' }, fe: { from: 'f', to: 'e' }, ad: arc('a', 'd', 0, 0), bc: arc('b', 'c', 0, 60), df: arc('d', 'f', 45, 0), ce: arc('c', 'e', 45, 60) },
    patches: { one: { sides: ['ab', 'bc', '-dc', '-ad'] }, two: { sides: ['dc', 'ce', '-fe', '-df'] } } });
  const c = b.carriers.get('skin')!;
  for (const [u, v] of [[0.3, 0.4], [0.7, 0.98]]) { const [front, back] = ['front', 'back'].map((f) => c.evaluate(`one.${f}`, u, v).point), out = Math.hypot(front[1], front[2]), into = Math.hypot(back[1], back[2]); assert.ok(Math.abs(dist(front, back) - 2) < 1e-6 && Math.abs(Math.abs(out - into) - 2) < 0.02 && Math.abs((out + into) / 2 - r) < 0.2, `${out} ${into}`); }
});

test('relief and displace work on one patch and end before its edges', () => {
  const plain = made(recipeOf(cushion('smooth'), { edge: 2 })), effects = { ribs: { do: 'relief', amount: 1, field: { make: 'ribs', count: 5 }, where: { patch: 'p' } }, waves: { do: 'displace', amount: 2, field: { make: 'waves', count: 2 }, where: { patch: 'q' } } }, b = sound(cushion('smooth', { effects }), { edge: 2 });
  const moved = new Map<string, number>(), { mesh: m } = b;
  for (let i = 0; i < m.pointId.length; i++) { const id = m.parts[0].charts[m.vertexChart[i]].id, d = dist([0, 1, 2].map((k) => m.positions[3 * i + k]) as unknown as Vec3, [0, 1, 2].map((k) => plain.mesh.positions[3 * i + k]) as unknown as Vec3); moved.set(id, Math.max(moved.get(id) ?? 0, d)); }
  assert.ok(moved.get('p')! > 0.7 && moved.get('q')! > 1 && moved.get('r')! < 1e-9 && moved.get('low')! < 1e-9, JSON.stringify([...moved]));
  // On a shell relief knows its two faces, and one that goes through is refused.
  const ribs = (amount: number, face: string) => pair(0, 'smooth', [], { effects: { g: { do: 'relief', amount, field: { make: 'ribs', count: 4 }, where: { patch: 'right', face } } } });
  sound(ribs(-0.5, 'back'));
  assert.equal(refusal(ribs(-1.95, 'front')).code, 'relief-through');
});

// ---- planted damage, each found by the item `patches`

const subjectOf = (join: Join): CheckSubject => made(recipeOf(cushion(join), { edge: 5 })).subject;
/** A place on the seam between p and q. */
const seam = (s: CheckSubject): { at: Vec3; vertices: number[] } => {
  const { mesh: m } = s, vertices = [...m.pointId.keys()].filter((i) => m.parts[0].charts[m.vertexChart[i]].id === 'q' && [...m.pointId.keys()].some((j) => m.pointId[j] === m.pointId[i] && m.parts[0].charts[m.vertexChart[j]].id === 'p')), i = vertices[vertices.length >> 1];
  return { at: [0, 1, 2].map((k) => m.positions[3 * i + k]) as unknown as Vec3, vertices };
};

test('an edge whose points only lie in the same places is found', () => {
  const s = subjectOf('smooth'), { at, vertices } = seam(s), pointId = s.mesh.pointId.slice();
  let next = Math.max(...pointId) + 1;
  for (const i of vertices) pointId[i] = next++;
  expectFault({ ...s, mesh: { ...s.mesh, pointId } }, { item: 'patches', code: 'edge-not-welded', near: { at, within: 60 }, before: s });
});

test('an edge that one side runs through the other way than declared is found', () => {
  const s = subjectOf('smooth'), { at } = seam(s), edges = s.edges!.map((e) => (e.name === 'bt' ? { ...e, b: { ...e.b, from: e.b.to, to: e.b.from } } : e));
  expectFault({ ...s, edges }, { item: 'patches', code: 'edge-turned-round', near: { at, within: 60 }, before: s });
});

test('a triangle that is missing at an edge is found', () => {
  const s = subjectOf('smooth'), { at } = seam(s), t = triangleAt(s.mesh, 'skin', at);
  expectFault(withDamage(s, deleteTriangle(s.mesh, t)), { item: 'patches', code: 'edge-open', near: { at, within: 10 }, before: withDamage(s, { mesh: s.mesh } as never) });
});

test('a crease where a smooth edge was asked for is found, from the mesh alone too', () => {
  const s = subjectOf('crease'), { at } = seam(s), edges = s.edges!.map((e) => ({ ...e, smooth: true }));
  for (const known of [s, withDamage(s, { mesh: s.mesh } as never)]) expectFault({ ...known, edges }, { item: 'patches', code: 'edge-creased', near: { at, within: 60 }, before: known });
});

test('nets that make no surface are refused by name and place', () => {
  const net = (change: (s: Record<string, any>) => void, spec = cushion('smooth')): string => { change(spec); const { code, message } = refusal(spec); assert.match(message, /skin/); return code; };
  assert.equal(net((s) => { s.curves.at.from = 'x'; }), 'unknown-point');
  assert.equal(net((s) => { s.patches.p.sides = ['ab', '-bt', '-at']; }), 'sides-apart');
  assert.equal(net((s) => { s.patches.p.sides[0] = 'zz'; }), 'unknown-curve');
  assert.equal(net((s) => { delete s.patches.low; }), 'open-surface');
  assert.equal(net((s) => { s.thickness = 2; }), 'closed-shell');
  assert.equal(net((s) => { s.effects = { b: { do: 'bend', amount: 30 } }; }), 'missing');
  assert.equal(net((s) => { s.effects = { b: { do: 'relief', amount: 1, where: { patch: 'nope' } } }; }), 'unknown-patch');
  const { issues } = buildRecipe(applyOps(recipeOf(pair(0, 'smooth')), [{ op: 'add', part: 'pipe', spec: { type: 'tube', on: { part: 'skin' }, length: 20 } }] as Op[]));
  assert.equal(issues[0].code, 'cannot-rest-here');
});

test('the same recipe gives the same mesh, and names what it needs', () => {
  const recipe = recipeOf(cushion('smooth')), [a, b] = [made(recipe), made(structuredClone(recipe))];
  assert.deepEqual(a.mesh.positions, b.mesh.positions);
  assert.deepEqual(needsOf(recipe), ['patches']);
  assert.ok(ABILITIES.patches);
});

test('a clip that lifts a point of it and bends the whole is certified', () => {
  const axis = { from: [-40, 0, 0], to: [40, 0, 0] }, recipe = recipeOf(cushion('smooth', { axis, effects: { arch: { do: 'bend', amount: 0 } } }), { edge: 6 });
  const clip = { id: 'lift', label: 'Lift', seconds: 1, loop: false, drives: [{ path: 'parts.skin.points.t.2', to: [[0, 60], [1, 66]] }, { path: 'parts.skin.effects.arch.amount', to: [[0, 0], [1, 25]] }] } as ClipSpec;
  const { ok, issues } = makeFilm(made(recipe), planRecipe(recipe).ok!, recipe, clip);
  assert.ok(ok, JSON.stringify(issues));
  assert.deepEqual(ok.items.filter((i) => i.outcome !== 'pass').map((i) => [i.name, i.outcome, i.issues[0]?.message]), []);
});
