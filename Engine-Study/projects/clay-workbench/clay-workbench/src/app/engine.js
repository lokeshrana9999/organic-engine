// Client side of the host. Same promise interface whether the work happens in a module worker, in a worker made from
// inlined source (single-file build), or on the main thread because the page is not allowed to start workers.
export async function createEngine(onBusy) {
  const port = await openWorker() ?? await openLocal();
  const waiting = new Map();
  let next = 1, active = 0, previewBusy = false, previewNext = null;

  port.listen(({ id, value, error }) => {
    const w = waiting.get(id);
    waiting.delete(id);
    if (error) w.reject(Object.assign(new Error(error.message), { hostStack: error.stack }));
    else w.resolve(value);
  });
  const send = (name, args) => new Promise((resolve, reject) => { const id = next++; waiting.set(id, { resolve, reject }); port.post({ id, name, args }); });

  return {
    mode: port.mode,
    async call(name, args) {
      active++; onBusy(active);
      try { return await send(name, args); } finally { active--; onBusy(active); }
    },
    quiet: send,
    // Latest wins: at most one preview is being computed and one is waiting, so dragging never builds a backlog.
    preview(args, done) {
      if (previewBusy) { previewNext = [args, done]; return; }
      previewBusy = true;
      send('preview', args).then(done, (e) => done({ failed: { status: 'numerical-failure', message: e.message } })).finally(() => {
        previewBusy = false;
        if (previewNext) { const [a, d] = previewNext; previewNext = null; this.preview(a, d); }
      });
    },
    dropPreview() { previewNext = null; },
    get idle() { return waiting.size === 0 && !previewNext; },
  };
}

async function openWorker() {
  try {
    const inlined = document.getElementById('worker-source');
    let worker, url;
    if (inlined) {
      url = URL.createObjectURL(new Blob([inlined.textContent], { type: 'text/javascript' }));
      worker = new Worker(url);
    } else worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    const alive = await new Promise((resolve) => {
      // Blocked workers may throw, fire an error event, or stay silent, depending on the sandbox.
      const timer = setTimeout(() => resolve(false), 6000);
      worker.onerror = (e) => { e.preventDefault?.(); clearTimeout(timer); resolve(false); };
      worker.onmessage = () => { clearTimeout(timer); resolve(true); };
      worker.postMessage({ id: 0, name: 'ping' });
    });
    if (url) URL.revokeObjectURL(url);
    if (!alive) { worker.terminate(); return null; }
    return { mode: 'worker', post: (m) => worker.postMessage(m), listen: (fn) => { worker.onmessage = (e) => fn(e.data); } };
  } catch {
    return null;
  }
}

async function openLocal() {
  const { createHost } = await import('./host.js');
  const host = createHost();
  let listener;
  return {
    mode: 'main-thread',
    listen: (fn) => { listener = fn; },
    // A frame passes first so that the progress hint is painted before the thread is occupied.
    post: ({ id, name, args }) => setTimeout(() => {
      try { const { transfer, ...value } = host(name, args); listener({ id, value }); } catch (error) { listener({ id, error: { message: error.message, stack: error.stack } }); }
    }, name === 'preview' ? 0 : 30),
  };
}
