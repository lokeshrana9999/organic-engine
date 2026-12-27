// The compiled library against the TypeScript formulas it stands in for, and the joins it lays against the checker.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { makeSheet, makeTube, type SheetSpec, type TubeSpec } from '../../src/carriers/index.ts';
import { check, hashSubject } from '../../src/check/index.ts';
import { compiledOf, compiledStrip, compiledUnder, useCompiled } from '../../src/compiled/index.ts';
import type { Carrier, Vec3 } from '../../src/contract/types.ts';
import { manifoldJoin } from '../../src/join/index.ts';
import type { JoinInput } from '../../src/join/types.ts';
import { unite } from '../../src/join/union.ts';
import { surfaceLookup } from '../../src/mesh/index.ts';
import { buildRecipe, emptyRecipe, planRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';
import { SHAPES, built } from '../carriers/shapes.ts';
import { random } from '../support.ts';

after(() => useCompiled(true));
const make = (spec: TubeSpec | SheetSpec, compiled: boolean): Carrier => {
  useCompiled(compiled);
  const carrier = built('radius' in spec ? makeTube(spec) : makeSheet(spec));
  assert.equal(compiledOf(carrier) !== undefined, compiled);
  return carrier;
};

/** Largest difference between two lists of numbers, in shares of their size where that is above 1. */
const apart = (p: readonly number[], q: readonly number[]): number => Math.max(...p.map((x, i) => Math.abs(x - q[i]) / Math.max(1, Math.abs(x))));

test('the file was made from the source beside it', () => {
  const at = new URL('../../native/src/', import.meta.url), hash = createHash('sha256');
  for (const name of readdirSync(at).sort()) hash.update(readFileSync(new URL(name, at)));
  assert.equal(readFileSync(new URL('../../src/compiled/source.sha256', import.meta.url), 'utf8').trim(), hash.digest('hex'), 'run npm run compiled');
});

test('compiled tubes and sheets are the same surfaces as the ones in TypeScript', () => {
  const next = random(41), pick = (a: number, b: number): number => a + (b - a) * next(), point = (r: number, z: number): Vec3 => [pick(-r, r), pick(-r, r), z + pick(-4, 4)];
  for (let round = 0; round < 25; round++) {
    const tube: TubeSpec = { part: 'tube', points: [[0, 0, 0], point(6, 20), point(12, 45), point(12, 70)], radius: round % 2 ? pick(0.3, 2) : [[0, pick(1, 2.5)], [pick(0.3, 0.7), pick(1, 2)], [1, pick(0.4, 1.5)]], ...(round % 3 ? { up: [1, pick(-1, 1), 0] as Vec3 } : {}) };
    const sheet: SheetSpec = {
      part: 'sheet', length: pick(8, 60), width: [[0.1, pick(4, 6)], [0.5, pick(8, 14)], [0.85, pick(5, 7)]], baseRadius: pick(0.3, 0.8), tipRadius: pick(0.2, 0.8), thickness: pick(0.2, 0.5),
      base: { position: point(5, 0), direction: [0.2, pick(-1, 1), 1], facing: [1, 0.1, 0] }, bend: [[0, pick(-20, 20)], [0.5, pick(-60, 60)], [1, pick(-60, 60)]], sway: pick(-20, 20), twist: pick(-40, 40), cup: [[0, 0], [0.5, pick(-50, 50)], [1, 10]],
    };
    for (const spec of [tube, sheet]) {
      const ours = make(spec, true), reference = make(spec, false);
      for (const { id } of ours.charts) for (let i = 0; i < 80; i++) {
        // Borders and poles too, where a formula is most likely to differ.
        const [u, v] = [next(), next()].map((x) => (x < 0.05 ? 0 : x > 0.95 ? 1 : x)), p = ours.evaluate(id, u, v), q = reference.evaluate(id, u, v);
        for (const field of ['point', 'normal', 'du', 'dv', 'curvature'] as const) {
          const gap = apart(p[field], q[field]);
          assert.ok(gap < 1e-9, `${spec.part} ${round} ${id} at ${u}, ${v}: ${field} differs by ${gap}`);
        }
      }
    }
  }
});

test('shapes it does not know keep their own formulas', () => {
  useCompiled(true);
  for (const name of ['oval twisted limb', 'leaf', 'rolled petal', 'flower base', 'torso']) assert.equal(compiledOf(SHAPES[name]()), undefined, name);
  for (const name of ['stem', 'straight stem', 'needle leaf', 'tube widening at both ends']) assert.ok(compiledOf(SHAPES[name]()), name);
});

const STEM: TubeSpec = { part: 'stem', points: [[0, 0, 0], [0.4, 0, 20], [0, 0.3, 40]], radius: 3 }, EDGE = 0.7;
const SIDES: [string, TubeSpec | SheetSpec, number][] = [
  ['a stalk square to its stem', { part: 'side', points: [[1, 0, 20], [8, 0, 20], [16, 0, 23]], radius: 0.9 }, 0.9],
  ['a stalk at a steep slant', { part: 'side', points: [[0.5, 0, 16], [5, 1, 24], [9, 2, 34]], radius: [[0, 1.3], [1, 0.8]] }, 1.1],
  ['the narrow root of a leaf', { part: 'side', length: 24, width: [[0.05, 1.8], [0.25, 1.6], [0.6, 12]], baseRadius: 0.6, tipRadius: 0.4, thickness: 0.9, base: { position: [1.5, 0, 18], direction: [1, 0, 0.5], facing: [-0.5, 0, 1] } }, 0.8],
];
for (const [what, spec, radius] of SIDES) test(`the compiled strip rounds off ${what}, and so does the one in TypeScript`, () => {
  const joined = (compiled: boolean): string => {
    const a = make(STEM, compiled), b = make(spec, compiled), join = { a: 'stem', b: 'side', radius };
    const input: JoinInput = { a: { mesh: a.tessellate(EDGE), carrier: a }, b: { mesh: b.tessellate(EDGE), carrier: b }, join, edge: EDGE };
    if (compiled) {
      // The library must lay it itself: where it gives up, the TypeScript one steps in unseen.
      const loops = unite(input.a, input.b).loops, sides = [a, b].map((c, i) => ({ shape: compiledOf(c)!, mesh: [input.a.mesh, input.b.mesh][i], part: 0 }));
      assert.ok(loops.length && loops.every((loop) => compiledStrip([sides[0], sides[1]], loop, radius, 0.85 * radius, EDGE)));
    }
    const { mesh, issues } = manifoldJoin.join(input) as { mesh?: JoinInput['a']['mesh']; issues: unknown };
    assert.ok(mesh, JSON.stringify(issues));
    const report = check({ mesh, contacts: [], joins: [join], resolve: surfaceLookup([a, b]) });
    assert.ok(report.valid, JSON.stringify(report.items.filter((x) => x.outcome !== 'pass' && x.outcome !== 'skipped')));
    return hashSubject({ mesh, contacts: [], joins: [] });
  };
  assert.equal(joined(true), joined(true));
  joined(false);
});

// ---------------------------------------------------------------- shapes and fields of recipes

type Parts = Record<string, object>;
const recipe = (parts: Parts, vertices = 3000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts: parts as Recipe['parts'] });
function finished(parts: Parts, compiled: boolean, vertices?: number): Built {
  useCompiled(compiled);
  const { ok, issues } = buildRecipe(recipe(parts, vertices));
  assert.ok(ok, JSON.stringify(issues));
  return ok;
}
/** Only the exact shapes, which takes no mesh. */
function shapesOf(parts: Parts, compiled: boolean): Map<string, Carrier> {
  useCompiled(compiled);
  const { ok, issues } = planRecipe(recipe(parts));
  assert.ok(ok, JSON.stringify(issues));
  return ok.carriers;
}
const FIELDS = ['point', 'normal', 'du', 'dv', 'curvature'] as const;
/** Both ways to work out the same recipe, compared at seeded addresses: every exact shape, and the relief on it. */
function agree(what: string, parts: Parts, seed: number, count = 60): void {
  const ours = shapesOf(parts, true), reference = shapesOf(parts, false), next = random(seed), address = (): number[] => [next(), next()].map((x) => (x < 0.05 ? 0 : x > 0.95 ? 1 : x));
  for (const [name, c] of ours) {
    const twin = compiledOf(c), under = compiledUnder(c), other = reference.get(name)!;
    assert.ok(twin && !compiledOf(other), `${what}: '${name}' is not in the library, or not only there`);
    c.charts.forEach(({ id }, chart) => {
      for (let i = 0; i < count; i++) {
        const [u, v] = address(), q = other.evaluate(id, u, v);
        for (const p of [twin.evaluate(chart, u, v), under?.evaluate(chart, u, v)]) if (p) for (const field of FIELDS) {
          const gap = apart(q[field], p[field]);
          assert.ok(gap < 1e-9, `${what}: '${name}' ${id} at ${u}, ${v}: ${field} differs by ${gap}`);
        }
      }
    });
  }
}
/** The same for the relief on a recipe's parts. */
function agreeOnRelief(what: string, parts: Parts, seed: number, count = 180): void {
  agree(what, parts, seed);
  const ours = finished(parts, true), reference = finished(parts, false), next = random(seed);
  assert.ok(ours.layers.length);
  assert.equal(ours.layers.length, reference.layers.length);
  ours.layers.forEach((layer, k) => {
    const other = reference.layers[k];
    for (const { id } of ours.carriers.get(layer.part)!.charts) for (let i = 0; i < count; i++) {
      // Not on a rim or a pole: which of several names such a place goes by is up to rounding, and slopes there differ by name.
      const [u, v] = [next(), next()], p = layer.height(id, u, v), q = other.height(id, u, v), gap = Math.max(Math.abs(p.h - q.h), apart(q.slope, p.slope));
      assert.ok(gap < 1e-9, `${what}: relief on ${id} at ${u}, ${v} differs by ${gap}`);
      if (layer.finer) { const [a, b] = [layer, other].map((l) => l.finer!.edgeAt(id, u, v)); assert.ok(a === b || Math.abs(a - b) < 1e-9, `${what}: wished edge ${a} and ${b}`); }
    }
  });
}
const FLAT = { base: { direction: [1, 0, 0], facing: [0, 0, 1] } }, TUBE = { type: 'tube', length: 90, radius: 8 }, SHEET = { type: 'sheet', outline: 'smooth', length: 80, thickness: 1.4, width: [[0.05, 24], [0.95, 28]], ...FLAT };
const relief = (field: object, where: object = {}, more: object = {}) => ({ do: 'relief', amount: 0.4, field, where, ...more });

