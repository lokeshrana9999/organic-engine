// Runs full builds off the main thread. Fixtures are sent once and kept by key.
import { build } from '../core/index.js';

const fixtures = new Map();

self.onmessage = ({ data }) => {
  if (data.fixture) {
    fixtures.set(data.key, data.fixture);
    return;
  }
  const started = performance.now();
  try {
    const result = build(data.request, fixtures.get(data.key), { validation: 'full' });
    self.postMessage({ id: data.id, result, ms: performance.now() - started });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error?.stack ?? error) });
  }
};
