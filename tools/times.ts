// Seconds that builds of different kinds take, for research/10-speed.md: node tools/times.ts [runs] [name ...]
// Each run is a first build in a process of its own, so nothing is kept from the one before.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { check } from '../src/check/index.ts';
import { useCompiled } from '../src/compiled/index.ts';
import { buildRecipe, emptyRecipe, type Recipe } from '../src/recipe/index.ts';

const parts = (p: Record<string, unknown>, vertices = 40_000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts: p as Recipe['parts'] });
const flat = { base: { direction: [1, 0, 0], facing: [0, 0, 1] } }, tube = { type: 'tube', length: 120, radius: 8 };

export const BUILDS: Record<string, () => Recipe> = {
  'finished plant': () => JSON.parse(readFileSync(new URL('../test/locked/recipes/finished-plant.json', import.meta.url), 'utf8')) as Recipe,
  'lobed sheet with curl': () => parts({ a: {
    type: 'sheet', outline: 'smooth', length: 90, thickness: 1, ...flat, width: { left: [[0.1, 14], [0.3, 28], [0.45, 16], [0.65, 24], [0.9, 8]], right: [[0.1, 12], [0.35, 24], [0.5, 15], [0.7, 26], [0.9, 9]] },
    effects: { left: { do: 'curl', amount: 60, where: { side: 'left' } }, right: { do: 'curl', amount: -40, where: { side: 'right' } }, dish: { do: 'cup', amount: 25 } },
  } }),
  'pipe with a changing section': () => parts({ a: { ...tube, section: 'rounded', keep: 'outline', oval: [[0, 1], [0.5, 1.8], [1, 1]], roundness: [[0, 1], [0.5, 0.4], [1, 1]], effects: { round: { do: 'bend', amount: 80 } } } }),
  'ruffled sheet': () => parts({ a: {
    type: 'sheet', outline: 'smooth', length: 120, width: [[0.05, 26], [0.95, 26]], thickness: 1, ...flat,
    effects: { bend: { do: 'bend', amount: 40 }, ruffle: { do: 'displace', longer: 1.3, field: { make: 'waves', count: 7 }, where: { side: 'left', along: [0.1, 0.9] } } },
  } }),
  'sheet with a network': () => parts({ a: {
    type: 'sheet', outline: 'smooth', length: 80, width: [[0.1, 30], [0.5, 80], [0.85, 90]], thickness: 1.6, ...flat,
    networks: { ribs: { make: 'branches', count: 7, width: 2.4 } }, effects: { dish: { do: 'cup', amount: 25 }, ribs: { do: 'relief', amount: 0.6, field: { make: 'network', of: 'ribs' }, where: { face: 'front' } } },
  } }),
  'hollow pipe': () => parts({ a: { ...tube, length: 80, oval: [[0, 1], [0.5, 1.5], [1, 1]], effects: { round: { do: 'bend', amount: 80 } }, hollow: { wall: [[0, 1.5], [1, 1]], open: 'both' } } }),
  'pipe joined to a pipe': () => parts({
    a: { ...tube, section: 'rounded', oval: 1.4, effects: { round: { do: 'bend', amount: 50 } } },
    b: { type: 'tube', on: { part: 'a', at: 0.5 }, angle: 60, radius: 4, length: 40, effects: { lean: { do: 'bend', amount: 30 } } },
  }),
  'slanted hole in a round wall': () => parts({ p: { type: 'tube', length: 80, radius: 14, hollow: { wall: 3, open: 'both' } }, h: { type: 'hole', on: { part: 'p', at: 0.5 }, radius: 4, angle: 30 } }),
  'packed rings, 24 sheets': () => parts({ r: { type: 'packed-rings', opening: 0.5, rings: [40, 36].map((length) => ({ count: 12, length, width: [[0.02, 4.5], [0.35, 10], [0.95, 5]] })) } }),
};

const [first, ...names] = process.argv.slice(2);
if (first === 'one') {
  if (process.env.COMPILED === 'off') useCompiled(false);
  const recipe = BUILDS[names[0]](), start = performance.now(), { ok, issues } = buildRecipe(recipe);
  if (!ok) throw new Error(JSON.stringify(issues).slice(0, 600));
  const seconds = (performance.now() - start) / 1000, report = check(ok.subject);
  console.log(JSON.stringify({ seconds, vertices: ok.subject.mesh.positions.length / 3, valid: report.valid }));
} else for (const name of names.length ? names : Object.keys(BUILDS)) {
  const runs = Array.from({ length: Number(first ?? 3) }, () => JSON.parse(execFileSync(process.execPath, [new URL(import.meta.url).pathname, 'one', name], { encoding: 'utf8' })) as { seconds: number; vertices: number; valid: boolean });
  console.log(`${name}: ${runs.map((r) => r.seconds.toFixed(2)).join(', ')} s, ${runs[0].vertices} vertices, ${runs.every((r) => r.valid) ? 'valid' : 'NOT VALID'}`);
}
