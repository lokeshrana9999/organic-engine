// Inspection off the main thread. Imports the public inspector only, never the generator.
import { inspect } from '../src/inspect/index.js';
import { inspectInterval, inspectTrajectory } from '../src/inspect/interval.js';
import { defaultPolicy } from '../src/core/snapshot.js';

self.onmessage = ({ data }) => {
  const { id, kind, payload } = data, t0 = performance.now();
  try {
    let result;
    if (kind === 'inspect') result = inspect(payload.snapshot, defaultPolicy(payload.snapshot, payload.policy));
    else if (kind === 'interval') {
      const { frames, motion, policy } = payload, use = defaultPolicy(frames[0].snapshot, policy);
      result = frames.length === 2 && frames[0].t === 0 && frames[1].t === 1
        ? inspectInterval(frames[0].snapshot, frames[1].snapshot, use, motion)
        : inspectTrajectory(frames, use, motion);
    } else throw new Error(`unknown job ${kind}`);
    self.postMessage({ id, ok: true, result, ms: performance.now() - t0 });
  } catch (error) {
    self.postMessage({ id, ok: false, error: error?.message ?? String(error), ms: performance.now() - t0 });
  }
};
