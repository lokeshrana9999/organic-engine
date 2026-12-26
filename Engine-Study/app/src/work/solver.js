// Preview solver. Always answers the newest request and drops the ones it replaced.
import { solve, normalsOf } from '../core/model.js';
import { mapJobs } from '../ui/heights.js';
let waiting = null, busy = false, jobs = [];
onmessage = (e) => { waiting = e.data; if (!busy) run(); };
function run() {
  busy = true; setTimeout(() => {
    const q = waiting; waiting = null; if (!q) { paintNext(); return; }
    try {
      const t = performance.now(), m = solve(q.recipe); if (!m.X) postMessage({ id: q.id, hash: m.hash, status: m.status, issues: m.issues, recipe: q.recipe, ms: performance.now() - t });
      else {
        const planted = Object.values(q.recipe.fixtures).some(Boolean), X = Float64Array.from(m.X), N = Float32Array.from(m.N && !planted ? m.N : normalsOf(m.X, m.T.triangles)); jobs = mapJobs(q.recipe);
        const L = m.stage.leaf['R-1'], W = m.W, line = Array.from({ length: 41 }, (_, i) => W.frameAt(i / 40)), flip = q.recipe.mirror ? (p) => [-p[0], p[1], p[2]] : (p) => p, P = m.P, sw = (o) => (q.recipe.mirror ? { L: o.R, R: o.L } : o);
        const info = {
          pads: q.recipe.mirror ? { L: flip(P.pads.R), R: flip(P.pads.L) } : P.pads, clearance: sw(P.clearance), roll: P.roll, loads: sw(P.loads), squash: sw(P.squash), bridge: flip(P.frames[P.frames.length >> 1].C),
          well: { length: W.length, achieved: W.achieved.map(({ s, w, h, requestedW, requestedH, perimeter, requestedPerimeter }) => ({ s, w, h, requestedW, requestedH, perimeter, requestedPerimeter })), line: line.map((f) => ({ C: flip(f.C), T: flip(f.T), N: flip(f.N), B: flip(f.B) })), anchors: Object.fromEntries(Object.entries(W.anchors).map(([k, p]) => [k, flip(p)])), fillet: m.base.join.fillet },
          store: { room: m.stage.room, need: m.stage.need }, ribbon: { reach: L.reach, spare: L.spare, needed: L.routeLength, strain: L.inPlaneStrain, L: L.L }, timing: m.timing, peak: m.detail,
        };
        postMessage({ id: q.id, hash: m.hash, status: m.status, issues: m.issues, recipe: q.recipe, X, N, info, ms: performance.now() - t }, [X.buffer, N.buffer]);
      }
    } catch (error) { postMessage({ id: q.id, status: 'numerical-failure', issues: [{ status: 'numerical-failure', code: 'internal-error', message: String(error?.message ?? error), locks: [] }], recipe: q.recipe }); }
    run();
  }, 0);
}
// Relief textures follow the geometry, one chart per turn, so a newer request never waits for more than one.
function paintNext() { const j = jobs.shift(); if (!j) { busy = false; postMessage({ idle: true }); return; } const map = j(); postMessage({ map }, map.data ? [map.data.buffer] : []); run(); }
