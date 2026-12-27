// Sweeps: every setting of an object at three mesh densities, in one table of numbers and verdicts.
import { Worker } from 'node:worker_threads';
import { CREW } from '../../src/jobs/pool.ts';
import type { Question } from '../../src/jobs/tasks.ts';
import type { Recipe } from '../../src/recipe/index.ts';
import type { Judged } from './worker.ts';

export interface Sweep {
  /** By name: smallest, default, largest, asymmetric, mirrored, mixed and whatever else the object has. */ settings: Readonly<Record<string, Recipe>>;
  /** Vertices: coarse, middle, fine. */ densities: readonly [number, number, number];
  /** Asked of every one that builds. */ ask?: readonly Question[];
  /** Threads at work, at most and by default 3: with this one that makes 4 cores. */ threads?: number;
  /** Longest time for one row. */ seconds?: number;
}
export interface Row extends Judged { setting: string; density: number }

/** Runs the lot in threads, on at most 4 cores together with this one. The rows come in the order of the settings, whichever ends first. */
export async function sweep({ settings, densities, ask = [], threads = CREW, seconds = 600 }: Sweep): Promise<Row[]> {
  const jobs = Object.entries(settings).flatMap(([setting, recipe]) => densities.map((density) => ({ setting, density, recipe: { ...recipe, detail: { ...recipe.detail, vertices: density } } }))), rows: Row[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(CREW, threads, jobs.length) }, async () => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url));
    try {
      while (next < jobs.length) {
        const i = next++, { setting, density, recipe } = jobs[i];
        let timer: NodeJS.Timeout | undefined;
        const said = await new Promise<{ judged?: Judged; error?: string }>((done, failed) => {
          worker.once('message', done).once('error', failed).once('exit', (code) => { failed(new Error(`${setting} at ${density}: the thread ended with code ${code}`)); });
          timer = setTimeout(() => { failed(new Error(`${setting} at ${density}: stopped after ${seconds} s`)); }, 1000 * seconds);
          worker.postMessage({ recipe, questions: ask });
        }).finally(() => { clearTimeout(timer); for (const event of ['message', 'error', 'exit']) worker.removeAllListeners(event); });
        if (!said.judged) throw new Error(`${setting} at ${density}: ${said.error}`);
        const wrong = said.judged.answers.find((a) => typeof a === 'object' && a !== null && 'error' in a);
        if (wrong) throw new Error(`${setting} at ${density}: ${(wrong as { error: string }).error}`);
        rows[i] = { setting, density, ...said.judged };
      }
    } finally { await worker.terminate(); }
  }));
  return rows;
}

/** Moments of a movement from 0 to 1, there and back: `count` evenly spaced each way, and more close to the times at which something touches. */
export function poses(events: readonly number[] = [], count = 21, close = 0.02): { there: number[]; back: number[] } {
  if (count < 21) throw new Error('at least 21 poses each way');
  const there = [...new Set([...Array.from({ length: count }, (_, i) => i / (count - 1)), ...events.flatMap((e) => [-1, -0.5, -0.25, 0, 0.25, 0.5, 1].map((s) => e + s * close))])].filter((x) => x >= 0 && x <= 1).sort((a, b) => a - b);
  return { there, back: [...there].reverse() };
}

/** The table for people: a line for each setting and density. `read` picks the numbers out of the answers. */
export function table(rows: readonly Row[], read: Readonly<Record<string, (r: Row) => number | string>> = {}): string {
  const names = Object.keys(read), line = (cells: readonly (string | number)[]): string => `| ${cells.join(' | ')} |`;
  return [line(['setting', 'density', 'vertices', 'verdict', ...names]), line(Array(4 + names.length).fill('---')), ...rows.map((r) => line([r.setting, r.density, r.vertices, r.codes.length ? `${r.outcome}: ${r.codes.join(', ')}` : r.outcome, ...names.map((n) => (r.outcome === 'refused' ? '' : read[n](r)))]))].join('\n');
}
