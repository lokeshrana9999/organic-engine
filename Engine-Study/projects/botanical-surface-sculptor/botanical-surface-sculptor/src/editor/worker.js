import { createHandler } from './engineHandler.js';

const handle = createHandler();
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ id: data.id, value: handle(data) });
  } catch (err) {
    self.postMessage({ id: data.id, error: String(err?.message ?? err) });
  }
};
self.postMessage({ ready: true });
