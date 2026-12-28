// Where material went: the finished shape against the shape at rest.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { CheckReport, CheckSubject, Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { AskError, materialIn } from '../../src/engine/numbers.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { buildRecipe, emptyRecipe, planRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';

const LIMITS = { stretch: 0.02, squeeze: 0.02 };
const built = (parts: Record<string, unknown>, vertices = 8000, more: object = {}): Built => { const { ok, issues } = buildRecipe({ ...emptyRecipe(), detail: { vertices }, parts, ...more } as unknown as Recipe); assert.ok(ok, JSON.stringify(issues)); return ok; };
const flat = (more: object = {}): object => ({ type: 'sheet', base: { direction: [1, 0, 0], facing: [0, 0, 1] }, length: 100, width: [[0.03, 60], [0.97, 60]], outline: 'smooth', thickness: 2, material: LIMITS, ...more });
const codes = (r: CheckReport): string[] => r.items.find((i) => i.name === 'material')!.issues.map((i) => i.code);
const sizes = ({ mesh: { positions: p } }: Built): Vec3 => [0, 1, 2].map((k) => { let lo = Infinity, hi = -Infinity; for (let i = k; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return hi - lo; }) as unknown as Vec3;

test('cloth gathered to 60 mm by five waves of bends keeps its length and passes', () => {
  const recipe = applyOps(emptyRecipe(), EXAMPLES.gathered.ops as unknown as Op[]), { ok, issues } = buildRecipe(recipe);
  assert.ok(ok, JSON.stringify(issues));
  assert.ok(Math.abs(sizes(ok)[0] - 60) < 1.5, `${sizes(ok)}`);
  const r = check(ok.subject), [got] = r.material!;
  assert.equal(r.valid, true, JSON.stringify(r.items.filter((i) => i.outcome === 'fail')));
  assert.ok(Math.abs(got.length!.now / got.length!.rest - 1) < 0.01 && Math.abs(got.length!.rest - 100) < 0.01, JSON.stringify(got.length));
  assert.ok(got.longest!.share < 1.02 && got.shortest!.share > 0.98);
  // The first 30 mm of what it stands on hold about half of the cloth.
  const part = materialIn(ok, 'cloth', { box: { from: [0, -40, -20], to: [30, 40, 20] } });
  assert.ok(Math.abs(part.length!.rest - 50) < 3, JSON.stringify(part.length));
  assert.ok(Math.abs(part.area.rest / materialIn(ok, 'cloth', {}).area.rest - 0.5) < 0.04);
});

test('the same waves made by displace pull it, and fail with the place', () => {
  const b = built({ cloth: flat({ thickness: 1, effects: { waves: { do: 'displace', amount: 6, field: { make: 'waves', count: 5 } } } }) }, 12000), r = check(b.subject), issue = r.items.find((i) => i.name === 'material')!.issues.find((i) => i.code === 'stretched')!;
  assert.equal(r.valid, false);
  // It is steepest where a wave crosses the plane it started from.
  assert.ok(issue.observed! > 0.5 && Math.abs(issue.at![2]) < 1, JSON.stringify(issue));
});

/** Moves the faces of a flat sheet about its middle plane, by a share round each of the given places. */
function swell(s: CheckSubject, places: [Vec3, number][]): CheckSubject {
  const positions = s.mesh.positions.slice(), middle = 0;
  for (let v = 0; v < positions.length / 3; v++) for (const [at, by] of places) if (Math.hypot(positions[3 * v] - at[0], positions[3 * v + 1] - at[1]) < 10) positions[3 * v + 2] = middle + (1 + by) * (positions[3 * v + 2] - middle);
  return { ...s, resolve: undefined, mesh: { ...s.mesh, positions } };
}

test('a patch 20% thinner and another as much thicker keep the volume, and both are found', () => {
  const { subject } = built({ cloth: flat({ material: { ...LIMITS, keepVolume: 0.01 } }) });
  assert.equal(check(subject).valid, true);
  const thin: Vec3 = [30, 0, 0], thick: Vec3 = [70, 0, 0], r = check(swell(subject, [[thin, -0.2], [thick, 0.2]])), { issues } = r.items.find((i) => i.name === 'material')!, at = (code: string): Vec3 => issues.find((i) => i.code === code)!.at!;
  assert.ok(Math.hypot(at('thinned')[0] - 30, at('thinned')[1]) < 11 && Math.hypot(at('swollen')[0] - 70, at('swollen')[1]) < 11, JSON.stringify(issues));
  assert.ok(!codes(r).includes('volume-drifted'));
  const [{ volume, thinnest, thickest }] = r.material!;
  assert.ok(Math.abs(volume!.now / volume!.rest - 1) < 0.002 && Math.abs(thinnest!.share - 0.8) < 0.005 && Math.abs(thickest!.share - 1.2) < 0.005, JSON.stringify(r.material));
  // Both thinner: the total says so too.
  assert.ok(codes(check(swell(subject, [[thin, -0.2], [thick, -0.2]]))).includes('volume-drifted'));
});

test('a pressed solid keeps its volume within 0.1%, and says how far its surface was pulled', () => {
  const plate = (z: number, up: number): object => ({ type: 'sheet', outline: 'smooth', length: 60, width: [[0.05, 60], [0.95, 60]], thickness: 2, base: { position: [-30, 0, z], direction: [1, 0, 0], facing: [0, 0, up] } });
  const b = built({ ball: { type: 'solid', length: 30, sections: [{ at: 0.5, width: 30, height: 30 }], base: { position: [-15, 0, 0], direction: [1, 0, 0] }, press: { plate: 'top', base: 'under' }, material: { keepVolume: 0.001 } }, top: plate(13, -1), under: plate(-13, 1) }, 12000), r = check(b.subject), [got] = r.material!;
  assert.equal(r.valid, true, JSON.stringify(r.items.filter((i) => i.outcome === 'fail')));
  assert.equal(got.volume!.from, 'mesh');
  assert.ok(Math.abs(got.volume!.now / got.volume!.rest - 1) < 0.001 && got.longest!.share > 1.02);
});

test('a bent tube, full or hollow, and a shell of patches at rest differ in nothing from themselves', () => {
  const effects = { bend: { do: 'bend', amount: 120 } }, tight = { stretch: 0.001, squeeze: 0.001, keepArea: 0.001, keepVolume: 0.001 };
  const shell = { type: 'patches', thickness: 2, material: tight, points: { a: [0, 100, 0], b: [40, 100, 0], c: [40, 130, 0], d: [0, 130, 0] }, curves: { ab: { from: 'a', to: 'b', through: [[20, 100, 6]] }, bc: { from: 'b', to: 'c' }, cd: { from: 'c', to: 'd', through: [[20, 130, 6]] }, da: { from: 'd', to: 'a' } }, patches: { one: { sides: ['ab', 'bc', 'cd', 'da'] } } };
  const r = check(built({ full: { type: 'tube', length: 80, radius: 6, effects, material: tight }, hollow: { type: 'tube', base: { position: [0, 50, 0] }, length: 80, radius: 8, hollow: { wall: 2 }, effects, material: tight }, shell }, 9000).subject);
  assert.equal(r.valid, true, JSON.stringify(r.items.filter((i) => i.outcome === 'fail')));
  assert.equal(r.material!.length, 3);
});

test('with a hole and a part on it the volume is an estimate, and a full part has none', () => {
  const on = { knob: { type: 'tube', on: { part: 'cloth', at: 0.3 }, length: 10, radius: 3 }, hole: { type: 'hole', on: { part: 'cloth', at: 0.7 }, radius: 5 } };
  const r = check(built({ cloth: flat({ material: { ...LIMITS, keepVolume: 0.01 } }), ...on }).subject);
  assert.deepEqual([r.valid, r.material![0].volume!.from], [true, 'sections'], JSON.stringify(r.items.filter((i) => i.outcome === 'fail')));
  const full = check(built({ post: { type: 'tube', length: 60, radius: 8, material: { keepVolume: 0.01 } }, knob: { type: 'tube', on: { part: 'post', at: 0.5 }, angle: 90, length: 14, radius: 3 } }).subject);
  assert.deepEqual([full.valid, codes(full)], [false, ['volume-unknown']]);
});

test('what is written wrong is said, and the hash knows the shape at rest', () => {
  assert.equal(planRecipe({ ...emptyRecipe(), parts: { cloth: flat({ material: {} }) } }).issues[0].code, 'missing');
  const b = built({ cloth: flat(), other: flat({ base: { position: [0, 100, 0] }, material: undefined }) }, 3000), { subject } = b, [rest] = subject.rest!;
  assert.throws(() => materialIn(b, 'other', {}), AskError);
  assert.notEqual(check(subject).subjectHash, check({ ...subject, rest: [{ ...rest, stretch: 0.03 }] }).subjectHash);
  for (const wrong of [{ ...rest, at: rest.at.slice(1) }, { ...rest, part: 'none' }, { ...rest, squeeze: NaN }]) assert.deepEqual(codes(check({ ...subject, rest: [wrong] })), ['bad-declaration']);
});
