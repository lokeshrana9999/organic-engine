import { parentPort } from 'node:worker_threads';
import * as campaigns from './campaigns.mjs';
import * as cases from './cases.mjs';

parentPort.on('message', ({ id, job, args }) => {
  try {
    const value = job in campaigns ? campaigns[job](args) : cases[job](args);
    // Case reports carry whole meshes in their runs; the main thread only needs the verdicts.
    if (value?.runs) value.runs = value.runs.map(({ mesh, rest, checks, core, ...run }) => run);
    parentPort.postMessage({ id, value: value?.runs ? { ...value } : value });
  } catch (error) {
    parentPort.postMessage({ id, error: String(error.stack ?? error) });
  }
});
