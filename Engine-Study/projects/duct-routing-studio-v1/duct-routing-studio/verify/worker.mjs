import { parentPort } from 'node:worker_threads';
import { TASKS } from './work.mjs';
parentPort.on('message', ({ task, args }) => parentPort.postMessage({ result: TASKS[task](args) }));
