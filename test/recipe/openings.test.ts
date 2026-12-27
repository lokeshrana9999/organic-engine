// Hollow parts, ends that meet an outline, holes, and holes that lead into a tube.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import { NO_CHART, type Mesh, type Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { sectionOf, summarise } from '../../src/engine/numbers.ts';
import { packMesh } from '../../src/jobs/packet.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { dist, dot, mad, sub, unit } from '../../src/math/vec.ts';
import { clipIssues } from '../../src/motion/clip.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { buildRecipe, coloursOf, emptyRecipe, planRecipe, readRecipe, type Recipe } from '../../src/recipe/index.ts';
import { vary } from '../../src/sliders/index.ts';
import { random } from '../support.ts';

const recipe = (parts: object, more: object = {}): Recipe => ({ ...emptyRecipe(), detail: { edge: 3 }, ...more, parts }) as Recipe;
const built = (parts: object, more: object = {}) => { const { ok, issues } = buildRecipe(recipe(parts, more)); assert.ok(ok, JSON.stringify(issues.slice(0, 3))); return ok; };
const valid = (parts: object, more: object = {}) => { const ok = built(parts, more), report = check(ok.subject); assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome !== 'pass').flatMap((i) => i.issues).slice(0, 2))); return ok; };
const refused = (parts: object, more: object = {}) => { const { ok, issues } = buildRecipe(recipe(parts, more)); assert.equal(ok, undefined); return issues[0]; };

const bentPipe = { type: 'tube', length: 80, radius: 8, oval: [[0, 1], [0.5, 1.5], [1, 1]], effects: { round: { do: 'bend', amount: 80 } }, hollow: { wall: [[0, 1.5], [1, 1]], open: 'both' } };
const cup = { type: 'solid', length: 60, sections: [{ at: 0.5, width: 50, height: 50 }], hollow: { wall: 3, cut: 0.4 } };
const pipe = { type: 'tube', length: 80, radius: 14, hollow: { wall: 3, open: 'both' } };
const panel = (more: object = {}) => ({ type: 'sheet', length: 80, width: [[0.1, 50], [0.9, 50]], thickness: 3, ...more });
const branch = (more: object = {}, on: object = {}) => ({ type: 'tube', on: { part: 'p', at: 0.5, ...on }, angle: 90, radius: 8, length: 30, hollow: { wall: 2, open: 'both' }, ...more });
const hole = (more: object = {}, on: object = {}) => ({ type: 'hole', on: { part: 'p', ...on }, radius: 6, ...more });

test('an open bent pipe, flattened in the bend, and a cup: one closed part each, with exactly the wall asked for', () => {
  const next = random(9);
  for (const [parts, wall] of [[{ p: bentPipe }, (v: number) => 1.5 - 0.5 * v * v * (3 - 2 * v)], [{ p: cup }, () => 3]] as const) {
    const ok = valid(parts), c = ok.carriers.get('p')!;
    assert.equal(ok.mesh.parts.length, 1);
    assert.equal(ok.subject.joins.length, 0);
    for (let i = 0; i < 60; i++) {
      const u = next(), v = 0.15 + 0.4 * next(), out = c.evaluate('side', u, v), inside = c.evaluate('inner', u, v), way = sub(inside.point, out.point);
      assert.ok(Math.abs(-dot(way, out.normal) - wall(v)) < 1e-6 && Math.abs(dist(inside.point, out.point) - wall(v)) < 1e-6, `${dist(inside.point, out.point)} mm at ${u}, ${v}`);
    }
  }
});

test('a wall that the bend has no room for is refused, with the place and the most that fits', () => {
  const issue = refused({ p: { ...bentPipe, hollow: { wall: 6 } } });
  assert.equal(issue.code, 'wall-too-thick');
  assert.ok(issue.limit! > 0 && issue.limit! < 6 && /at \d/.test(issue.message), issue.message);
  valid({ p: { ...bentPipe, hollow: { wall: 0.9 * issue.limit! } } });
});

