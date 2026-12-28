// Thick sheets folded tightly: the length and place a fold takes, creases that stay, and walls measured on the mesh right up to the ends.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { CheckReport, Issue, Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { wallsOf } from '../../src/engine/numbers.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { buildRecipe, closeTouch, emptyRecipe, planRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';
import { flattenTriangle, pushPatch, thinWall, triangleAt, turnTriangle, type Damaged } from '../kit/damage.ts';
import { expectFault, withDamage } from '../kit/outcome.ts';
import { len, sub } from '../support.ts';

const sheet = (effects: object, more: object = {}) => ({ type: 'sheet', length: 140, width: [[0.03, 40], [0.97, 40]], thickness: 3, keepWall: 0.9, effects, ...more });
const recipe = (parts: object, vertices = 4000, more: object = {}): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts, ...more }) as unknown as Recipe;
const build = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; };
const refused = (r: Recipe): Issue => { const { ok, issues } = buildRecipe(r); assert.equal(ok, undefined, 'it was built'); return issues[0]; };
const valid = (b: Built): CheckReport => { const report = check(b.subject); assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.issues.length))); return report; };
const walls = (r: CheckReport): Record<string, number> => r.items.find((i) => i.name === 'walls')!.measured as Record<string, number>;
/** The least and most wall in the last five rows of each end, from the mesh. */
function endRows({ mesh: m, carriers }: Built, part: string): { mm: number[]; rows: number } {
  const c = carriers.get(part)!, p = m.parts.findIndex((x) => x.name === part), front = m.parts[p].charts.findIndex((x) => x.id === 'front'), at = new Map<string, Vec3>(), rows = new Set<number>(), place = (v: number): Vec3 => [m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]];
  for (let v = 0; v < m.pointId.length; v++) if (m.vertexPart[v] === p && m.vertexChart[v] <= 1) { at.set(`${m.vertexChart[v]} ${m.uv[2 * v]} ${m.uv[2 * v + 1]}`, place(v)); rows.add(m.uv[2 * v + 1]); }
  assert.equal(c.kind, 'sheet');
  const all = [...rows].sort((a, b) => a - b), ends = new Set([...all.slice(0, 5), ...all.slice(-5)]), mm: number[] = [];
  for (const [key, here] of at) { const [chart, u, v] = key.split(' '), there = at.get(`${1 - front} ${u} ${v}`); if (+chart === front && ends.has(+v) && there) mm.push(len(sub(here, there))); }
  return { mm, rows: ends.size };
}

const HEM = (amount: number): Recipe => recipe({ hem: sheet({ roll: { do: 'fold', at: 0.794, amount, radius: 8 } }) }, 4000, { places: { lip: { part: 'hem', along: [0.94, 1] }, face: { part: 'hem', along: [0.3, 0.7] } }, touches: [{ a: 'lip', b: 'face' }] });
const ROLL = 'parts.hem.effects.roll.amount', closed = closeTouch(HEM(250), { a: 'lip', b: 'face', path: ROLL, from: 255, to: 276 }, (x) => buildRecipe(x));
const hem = build(HEM(closed.ok!.value));

test('a hem 3 mm thick rolls by more than 270 degrees until its lip rests on it, with its whole wall', () => {
  assert.ok(closed.ok!.value >= 270, String(closed.ok!.value));
  const report = valid(hem), got = walls(report);
  assert.equal(report.contacts.find((c) => c.places)!.state, 'resting');
  assert.ok(got.leastShare > 0.9 && got.leastShareAtEnds > 0.95, JSON.stringify(got));
  assert.equal(got.withoutPair, undefined);
});