test('pipes with a changing section, set ends, bends and moves are the same surfaces in both', () => {
  const next = random(5), pick = (a: number, b: number): number => a + (b - a) * next();
  for (let i = 0; i < 4; i++) agree(`pipe ${i}`, { a: {
    ...TUBE, radius: [[0, pick(6, 9)], [0.4, pick(5, 9)], [1, pick(5, 8)]], section: 'rounded', keep: i % 2 ? 'outline' : 'area', oval: [[0, 1], [0.5, pick(1, 1.8)], [1, pick(1, 1.4)]], roundness: [[0, 1], [0.5, pick(0.4, 1)], [1, 1]],
    effects: { round: { do: 'bend', amount: pick(-90, 90) }, ...(i > 1 ? { swell: { do: 'displace', amount: pick(0.3, 1), field: { make: 'waves', count: 4, direction: pick(0, 90) }, where: { along: [0.2, 0.8] } } } : {}) },
  } }, 10 + i);
  agree('plain tube given by its ends', { a: TUBE }, 21);
});

test('sheets with uneven halves, curls, a one-sided dish and a longer edge are the same surfaces in both', () => {
  agree('lobes', { a: { ...SHEET, width: { left: [[0.1, 12], [0.3, 25], [0.5, 15], [0.8, 20]], right: [[0.1, 10], [0.4, 22], [0.9, 9]] }, effects: { left: { do: 'curl', amount: 60, where: { side: 'left' } }, right: { do: 'curl', amount: -40, where: { side: 'right' } }, dish: { do: 'cup', amount: 20 } } } }, 31);
  agree('ruffle', { a: { ...SHEET, effects: { bend: { do: 'bend', amount: 40 }, turn: { do: 'twist', amount: 30 }, ruffle: { do: 'displace', longer: 1.2, field: { make: 'waves', count: 6 }, where: { side: 'left', along: [0.1, 0.9] } } } } }, 32);
});