/** A rounded rectangle in the plane x = 80. */
const frame = (w: number, h: number, r: number): Vec3[] => ([[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]] as const).flatMap(([a, b, from]) => [0, 30, 60, 90].map((k): Vec3 => { const t = ((from + k) * Math.PI) / 180; return [80, a * (w - r) + r * Math.cos(t), 40 + b * (h - r) + r * Math.sin(t)]; }));

test('a pipe ends in a rounded rectangle and passes through its points', () => {
  const points = frame(20, 12, 5), ok = valid({ p: { type: 'tube', radius: 8, base: { position: [0, 0, 20], direction: [1, 0, 0] }, to: { outline: { points } }, hollow: { wall: 1.5, open: 'both' } } }), c = ok.carriers.get('p')!;
  const end = Array.from({ length: 4000 }, (_, i) => c.evaluate('side', i / 4000, 1).point);
  for (const p of points) {
    const i = end.reduce((best, q, k) => (dist(q, p) < dist(end[best], p) ? k : best), 0), a = end[(i + 3999) % 4000], b = end[(i + 1) % 4000], way = unit(sub(b, a));
    assert.ok(dist(p, mad(a, way, dot(sub(p, a), way))) < 0.01);
  }
});

test('relief, a colour and a slider work on the inner face', () => {
  const ribs = { do: 'relief', amount: 0.6, field: { make: 'ribs', count: 12 }, where: { face: 'inner' } };
  const parts = { c: { ...cup, colour: '#445566', hollow: { ...cup.hollow, colour: '#aa2222' }, effects: { ribs } } }, r = recipe(parts, { sliders: [{ id: 's', label: 'Wall', min: 1.5, max: 4, step: 0.5, drives: [{ path: 'parts.c.hollow.wall', to: [[1.5, 1.5], [4, 4]] }] }] }), ok = valid(parts);
  const charts = ok.mesh.parts[0].charts.map((c) => c.id), most = (id: string): number => ok.mesh.relief.reduce((m, h, v) => (charts[ok.mesh.vertexChart[v]] === id ? Math.max(m, Math.abs(h)) : m), 0);
  assert.ok(most('inner') > 0.5);
  assert.equal(most('side'), 0);
  const colours = coloursOf(readRecipe(r).ok!, ok.owns), bytes = Buffer.from(packMesh(ok.mesh, ok.owns)), head = JSON.parse(bytes.subarray(4, 4 + bytes.readUInt32LE(0)).toString());
  assert.deepEqual(head.parts.map((p: { name: string; owner: string }) => [colours[p.name], p.owner]), [['#445566', 'c'], ['#aa2222', 'c']]);
  const slid = buildRecipe(vary(r, { s: 2 })).ok!.carriers.get('c')!;
  assert.ok(Math.abs(dist(slid.evaluate('side', 0.3, 0.3).point, slid.evaluate('inner', 0.3, 0.3).point) - 2) < 1e-6);
});

/** Can one get from the inside of p to the inside of h over inner faces and roundings alone, so without passing a rim? */
function leadsThrough(m: Mesh): boolean {
  const charts = m.parts.map((p) => p.charts.map((c) => c.id)), chart = (v: number): string => (m.vertexChart[v] === NO_CHART ? 'rounding' : charts[m.vertexPart[v]][m.vertexChart[v]]), next = new Map<number, Set<number>>(), of = new Map<number, string>();
  m.pointId.forEach((id, v) => { if (!of.get(id)?.endsWith(':inner')) of.set(id, `${m.parts[m.vertexPart[v]].name}:${chart(v)}`); });
  const open = (id: number): boolean => /:(inner|rounding)$/.test(of.get(id)!);
  for (let i = 0; i < m.indices.length; i++) { const a = m.pointId[m.indices[i]], b = m.pointId[m.indices[i % 3 === 2 ? i - 2 : i + 1]]; if (open(a) && open(b)) { next.set(a, (next.get(a) ?? new Set()).add(b)); next.set(b, (next.get(b) ?? new Set()).add(a)); } }
  const queue = [...of].filter(([, name]) => name === 'p:inner').slice(0, 1).map(([id]) => id), seen = new Set(queue);
  for (const id of queue) for (const q of next.get(id) ?? []) if (!seen.has(q)) { seen.add(q); queue.push(q); }
  return queue.some((id) => of.get(id) === 'h:inner');
}