test('an uneven, twisted and tapered ribbon folded both ways, and a double return, keep both walls in the last five rows', () => {
  const ribbon = sheet({ over: { do: 'fold', at: 0.35, amount: 150, radius: 14 }, back: { do: 'fold', at: 0.68, amount: -170, radius: 8 }, twist: { do: 'twist', amount: 80 }, lift: { do: 'curl', amount: 40, where: { side: 'left' } } }, { length: 220, width: [[0.02, 26], [0.5, 30], [0.8, 18], [0.98, 5]], slant: [[0.1, 0], [0.5, 0.5], [0.9, -0.3]] });
  const layers = sheet({ over: { do: 'fold', at: 0.33, amount: 180, radius: 2 }, back: { do: 'fold', at: 0.66, amount: -180, radius: 2 } }, { length: 200 });
  for (const [name, spec] of Object.entries({ ribbon, layers })) {
    const b = build(recipe({ [name]: spec })), got = walls(valid(b)), { mm, rows } = endRows(b, name);
    assert.ok(got.leastShareAtEnds > 0.98, JSON.stringify(got));
    assert.equal(rows, 10);
    assert.ok(mm.length > 20 && mm.every((x) => Math.abs(x - 3) < 0.01), `${name}: ${Math.min(...mm)} to ${Math.max(...mm)}`);
    assert.ok(wallsOf(b, name).leastMm > 2.99);
  }
});

test('a fold takes the length its radius needs, and its inside is that round', () => {
  const b = build(recipe({ s: sheet({ f: { do: 'fold', at: 0.5, amount: 90, radius: 4 } }) })), c = b.carriers.get('s')!;
  valid(b);
  // The front is the inside. Its curvature in the middle of the fold, from three points close together.
  const [p, q, r] = [0.498, 0.5, 0.502].map((v) => c.evaluate('front', 0.5, v).point), [x, y, z] = [len(sub(q, p)), len(sub(r, q)), len(sub(r, p))], half = (x + y + z) / 2;
  const radius = (x * y * z) / (4 * Math.sqrt(half * (half - x) * (half - y) * (half - z)));
  assert.ok(Math.abs(radius - 4) < 0.05, String(radius));
});

/** How many mesh points of the front lie at each share of the length. */
const rowsAcross = ({ mesh: m, carriers }: Built): Map<number, number> => { const rest = carriers.get('s')!.rest!, at = new Map<number, number>(); for (let i = 0; i < m.pointId.length; i++) if (m.vertexChart[i] === 0) { const t = +rest.at('front', m.uv[2 * i], m.uv[2 * i + 1]).along[0].toFixed(6); at.set(t, (at.get(t) ?? 0) + 1); } return at; };
test('a crease has a line of mesh points along both sides, which stay when the mesh is finer', () => {
  const made = (vertices: number): Built => build(recipe({ s: sheet({ f: { do: 'fold', at: 0.5, amount: 120, crease: true } }, { outline: 'smooth', width: [[0.02, 40], [0.98, 40]] }) }, vertices));
  const [coarse, fine] = [made(3000), made(12000)];
  // Flat triangles cut the corner of a curve, so a coarse mesh keeps less of the wall.
  assert.ok(walls(valid(fine)).leastShare > walls(valid(coarse)).leastShare);
  assert.ok(fine.vertices > 2 * coarse.vertices);
  const turn = (120 * Math.PI) / 180 * (0.3 + 1.5) / 140, sides = [0.5 - (1.25 * turn) / 2, 0.5 + (1.25 * turn) / 2];
  for (const b of [coarse, fine]) { const rows = rowsAcross(b); for (const side of sides) assert.ok([...rows].some(([t, n]) => Math.abs(t - side) < 2e-6 && n >= 10), `${side}: ${JSON.stringify([...rows].filter(([, n]) => n >= 10))}`); }
});

