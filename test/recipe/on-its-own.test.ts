// A part that lies down on the part it grows from: allowed between two named places, and nowhere else.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { buildRecipe, emptyRecipe, planRecipe, type Built, type ClipSpec, type Recipe } from '../../src/recipe/index.ts';

const hatch = (...more: object[]): Recipe => applyOps(applyOps(emptyRecipe(), EXAMPLES.hatch.ops as unknown as Op[]), more as unknown as Op[]);
const made = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; };
const failed = (b: Built): Record<string, string[]> => Object.fromEntries(check(b.subject).items.filter((i) => !['pass', 'skipped'].includes(i.outcome)).map((i) => [i.name, i.issues.map((x) => x.code)]));

test('a flap lies on the plate it grows from, and 0.1 mm deeper or without the rule it does not pass', () => {
  const built = made(hatch()), got = check(built.subject);
  assert.ok(got.valid, JSON.stringify(got.items.filter((i) => !['pass', 'skipped'].includes(i.outcome)).map((i) => i.issues[0])));
  assert.deepEqual(got.contacts.map((c) => [c.places, c.state]), [[['cover', 'under'], 'resting']]);
  assert.equal(got.rules![0].state, 'kept');
  assert.ok(built.subject.places!.find((p) => p.id === 'under')!.areas.some((a) => a.chart === 'rim.0'), 'all of a shell takes in its rim');
  assert.ok(got.rules![0].coveredMm2! > 100);
  // The same mesh with what lies flat pushed down, and once more without a word about what may touch.
  const { mesh } = built.subject, positions = mesh.positions.slice(), flap = mesh.parts.findIndex((p) => p.name === 'flap');
  for (let v = 0; v < mesh.vertexPart.length; v++) { const [x, z] = [positions[3 * v], positions[3 * v + 2]]; if (mesh.vertexPart[v] === flap && x < 1 && z > 0) positions[3 * v + 2] -= 0.1; }
  const deep = check({ ...built.subject, mesh: { ...mesh, positions } });
  assert.ok(deep.items.find((i) => i.name === 'self-crossing')!.issues.some((i) => i.code === 'penetration' && i.observed! > 0.05 && i.parts.join() === 'flap,plate'), JSON.stringify(deep.items.filter((i) => i.outcome === 'fail')));
  const { rules: _, touches: __, ...bare } = built.subject;
  assert.deepEqual(failed({ ...built, subject: bare as Built['subject'] }).penetration, ['undeclared-contact']);
});

test('what grows on either and ends inside the other is found, though it meets nothing', () => {
  for (const add of [
    { op: 'add', part: 'knob', spec: { type: 'tube', angle: 90, on: { part: 'flap', at: 0.75, face: 'front' }, length: 1, radius: 0.8 } },
    { op: 'add', part: 'peg', spec: { type: 'tube', angle: 90, on: { part: 'plate', patch: 'near', at: 0.5, across: 0 }, length: 1, radius: 0.8 } },
  ]) {
    const got = check(made(hatch(add)).subject), deep = got.items.find((i) => i.name === 'self-crossing')!.issues.find((i) => i.code === 'penetration');
    assert.ok(!got.valid && deep && deep.observed! > 0.1, `${add.part}: ${JSON.stringify(deep)}`);
  }
});

test('without two places the rule is refused', () => {
  const { issues } = buildRecipe(hatch({ op: 'set', path: 'rules', value: [{ name: 'shut', a: 'cover', b: 'plate', is: 'must' }] }));
  assert.equal(issues[0].code, 'grown-together');
  assert.match(issues[0].hint!, /place on each/);
});

test('a clip that lifts it is certified all the way', () => {
  const r = hatch({ op: 'set', path: 'rules.0.during', value: { clip: 'lift', from: 0, to: 0.1 } }), clip = { id: 'lift', label: 'Lift', seconds: 0.4, loop: false, drives: [{ path: 'parts.flap.effects.over.amount', to: [[0, 140], [0.1, 140], [0.4, 130]] }] } as ClipSpec, film = makeFilm(made(r), planRecipe(r).ok!, r, clip);
  assert.ok(film.ok, JSON.stringify(film.issues));
  assert.deepEqual(film.ok.items.filter((i) => !['pass', 'skipped'].includes(i.outcome)).map((i) => [i.name, i.issues[0]?.message]), []);
});

test('a sheet on a line stands in the middle of it, whichever way the line runs', () => {
  for (const turned of [false, true]) {
    const recipe = hatch(), { points } = recipe.parts.plate as unknown as { points: Record<string, number[]> };
    if (turned) for (const p of Object.values(points)) { p[0] = -p[0]; p[1] = -p[1]; }
    const at = planRecipe(recipe).ok!.carriers.get('flap')!.evaluate('front', 0.5, 0.8).point;
    assert.ok(Math.abs(at[1]) < 1e-6, `${at}`);
  }
});