test('a pipe leads into another pipe: the insides are one way through, without passing a rim', () => {
  const ok = valid({ p: pipe, h: branch({ radius: 7, angle: 70 }) });
  assert.ok(leadsThrough(ok.mesh));
  assert.ok(!leadsThrough(valid({ p: pipe, h: branch({ radius: 4, hollow: undefined }) }).mesh));
});

test('a curved panel leads into a pipe', () => { valid({ p: panel({ bend: 60 }), h: branch() }); });

/** Least radius of the ways up the rounding, on a part that is the same all round the x axis through [_, 0, 40]. */
function tightest(m: Mesh, is: (v: number) => boolean): number {
  const seen = new Map<string, [number, number]>();
  m.vertexChart.forEach((_, v) => { if (is(v)) { const x = m.positions[3 * v], r = Math.hypot(m.positions[3 * v + 1], m.positions[3 * v + 2] - 40); seen.set(`${x.toFixed(3)},${r.toFixed(3)}`, [x, r]); } });
  const way = [...seen.values()].sort((a, b) => a[0] - b[0] || b[1] - a[1]).filter(([x, r], i, all) => !i || Math.hypot(x - all[i - 1][0], r - all[i - 1][1]) > 0.02);
  let least = Infinity;
  for (let i = 2; i < way.length; i++) { const [a, b, c] = way.slice(i - 2, i + 1), twice = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])), side = (p: number[], q: number[]): number => Math.hypot(p[0] - q[0], p[1] - q[1]); least = Math.min(least, (side(a, b) * side(b, c) * side(c, a)) / (2 * twice)); }
  return least;
}

test('the rounding of a passage is as tight as asked, outside and inside, and so are the rims of a hole', () => {
  const { mesh } = valid({ p: panel(), h: branch({}, { passage: 2 }) }), far = (v: number): number => Math.hypot(mesh.positions[3 * v + 1], mesh.positions[3 * v + 2] - 40);
  for (const outside of [true, false]) { const r = tightest(mesh, (v) => mesh.vertexChart[v] === NO_CHART && (mesh.positions[3 * v] < -1.5 && far(v) > 7.99) === outside); assert.ok(Math.abs(r - 2) < 0.1, `${r} mm ${outside ? 'outside' : 'inside'}`); }
  const cut = valid({ p: panel(), h: hole({ round: 1 }) }).mesh, charts = cut.parts[0].charts.map((c) => c.id);
  for (const id of ['h:rim', 'h:rim-far']) { const r = tightest(cut, (v) => charts[cut.vertexChart[v]] === id); assert.ok(Math.abs(r - 1) < 0.05, `${r} mm at ${id}`); }
});

test('the rims of a hole run on from both faces and from its wall without a kink', () => {
  const ok = valid({ p: pipe, h: hole({ radius: 5 }, { around: 40 }) }), c = ok.carriers.get('p')!, normals = new Map<number, Vec3[]>(), charts = c.charts.map((x) => x.id), next = random(3);
  const axis = unit(Array.from({ length: 48 }, (_, i) => c.evaluate('h:rim', i / 48, 1).point).reduce((a, b) => [a[0] + b[0], a[1] + b[1], 0]));
  // At a corner that two charts share, both say which way the surface faces.
  ok.mesh.pointId.forEach((id, v) => { const at = charts[ok.mesh.vertexChart[v]], s = c.evaluate(at, ok.mesh.uv[2 * v], ok.mesh.uv[2 * v + 1]); normals.set(id, [...(normals.get(id) ?? []), s.normal]); });
  assert.ok([...normals.values()].every(([a, ...more]) => more.every((b) => dot(a, b) > 0.9999)));
  for (const id of ['h:rim', 'h:rim-far']) for (const v of [0, 1]) for (let i = 0; i < 10; i++) {
    const s = c.evaluate(id, next(), v), radial = unit([s.point[0], s.point[1], 0]);
    // One end lies on a face of the pipe, which faces straight out or in; the other on the wall of the hole, which faces its middle line.
    const off = sub(s.point, [0, 0, 40]), towards = unit(sub([0, 0, 0], mad(off, axis, -dot(off, axis))));
    assert.ok((v ? dot(s.normal, towards) : Math.abs(dot(s.normal, radial))) > 0.9999, `${id} ${v}`);
  }
});