test('hollow pipes, and what a hole cuts, are the same surfaces in both', () => {
  agree('open pipe', { a: { ...TUBE, oval: [[0, 1], [0.5, 1.4], [1, 1]], effects: { round: { do: 'bend', amount: 60 } }, hollow: { wall: [[0, 1.5], [1, 1]], open: 'both' } } }, 41);
  agree('one closed end', { a: { ...TUBE, hollow: { wall: 2, open: 'end' } } }, 42);
});

test('patterns, places, stacking and networks are the same relief in both', () => {
  agreeOnRelief('on a pipe', { a: { ...TUBE, effects: {
    waves: relief({ make: 'waves', count: 5 }, { along: [0.2, 0.7] }), rings: relief({ make: 'rings', count: 9 }), bumps: relief({ make: 'bumps', count: 9 }, { around: [20, 160], along: [0.1, 0.9] }),
    rough: relief({ make: 'noise', spacing: 9 }, { along: [0.4, 1] }, { mode: 'larger' }), ribs: relief({ make: 'ribs', count: 9 }, { along: [0.6, 0.9] }, { mode: 'replace', profile: [[0, 1], [1, 0.2]] }),
  } } }, 51);
  agreeOnRelief('on a sheet', { a: { ...SHEET, networks: { net: { make: 'branches', count: 5, width: 2.4 } }, effects: {
    net: relief({ make: 'network', of: 'net' }, { face: 'front' }), edge: relief({ make: 'waves', count: 6 }, { side: 'left', fromEdge: 0.3 }), back: relief({ make: 'noise', spacing: 8 }, { across: [-0.5, 0.5], face: 'back' }),
  } } }, 52);
  agreeOnRelief('inside a pipe', { a: { ...TUBE, hollow: { wall: 2, open: 'end' }, networks: { rings: { make: 'stamps', shape: 'ring', width: 5, count: 5, points: [[0.2, 0], [0.8, 0]] }, line: { make: 'lines', width: 2, lines: { x: { points: [[0.2, 0], [0.5, 60], [0.8, 200]] } } } }, effects: {
    line: relief({ make: 'network', of: 'line' }), inner: relief({ make: 'waves', count: 6 }, { face: 'inner' }), rings: relief({ make: 'network', of: 'rings' }, { face: 'inner' }),
  } } }, 53);
});

