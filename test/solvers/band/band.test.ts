// A band pulled tight over several supports.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, distanceBetween } from '../../../src/check/index.ts';
import type { Issue, Vec3 } from '../../../src/contract/types.ts';
import { applyOps, EditError, type Op } from '../../../src/engine/edits.ts';
import { cross, dist, dot, len, sub, unit } from '../../../src/math/vec.ts';
import { EXAMPLES } from '../../../src/mcp/examples.ts';
import { makeFilm } from '../../../src/motion/film.ts';
import { buildRecipe, emptyRecipe, planRecipe, type Built, type Recipe } from '../../../src/recipe/index.ts';
import { random } from '../../support.ts';

const recipe = (parts: object): Recipe => ({ ...emptyRecipe(), detail: { edge: 3 }, parts }) as unknown as Recipe;
const built = (parts: object): Built => { const { ok, issues } = buildRecipe(recipe(parts)); assert.ok(ok, JSON.stringify(issues.slice(0, 2))); return ok; };
const valid = (parts: object): Built => { const ok = built(parts), report = check(ok.subject); assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome !== 'pass').flatMap((i) => i.issues).slice(0, 2))); return ok; };
const refused = (parts: object): Issue => { const { ok, issues } = buildRecipe(recipe(parts)); assert.equal(ok, undefined); return issues[0]; };

/** A roller along Y with its middle at [x, _, z]. */
const roller = (x: number, z: number, radius: unknown = 10, more: object = {}) => ({ type: 'tube', base: { position: [x, -20, z], direction: [0, 1, 0] }, length: 40, radius, ...more });
const strap = (over: object[], more: object = {}) => ({ type: 'band', from: [-40, 0, 10], to: [80, 0, 12], across: [0, 1, 0], width: 6, thickness: 0.8, over, ...more });
const two = { a: roller(0, 5), b: roller(40, 20, 8), s: strap([{ part: 'a', side: 'right' }, { part: 'b', side: 'left' }]) };
const OFF = 0.012;