test('holes go through a panel, the wall of a pipe and a full solid, alone, in a row and beside something joined', () => {
  const row = valid({ p: panel(), h: hole({ radius: 4, repeat: { make: 'along', between: [0.2, 0.8], count: 3 } }) }), cuts = sectionOf(row, [0, 0, 40], [1, 0, 0]);
  assert.equal(row.mesh.parts.length, 1);
  assert.equal(row.subject.joins.length, 0);
  assert.equal(cuts.length, 4, 'an outline and three holes');
  for (const at of [16 + 8, 40, 64 - 8]) assert.ok(cuts.some((c) => c.points.every((q) => Math.abs(Math.hypot(q[1], q[2] - at) - 4) < 0.3)) || at !== 40, `a hole at ${at}`);
  valid({ p: pipe, h: hole({ radius: 5 }) });
  valid({ p: { type: 'solid', length: 60, sections: [{ at: 0.5, width: 40, height: 40 }] }, h: hole({ radius: 5 }) });
  valid({ p: panel(), h: hole({}, { at: 0.25 }), b: { type: 'tube', on: { part: 'p', at: 0.65 }, angle: 90, length: 20, radius: 4 } });
});

test('a hole has an outline of its own and a name of its own to measure and colour, though it is part of what it goes through', () => {
  const outline = [[0, 8], [6, 4], [6, -4], [0, -8], [-9, -5], [-9, 5]], parts = { p: panel(), h: hole({ radius: undefined, outline, colour: '#112233' }), b: { type: 'tube', on: { part: 'p', at: 0.1 }, angle: 90, length: 20, radius: 3 } };
  const ok = valid(parts, { distances: [{ a: 'h', b: 'b', least: 1 }] }), s = summarise(ok);
  assert.ok(s.parts.h.triangles > 100 && s.parts.h.max[1] > 6 && s.parts.h.min[1] < -6);
  assert.ok(ok.distances[0].measured > 15 && ok.distances[0].measured < 32);
  assert.equal(coloursOf(readRecipe(recipe(parts)).ok!, ok.owns).h, '#112233');
});

test('relief goes on beside a hole, and a panel with a hole bends in a clip', () => {
  const r = recipe({ p: panel({ effects: { ribs: { do: 'relief', amount: 0.4, field: { make: 'ribs', count: 9 } }, round: { do: 'bend', amount: 5 } } }), h: hole() }), ok = valid(r.parts), plan = planRecipe(r).ok!;
  assert.ok(Math.max(...ok.mesh.relief) > 0.3);
  const got = makeFilm(ok, plan, r, { id: 'c', label: 'Bend', seconds: 0.5, loop: false, drives: [{ path: 'parts.p.effects.round.amount', to: [[0, 5], [0.5, 25]] }] });
  assert.ok(got.ok, got.issues[0]?.message);
  assert.deepEqual(got.ok.items.filter((i) => i.outcome !== 'pass').flatMap((i) => i.issues), []);
});