test('effects that were never put together before run in the library as they are', () => {
  // A dented and moved oval pipe that is hollow, with noise, a crossing pattern and stamps on it.
  agreeOnRelief('mixed', { a: {
    ...TUBE, section: 'rounded', oval: [[0, 1], [1, 1.5]], hollow: { wall: 1.5, open: 'end' }, networks: { dots: { make: 'stamps', width: 6, count: 4, points: [[0.3, 90], [0.8, 90]] } },
    effects: {
      dent: { do: 'displace', amount: -0.8, field: { make: 'noise', spacing: 30 }, where: { along: [0.2, 0.9], around: [30, 200] } }, sway: { do: 'bend', amount: 50 }, tip: { do: 'move', where: { along: [0.6, 1], soft: 0.3 }, shift: [4, 0, 0] },
      dots: relief({ make: 'network', of: 'dots' }), cross: relief({ make: 'bumps', count: 8 }, { along: [0.1, 0.4] }, { mode: 'larger' }), rough: relief({ make: 'noise', spacing: 7 }, { face: 'inner' }),
    },
  } }, 61);
});

test('a ruffled ribbon, a flattened bent pipe and a hollow pipe are valid with the library and without it', () => {
  const all: Parts = {
    ribbon: { ...SHEET, effects: { bend: { do: 'bend', amount: 40 }, ruffle: { do: 'displace', longer: 1.2, field: { make: 'waves', count: 6 }, where: { side: 'left', along: [0.1, 0.9] } } } },
    pipe: { ...TUBE, section: 'rounded', keep: 'outline', oval: [[0, 1], [0.5, 1.8], [1, 1]], effects: { round: { do: 'bend', amount: 80 } } },
    hollow: { ...TUBE, hollow: { wall: [[0, 1.5], [1, 1]], open: 'both' }, effects: { round: { do: 'bend', amount: 60 } } },
  };
  for (const [name, part] of Object.entries(all)) for (const compiled of [true, false]) {
    const report = check(finished({ [name]: part }, compiled, 12_000).subject);
    assert.ok(report.valid, `${name}, ${compiled ? 'compiled' : 'TypeScript'}: ${JSON.stringify(report.items.filter((x) => x.outcome !== 'pass' && x.outcome !== 'skipped'))}`);
  }
});
