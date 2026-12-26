import { parentPort } from 'node:worker_threads';
import { keepAnswersIn } from '../recipe/answers.ts';
import { TASKS } from './tasks.ts';

parentPort!.on('message', ({ kind, input, cache }: { kind: keyof typeof TASKS; input: never; cache?: string }) => {
  keepAnswersIn(cache);
  try { parentPort!.postMessage({ value: TASKS[kind](input) }); } catch (error) { parentPort!.postMessage({ error: error instanceof Error ? error.stack ?? error.message : String(error) }); }
});
