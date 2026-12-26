// Runs jobs one after another in threads that can be stopped. A job that takes longer than its limit is ended with its
// thread and counts as failed (D20); the next one starts in a fresh thread.
import { Worker } from 'node:worker_threads';
import type { Tasks } from './tasks.ts';

export const FIVE_MINUTES = 300_000;
export class JobStopped extends Error {}

/** The most processor cores the engine uses at a time, by the owner's rule. */
export const CORES = 4;
/** Threads at work in all pools together. The engine's own thread, which serves agents and the viewer, takes the last core. */
export const CREW = CORES - 1;

/** Room for short-lived objects, MB a thread. The shapes make very many; with Node's own small room clearing it up takes a quarter of the time. */
const YOUNG = 192;

interface Job { kind: string; input: unknown; limit: number; cache?: string; done(value: unknown): void; failed(error: Error): void; signal?: AbortSignal }

export class Pool {
  private readonly idle: Worker[] = [];
  private readonly queue: Job[] = [];
  private readonly all = new Set<Worker>();
  private busy = 0;
  private readonly size: number;
  /** `first`: gets a free core before the other pools do. */
  constructor(size = 1, first = false) { this.size = size; if (first) Pool.pools.unshift(this); else Pool.pools.push(this); }

  private static working = 0;
  private static readonly pools: Pool[] = [];

  /** `cache`: the asset's folder for work that need not be done again. */
  run<K extends keyof Tasks>(kind: K, input: Parameters<Tasks[K]>[0], { limit = FIVE_MINUTES, cache, signal }: { limit?: number; cache?: string; signal?: AbortSignal } = {}): Promise<ReturnType<Tasks[K]>> {
    return new Promise((done, failed) => { this.queue.push({ kind, input, limit, cache, done: done as Job['done'], failed, signal }); this.next(); });
  }

  private next(): void {
    if (this.busy >= this.size || Pool.working >= CREW || !this.queue.length) return;
    const job = this.queue.shift()!;
    if (job.signal?.aborted) { job.failed(new JobStopped('No longer needed.')); this.next(); return; }
    let worker = this.idle.pop();
    if (!worker) { worker = new Worker(new URL('./worker.ts', import.meta.url), { resourceLimits: { maxYoungGenerationSizeMb: YOUNG } }); this.all.add(worker); }
    const mine = worker;
    this.busy++;
    Pool.working++;
    const end = (keep: boolean): void => {
      clearTimeout(timer);
      mine.off('message', answered).off('error', broken).off('exit', left);
      job.signal?.removeEventListener('abort', dropped);
      this.busy--;
      Pool.working--;
      if (keep) this.idle.push(mine); else { this.all.delete(mine); mine.on('error', () => {}); void mine.terminate(); }
      for (const pool of Pool.pools) pool.next();
    };
    const dropped = (): void => { end(false); job.failed(new JobStopped('No longer needed.')); };
    const timer = setTimeout(() => { end(false); job.failed(new JobStopped(`The job was stopped after ${Math.round(job.limit / 1000)} s.`)); }, job.limit);
    job.signal?.addEventListener('abort', dropped, { once: true });
    const answered = ({ value, error }: { value?: unknown; error?: string }): void => { end(true); if (error) job.failed(new Error(error)); else job.done(value); };
    const broken = (error: Error): void => { end(false); job.failed(error); };
    const left = (code: number): void => { end(false); job.failed(new Error(`The worker ended with code ${code}.`)); };
    mine.on('message', answered).on('error', broken).on('exit', left);
    mine.postMessage({ kind: job.kind, input: job.input, cache: job.cache });
  }

  async close(): Promise<void> {
    if (Pool.pools.includes(this)) Pool.pools.splice(Pool.pools.indexOf(this), 1);
    for (const job of this.queue.splice(0)) job.failed(new JobStopped('No longer needed.'));
    await Promise.all([...this.all].map((w) => w.terminate())); this.all.clear();
    this.idle.length = 0;
  }
}