test('over one roller and under the next: valid, on both, and as long as common tangents make it', () => {
  const ok = valid(two), note = ok.notes.find((n) => n.code === 'band-length')!;
  assert.equal(ok.subject.contacts.length, 2);
  for (const part of ['a', 'b']) assert.ok(distanceBetween(ok.mesh, ['s'], [part])!.mm <= 0.02, part);
  // Circles of the middle line: the band turns right round the first and left round the second.
  const A = [0, 5], B = [40, 20], P = [-40, 10], Q = [80, 12], [r, q] = [10.4 + OFF, 8.4 + OFF], ang = (a: number[], b: number[]): number => Math.atan2(b[1] - a[1], b[0] - a[0]), far = (a: number[], b: number[]): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const first = ang(P, A) + Math.asin(r / far(P, A)), middle = ang(A, B) - Math.asin((r + q) / far(A, B)), last = ang(B, Q) + Math.asin(q / far(B, Q));
  const arcs = [r * (first - middle), q * (last - middle)], length = Math.sqrt(far(P, A) ** 2 - r * r) + Math.sqrt(far(A, B) ** 2 - (r + q) ** 2) + Math.sqrt(far(B, Q) ** 2 - q * q) + arcs[0] + arcs[1];
  assert.ok(Math.abs(note.observed! - length) < 0.01, `${note.observed} and ${length} mm`);
  const said = [...note.message.matchAll(/([\d.]+) mm on '/g)].map(([, x]) => Number(x));
  said.forEach((x, i) => assert.ok(Math.abs(x - arcs[i]) < 0.01, `${x} and ${arcs[i]} mm`));
});

test('over a block with rounded edges, more than half way round a roller, and over a part with a hollow in it', () => {
  // A flat solid with its long side along the way, and a shape whose section the band bridges.
  valid({ a: { ...roller(0, 5), section: 'rounded', roundness: 0.5 }, s: strap([{ part: 'a', side: 'right' }]) });
  const wound = valid({ a: roller(0, 0), s: strap([{ part: 'a', side: 'left' }], { from: [-40, 0, -8], to: [-40, 0, 8] }) });
  assert.match(wound.notes.find((n) => n.code === 'band-length')!.message, /over (1[6-9]\d|2\d\d)\.\d degrees/);
  valid({ a: roller(0, 5, 10, { effects: { ribs: { do: 'displace', amount: 0.6, field: { make: 'ribs', count: 5 } } } }), s: strap([{ part: 'a', side: 'right' }]) });
});

test('its slopes, normals and bends are those of its points', () => {
  const c = built(two).carriers.get('s')!, next = random(7), h = 1e-6;
  for (const { id } of c.charts) for (let i = 0; i < 25; i++) {
    const u = 0.02 + 0.96 * next(), v = 0.02 + 0.96 * next(), s = c.evaluate(id, u, v), at = (x: number, y: number) => c.evaluate(id, x, y).point, by = (a: Vec3, b: Vec3): Vec3 => sub(a, b).map((x) => x / (2 * h)) as unknown as Vec3;
    if (id !== 'start' && id !== 'end' && Math.abs((v * 5) % 1 - 0.5) > 0.49) continue;
    assert.ok(dist(s.du, by(at(u + h, v), at(u - h, v))) < 1e-3 * (1 + len(s.du)), `${id} du at ${u}, ${v}`);
    assert.ok(dist(s.dv, by(at(u, v + h), at(u, v - h))) < 1e-3 * (1 + len(s.dv)), `${id} dv at ${u}, ${v}`);
    assert.ok(Math.abs(dot(s.normal, unit(cross(s.du, s.dv)))) > 1 - 1e-6, `${id} normal`);
  }
});

test('one roller moves in a clip while the band stays on both', () => {
  const r = recipe(two), ok = valid(two), got = makeFilm(ok, planRecipe(r).ok!, r, { id: 'm', label: 'Move', seconds: 1, loop: true, drives: [{ path: 'parts.b.base.position.2', to: [[0, 20], [0.5, 14], [1, 20]] }] });
  assert.ok(got.ok, got.issues[0]?.message);
  assert.deepEqual(got.ok.items.filter((i) => i.outcome !== 'pass').flatMap((i) => i.issues), []);
  // Moved so far that the band lies over neither: refused at that moment.
  const gone = makeFilm(ok, planRecipe(r).ok!, r, { id: 'm', label: 'Move', seconds: 1, loop: false, drives: [{ path: 'parts.b.base.position.2', to: [[0, 20], [1, 60]] }] });
  assert.equal(gone.ok, undefined);
  assert.match(gone.issues[0].message, /without touching it/);
});

test('what cannot be: a support out of reach, a cone, two that overlap, a sharp edge, an end off the plane', () => {
  const missed = refused({ ...two, b: roller(40, 40, 8) });
  assert.equal(missed.code, 'support-not-reached');
  // The straight line from the first roller to the end, and the roller above it.
  assert.ok(missed.observed! > 10 && missed.observed! < 25, missed.message);
  const cone = refused({ ...two, a: roller(0, 5, [[0, 8], [1, 12]]) });
  assert.equal(cone.code, 'support-not-square');
  assert.ok(cone.observed! > 0.1 && cone.observed! < 0.5, cone.message);
  assert.equal(refused({ ...two, b: roller(12, 12, 8) }).code, 'route-blocked');
  assert.equal(refused({ ...two, a: roller(-38, 5) }).code, 'route-blocked');
  assert.equal(refused({ ...two, a: roller(0, 14, 0.5), s: strap([{ part: 'a', side: 'right' }], { thickness: 3 }) }).code, 'bends-too-tightly');
  const off = refused({ ...two, s: { ...two.s, to: [80, 1.5, 12] } });
  assert.deepEqual([off.code, off.observed], ['end-outside-plane', 1.5]);
  assert.equal(refused({ ...two, s: strap([{ part: 'nobody', side: 'left' }]) }).code, 'unknown-part');
  assert.equal(refused({ a: strap([{ part: 'b' }]), b: strap([{ part: 'a' }]) }).code, 'grows-in-a-circle');
});

test('renaming a support is followed, and one that is lain on is not taken away by itself', () => {
  const renamed = applyOps(recipe(two), [{ op: 'rename', part: 'a', to: 'drum' }] as Op[]);
  assert.deepEqual(renamed.parts.s.over, [{ part: 'drum', side: 'right' }, { part: 'b', side: 'left' }]);
  assert.throws(() => applyOps(recipe(two), [{ op: 'remove', part: 'b' }] as Op[]), (e) => e instanceof EditError && e.issue.code === 'still-in-use');
});

test('the worked example comes out valid', () => { const r = applyOps(emptyRecipe(), EXAMPLES.belt.ops as unknown as Op[]), { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); assert.ok(check(ok.subject).valid); });
