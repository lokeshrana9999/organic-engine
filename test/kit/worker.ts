// One thread of a sweep: builds a recipe, has the checker judge it and asks for numbers.
import { parentPort } from 'node:worker_threads';
import { check } from '../../src/check/index.ts';
import { TASKS, type Question } from '../../src/jobs/tasks.ts';
import { buildRecipe, planRecipe, type Recipe } from '../../src/recipe/index.ts';
import { outcomeOf, type Outcome } from './fixture.ts';

export interface Judged { outcome: Outcome; codes: string[]; vertices: number; answers: unknown[]; ms: { solve: number; build: number; check: number } }

/** The solvers run while the parts are laid out, which `planRecipe` does alone; `buildRecipe` then lays them out again and makes the mesh. */
export function judge(recipe: Recipe, questions: Question[]): Judged {
  const clock = <T>(work: () => T): [T, number] => { const start = performance.now(), got = work(); return [got, Math.round(performance.now() - start)]; };
  const [, solve] = clock(() => planRecipe(recipe)), [made, build] = clock(() => buildRecipe(recipe));
  if (!made.ok) return { outcome: 'refused', codes: [...new Set(made.issues.map((i) => i.code))], vertices: 0, answers: [], ms: { solve, build, check: 0 } };
  const [report, checking] = clock(() => check(made.ok!.subject)), got = questions.length ? TASKS.measure({ recipe, questions }) : { answers: [] };
  return { outcome: outcomeOf(report), codes: [...new Set(report.items.flatMap((i) => i.issues.map((x) => x.code)))], vertices: made.ok.mesh.positions.length / 3, answers: 'answers' in got ? got.answers : [], ms: { solve, build, check: checking } };
}

parentPort?.on('message', ({ recipe, questions }: { recipe: Recipe; questions: Question[] }) => {
  try { parentPort!.postMessage({ judged: judge(recipe, questions) }); } catch (error) { parentPort!.postMessage({ error: error instanceof Error ? error.stack ?? error.message : String(error) }); }
});