test('what is too tight, past the end or in the join is refused with the place that fits', () => {
  const one = (effects: object, more: object = {}): Recipe => recipe({ s: sheet(effects, more) }), fold = (more: object) => ({ f: { do: 'fold', at: 0.5, amount: 90, radius: 4, ...more } });
  const tight = refused(one(fold({}), { leastRadius: 5 }));
  assert.equal(tight.code, 'fold-too-tight');
  assert.ok(Math.abs(tight.observed! - 4) < 0.01 && tight.limit === 5 && tight.at, JSON.stringify(tight));
  const bend = refused(one({ b: { do: 'bend', amount: 180, where: { along: [0.4, 0.6] } } }, { leastRadius: 6 }));
  assert.match(`${bend.code} ${bend.message}`, /^fold-too-tight .* degrees fit/);
  valid(build(one(fold({}), { leastRadius: [[0, 4], [1, 4]] })));
  const past = refused(one(fold({ at: 0.98 })));
  assert.equal(past.code, 'fold-past-the-end');
  valid(build(one(fold({ at: Math.floor(1000 * past.limit!) / 1000 }))));
  const grown = (at: number): Recipe => recipe({ p: { type: 'tube', radius: 6, length: 60 }, s: { ...sheet(fold({ at })), length: 120, width: [[0.1, 16], [0.9, 20]], on: { part: 'p', at: 0.5 }, angle: 90 } });
  const root = refused(grown(0.05));
  assert.equal(root.code, 'fold-in-the-join');
  valid(build(grown(Math.ceil(1000 * root.limit!) / 1000)));
  assert.equal(refused(one({ f: { do: 'fold', at: 0.5, amount: 90 } })).code, 'missing');
  assert.equal(refused(one({ f: { do: 'fold', at: 0.5, amount: 90, radius: 4, crease: true } })).code, 'wrong-setting');
  assert.equal(refused(one({ b: { do: 'bend', at: 0.5, amount: 90 } })).code, 'wrong-setting');
});

test('hollow tubes, shells of patches and grooves are held to keepWall too', () => {
  const tube = (open: string): object => ({ type: 'tube', radius: 10, length: 60, hollow: { wall: 1.5, open, keepWall: 0.9 }, effects: { b: { do: 'bend', amount: 60 } } });
  for (const open of ['both', 'end']) assert.ok(walls(valid(build(recipe({ t: tube(open) })))).pairs > 500);
  const shell = { type: 'patches', thickness: 2, keepWall: 0.9, points: { a: [0, 0, 10], b: [40, 0, 0], c: [40, 30, 0], d: [0, 30, 10] }, curves: { ab: { from: 'a', to: 'b' }, bc: { from: 'b', to: 'c' }, dc: { from: 'd', to: 'c' }, ad: { from: 'a', to: 'd' } }, patches: { p: { sides: ['ab', 'bc', '-dc', '-ad'] } } };
  assert.ok(walls(valid(build(recipe({ s: shell })))).pairs > 100);
  assert.equal(refused(recipe({ s: { ...shell, thickness: undefined } })).code, 'unused-field');
  const groove = check(build(recipe({ s: sheet({ r: { do: 'relief', amount: -0.5, field: { make: 'ribs', count: 4 }, where: { face: 'front' } } }) })).subject).items.find((i) => i.name === 'walls')!;
  assert.equal(groove.outcome, 'fail');
  assert.ok(groove.issues[0].code === 'wall-thin' && Math.abs(groove.issues[0].observed! - 2.5) < 0.05, JSON.stringify(groove.issues[0]));
  assert.equal(buildRecipe(recipe({ s: sheet({}, { keepWall: undefined }) })).ok!.subject.walls, undefined);
});

