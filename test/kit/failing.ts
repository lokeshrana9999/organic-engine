// Recipes that go wrong today, cut down to the least that still does. Each file in `failing/` says what is wrong and what is
// wanted. `today` holds what the engine answers now: node test/kit/failing.ts writes it again, for a person to read.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { movement } from '../../src/engine/numbers.ts';
import { TASKS, type Question } from '../../src/jobs/tasks.ts';
import { emptyRecipe } from '../../src/recipe/index.ts';
import { judge } from './worker.ts';

export interface Today { outcome: string; codes: string[]; answers?: unknown[]; moved?: Record<string, number> }
export interface Failing { what: string; wanted: string; issue: number; ops: Op[]; /** A second edit, of which the moved distances are asked. */ then?: Op[]; ask?: Question[]; today: Today }

const FOLDER = new URL('./failing/', import.meta.url), file = (name: string): URL => new URL(`${name}.json`, FOLDER);
export const NAMES = readdirSync(FOLDER).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
export const readCase = (name: string): Failing => JSON.parse(readFileSync(file(name), 'utf8')) as Failing;

export function askNow({ ops, then, ask = [] }: Failing): Today {
  const first = applyOps(emptyRecipe(), ops), recipe = then ? applyOps(first, then) : first, { outcome, codes, answers } = judge(recipe, ask);
  const [a, b] = [first, recipe].map((r) => TASKS.shapes({ recipe: r }));
  // Three digits, and no dust from rounding: these are records of what is wrong, not marks.
  const short = (_: string, x: unknown): unknown => (typeof x === 'number' ? (Math.abs(x) < 1e-6 ? 0 : Number(x.toPrecision(3))) : x);
  return JSON.parse(JSON.stringify({ outcome, codes, ...(ask.length ? { answers } : {}), ...(then && 'places' in a && 'places' in b ? { moved: movement(a.places, b.places) } : {}) }, short)) as Today;
}

if (import.meta.main) for (const name of NAMES) {
  const c = readCase(name), today = askNow(c), text = readFileSync(file(name), 'utf8').replace(/,\s*"today": .*\n\}\s*$/s, '\n}').trimEnd();
  writeFileSync(file(name), `${text.slice(0, -1).trimEnd()},\n "today": ${JSON.stringify(today)}\n}\n`);
  console.log(`${name}: ${JSON.stringify(today)}`);
}
