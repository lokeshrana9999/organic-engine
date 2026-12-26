import { parentPort } from 'node:worker_threads';
import { TASKS } from './tasks.ts';

parentPort!.on('message', ({ kind, input }: { kind: keyof typeof TASKS; input: never }) => {
  try { parentPort!.postMessage({ value: TASKS[kind](input) }); } catch (error) { parentPort!.postMessage({ error: error instanceof Error ? error.stack ?? error.message : String(error) }); }
});
