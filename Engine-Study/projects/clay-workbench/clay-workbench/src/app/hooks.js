// Test hooks. Nothing in the core or the scripts depends on them; the browser smoke test does.
export function installHooks(ctx) {
  const { app, viewport, engine, timing } = ctx;
  const quantile = (list, q) => { const a = [...list].sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.ceil(q * a.length) - 1)] : null; };
  const summary = (list) => ({ n: list.length, p50: quantile(list, 0.5), p95: quantile(list, 0.95), worst: list.length ? Math.max(...list) : null });
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const idle = async () => { do { await new Promise((r) => setTimeout(r, 20)); } while (!engine.idle || ctx.pending || app.state.busy || viewport.frame || viewport.hold); };
  window.__clay = Object.freeze({
    ready: app.boot,
    get state() { const { report, request, ...rest } = app.state; return JSON.parse(JSON.stringify({ ...rest, request, status: report?.status, displays: report?.displays, checks: report?.checks, engine: engine.mode, camera: viewport.rig.state() })); },
    get hash() { return { ...app.state.hash }; },
    get counts() { return JSON.parse(JSON.stringify(app.state.counts ?? null)); },
    get pending() { return ctx.pending; },
    get dragging() { return Boolean(ctx.drag); },
    // What is actually in the draw buffers, so a stale view cannot pass as a changed mesh.
    drawn(which = 'A') {
      const d = viewport.displays[which];
      let sum = 0, topo = 0;
      for (let i = 0; i < d.pos.length; i++) sum = (sum * 31 + Math.round(d.pos[i] * 1e6)) % 2147483647;
      for (const i of d.mesh.indices) topo = (topo * 31 + i) % 2147483647;
      return { triangles: d.faces, positions: sum, topology: topo };
    },
    commands: app.commands,
    open: (entry) => app.commands.openEntry(entry),
    openJSON: (json, name) => app.commands.openJSON(json, name),
    idle,
    project(point) { const v = viewport.center.clone().fromArray(point), p = viewport.rig.project(v), r = viewport.canvas.getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; },
    pick(x, y) { const r = viewport.canvas.getBoundingClientRect(), hit = viewport.pick(x - r.left, y - r.top); return hit && { which: hit.which, face: hit.face, component: hit.component, point: hit.point.toArray() }; },
    async paint(points, tool = 'groove') {
      app.commands.setTool(tool);
      const r = viewport.canvas.getBoundingClientRect(), hits = points.map(([x, y]) => viewport.pick(x - r.left, y - r.top));
      if (!hits[0]) return false;
      ctx.handlers.paintStart(hits[0]);
      for (const hit of hits.slice(1)) { ctx.handlers.paintMove(hit); await frame(); }
      await ctx.handlers.paintEnd(false);
      await idle();
      return true;
    },
    // Submit is the page's own cost per frame, draw runs until a GPU fence signals, and presentation is the spacing
    // of consecutive animation frames while orbiting.
    async measureFrames(n = 60) {
      const start = viewport.rig.state(), submit = [], present = [], draw = [], turn = (i) => { viewport.rig.yaw = start.yaw + 6 * Math.sin(i / 8); };
      let last = null;
      for (let i = 0; i < n + 3; i++) {
        turn(i); viewport.stats.draw.length = 0; viewport.invalidate();
        const t = await frame();
        if (i >= 3) { submit.push(viewport.stats.draw.at(-1)); present.push(t - last); }
        last = t;
      }
      await frame(); await frame();
      for (let i = 0; i < n; i++) { turn(i); const ms = await viewport.drawAndWait(); if (i >= 3) draw.push(ms); await frame(); }
      viewport.rig.setState(start); viewport.invalidate();
      return { submitMs: summary(submit), drawMs: summary(draw), presentationMs: summary(present), viewport: [viewport.width, viewport.height, viewport.renderer.getPixelRatio()] };
    },
    timing: () => ({ build: timing.build, host: timing.host, previewRoundTripMs: summary(timing.previewLatency), previewInWorkerMs: summary(timing.previewCore) }),
    clearTiming() { timing.previewLatency.length = timing.previewCore.length = 0; },
    renderer: () => { const gl = viewport.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); },
  });
}