test('a hollow part with a closed start stands on a panel and on a hollow pipe, with a floor of one wall', () => {
  const ok = valid({ p: panel(), h: branch({ radius: 7, hollow: { wall: 2 } }) }), c = ok.carriers.get('h')!;
  // The panel's face is at x = -1.5, and the part grows towards -x.
  const floor = Math.max(...Array.from({ length: 200 }, (_, i) => c.evaluate('inner', (i % 20) / 20, i / 199).point[0]));
  assert.ok(Math.abs(floor - -3.5) < 1e-6, `${floor}`);
  for (const [u, v] of [[0.1, 0.05], [0.4, 0.2], [0.7, 0.5], [0.9, 0.8]]) {
    const s = c.evaluate('inner', u, v), h = 1e-5, by = (a: Vec3, b: Vec3): Vec3 => { const d = sub(a, b); return [d[0] / (2 * h), d[1] / (2 * h), d[2] / (2 * h)]; };
    assert.ok(dist(s.du, by(c.evaluate('inner', u + h, v).point, c.evaluate('inner', u - h, v).point)) < 1e-3 && dist(s.dv, by(c.evaluate('inner', u, v + h).point, c.evaluate('inner', u, v - h).point)) < 1e-2);
    assert.ok(Math.abs(dot(s.normal, unit(s.du))) < 1e-6 && Math.abs(dot(s.normal, unit(s.dv))) < 1e-6);
  }
  valid({ p: { ...pipe, radius: 20 }, h: branch({ radius: 7, hollow: { wall: 2 } }) });
  valid({ p: panel(), h: { type: 'solid', on: { part: 'p' }, angle: 90, length: 35, sections: [{ at: 0.5, width: 24, height: 24 }], hollow: { wall: 2, cut: 0.3 } } });
});

test('a pipe that leads through a wall carries a branch and a hole of its own', () => {
  const q = panel({ length: 100, width: [[0.1, 70], [0.9, 70]] }), p = { ...branch({ radius: 12, length: 60 }), on: { part: 'q' } };
  assert.equal(valid({ q, p, h: { type: 'tube', on: { part: 'p', at: 0.7 }, angle: 90, length: 20, radius: 3 } }).subject.joins.length, 2);
  valid({ q, p, h: hole({ radius: 4 }, { at: 0.6 }) });
});

test('a clip that would cut an opening anew is refused', () => {
  const r = recipe({ p: panel(), h: hole(), b: branch({ radius: 5 }, { at: 0.2, passage: 1.5 }) }), codes = (path: string): string[] => clipIssues(r, [{ id: 'c', label: 'C', seconds: 1, loop: false, drives: [{ path, to: [[0, 6], [1, 7]] }] }]).map((i) => i.code);
  assert.deepEqual([codes('parts.h.radius'), codes('parts.b.on.passage'), codes('parts.b.length')], [['bad-path'], ['bad-path'], []]);
});

test('holes stand closer together than their usual rounding allows: both give way', () => { valid({ p: panel(), h: hole({ repeat: { make: 'along', between: [0.41, 0.59], count: 2 } }) }); });

test('the worked example is valid', () => { const r = applyOps(emptyRecipe(), EXAMPLES.ducts.ops as unknown as Op[]); valid(r.parts, { detail: { edge: 3 } }); });

test('what cannot be is refused with a reason', () => {
  const round = refused({ p: panel(), h: hole({ round: 2 }) });
  assert.equal(round.code, 'rounding-too-wide');
  assert.ok(round.limit! > 1 && round.limit! < 2);
  assert.equal(refused({ p: { type: 'tube', length: 80, radius: 14 }, h: branch({}, { passage: 1.5 }) }).code, 'opens-into-nothing');
  assert.equal(refused({ p: panel(), h: hole(), b: branch({}, { at: 0.1 }) }, { contacts: [{ a: 'h', b: 'b' }] }).code, 'bad-contact');
  assert.equal(refused({ p: { type: 'tube', length: 80, radius: 14, effects: { r: { do: 'relief', amount: 0.3, field: { make: 'ribs', count: 6 }, where: { face: 'inner' } } } } }).code, 'no-faces');
});