test('a turned face, a crushed rim, a layer pushed through and a pinched end are each found by their own item', () => {
  const layers = build(recipe({ s: sheet({ over: { do: 'fold', at: 0.33, amount: 180, radius: 2 }, back: { do: 'fold', at: 0.66, amount: -180, radius: 2 } }, { length: 200 }) })), m = layers.mesh, c = layers.carriers.get('s')!, on = (chart: string, u: number, v: number): Vec3 => c.evaluate(chart, u, v).point;
  valid(layers);
  const fault = (d: Damaged, item: string, code: string, within = 6): Issue => expectFault(withDamage(layers.subject, d), { item, code, near: { at: d.at, within }, before: layers.subject });
  fault(turnTriangle(m, triangleAt(m, 's', on('front', 0.5, 0.5))), 'topology', 'inconsistent-winding');
  // Every point round the middle of the rim goes halfway in to the middle between the two faces.
  const crushed = ((): Damaged => {
    const out = { ...m, positions: m.positions.slice() }, w = layers.subject.walls![0], place = (v: number): Vec3 => [m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]], at = on('rim', 0.25, 0.5), moved = new Map<number, Vec3>();
    for (let i = 0; i < w.radius.length; i++) { const [v, a, b] = [0, 1, 2].map((k) => w.rim[3 * i + k]), p = place(v); if (len(sub(p, at)) < 6) moved.set(m.pointId[v], p.map((x, d) => (x + (place(a)[d] + place(b)[d]) / 2) / 2) as unknown as Vec3); }
    assert.ok(moved.size > 2);
    m.pointId.forEach((id, v) => { const to = moved.get(id); if (to) out.positions.set(to, 3 * v); });
    return { ...flattenTriangle(m, triangleAt(m, 's', at)), mesh: out, at };
  })();
  fault(crushed, 'walls', 'rim-crushed', 8);
  const middle = on('front', 0.5, 0.17), across = on('front', 0.5, 0.5), way = sub(across, middle);
  fault(pushPatch(m, { part: 's', at: middle, radius: 10, into: 's' }, way.map((x) => 2.5 * x) as unknown as Vec3), 'self-crossing', 'self-crossing', 12);
  const end = on('front', 0.5, 0.97), out = sub(end, on('back', 0.5, 0.97));
  const pinched = fault(thinWall(m, { part: 's', at: end, radius: 6, out }, 0.3), 'walls', 'wall-thin', 6);
  assert.ok(pinched.observed! < 1.5 && Math.abs(pinched.limit! - 2.7) < 1e-9, JSON.stringify(pinched));
});

test('a clip that thins a wall fails at the moment it does', () => {
  // A shell moved by waves loses wall on their slopes, as each of its faces moves along its own middle.
  const shell = { type: 'patches', thickness: 2, keepWall: 0.95, points: { a: [0, 0, 0], b: [60, 0, 0], c: [60, 40, 0], d: [0, 40, 0] }, curves: { ab: { from: 'a', to: 'b' }, bc: { from: 'b', to: 'c' }, dc: { from: 'd', to: 'c' }, ad: { from: 'a', to: 'd' } }, patches: { p: { sides: ['ab', 'bc', '-dc', '-ad'] } }, effects: { w: { do: 'displace', amount: 0.1, field: { make: 'waves', count: 3 }, where: { patch: 'p' } } } };
  const film = (most: number) => { const r = recipe({ s: shell }, 1500), made = makeFilm(build(r), planRecipe(r).ok!, r, { id: 'wave', label: 'Wave', seconds: 0.5, loop: true, drives: [{ path: 'parts.s.effects.w.amount', to: [[0, 0.1], [0.25, most], [0.5, 0.1]] }] }); assert.ok(made.ok, JSON.stringify(made.issues)); return made.ok; };
  const flat = film(0.3), steep = film(2.5);
  assert.ok(flat.items.every((i) => i.outcome === 'pass'), JSON.stringify(flat.items));
  const item = steep.items.find((i) => i.name === 'walls');
  assert.ok(item?.outcome === 'fail' && item.issues.some((i) => i.code === 'wall-thin'), JSON.stringify(steep.items));
});

test('the worked example comes out valid, with a turn that close found', () => {
  const r = applyOps(emptyRecipe(), EXAMPLES.hem.ops.filter((o) => o.op !== 'close') as unknown as Op[]), touch = EXAMPLES.hem.ops.find((o) => o.op === 'close') as unknown as { a: string; b: string; path: string; from: number; to: number };
  const found = closeTouch(r, touch, (x) => buildRecipe(x));
  assert.ok(found.ok, JSON.stringify(found.issues));
  (r.parts.hem as any).effects.roll.amount = found.ok.value;
  valid(build(r));
});
