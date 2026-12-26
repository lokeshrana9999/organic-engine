// Nine poses in one frame: three stances by three deployments, one camera, one scale. A cell that fails its
// check says so in place; nothing is swapped in for it.
import { View } from './view.js';
import { topology } from '../core/topology.js';
import { clone, STANCES, defaultPose, PRESET_SURFACES } from '../core/recipe.js';
const ROWS = [['narrow', 'Narrow'], ['wide', 'Wide'], ['right-lift', 'Right lift']], COLS = [[0, 'Sheltered'], [0.5, 'Half open'], [1, 'Wrapped']];
let running = 0;
export async function openGrid(box, recipe, matte = false) {
  const run = ++running; box.innerHTML = '<h2>Pose grid</h2><p style="margin:0 0 10px;color:var(--soft)">Same plant, camera and scale in every cell. Only the stance and the deployment change.</p><div class="cells"></div><div class="chips" style="margin-top:12px"></div>';
  const cells = box.querySelector('.cells'), chips = box.querySelector('.chips'); cells.append(document.createElement('span'), ...COLS.map(([, n]) => { const s = document.createElement('b'); s.textContent = n; return s; }));
  const figs = ROWS.flatMap(([st, n]) => { const h = document.createElement('b'); h.textContent = n; cells.append(h); return COLS.map(([a]) => { const f = document.createElement('figure'); f.innerHTML = '<div class="wait"></div><figcaption>waiting</figcaption>'; cells.append(f); return { st, a, f }; }); });
  for (const [k] of Object.entries(PRESET_SURFACES)) { const b = document.createElement('button'); b.type = 'button'; b.textContent = { smooth: 'Smooth', 'seed-17': 'Seed 17', 'seed-42': 'Seed 42' }[k]; b.onclick = () => { const r = clone(recipe); r.surface = PRESET_SURFACES[k](); openGrid(box, r, matte); }; chips.append(b); }
  const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Close'; close.onclick = () => box.close(); chips.append(close); if (!box.open) box.showModal(); box.dataset.state = 'running';
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-2000px;top:0;width:568px;height:400px'; const c = document.createElement('canvas'); c.style.cssText = 'width:568px;height:400px'; host.append(c); document.body.append(host); const v = new View(c); v.setMatte(matte); v.setPose([-250, -760, 300], [0, 0, 108]);
  const solver = new Worker(new URL('../work/solver.js', import.meta.url), { type: 'module' }), checker = new Worker(new URL('../work/checker.js', import.meta.url), { type: 'module' }), ask = (w, q) => new Promise((ok) => { w.onmessage = ({ data }) => { if (data.done !== false) ok(data); }; w.postMessage(q); }), draw = (q) => new Promise((ok) => { let m = null; solver.onmessage = ({ data }) => { if (data.map) v.setHeight(data.map.key, data.map.data ? data.map : null); else if (data.idle) { if (m) ok(m); } else m = data; }; solver.postMessage(q); }), counts = { requested: 9, attained: 0, rejected: 0, unresolved: 0 };
  box.onclose = () => { running++; };
  for (const { st, a, f } of figs) {
    if (run !== running) break; const r = clone(recipe); r.pose = { ...defaultPose(), ...STANCES[st] }; r.active.opening = a; const cap = f.querySelector('figcaption'); cap.textContent = 'solving'; const m = await draw({ id: 1, recipe: r });
    if (m.X) { const T = topology(r.fidelity); let tri = T.triangles; if (r.mirror) { tri = tri.slice(); for (let t = 0; t < tri.length; t += 3) { const x = tri[t + 1]; tri[t + 1] = tri[t + 2]; tri[t + 2] = x; } } v.update(T, tri, m.X, m.N, m.X); v.setPads([m.info.pads.L, m.info.pads.R]); v.render(); const i = new Image(); i.src = c.toDataURL('image/png'); i.alt = `${st}, deployment ${a}`; await i.decode(); f.firstChild.replaceWith(i); }
    cap.textContent = 'checking'; const { report } = await ask(checker, { type: 'assess', id: 1, recipe: r }), ok = report.status === 'valid'; counts[ok ? 'attained' : report.status === 'unverified' ? 'unresolved' : 'rejected']++; cap.className = ok ? 'ok' : 'bad'; cap.textContent = ok ? (a === 0 ? 'Valid, seam certified closed' : a === 1 ? `Valid, ribbon winds ${report.checks.wrap.winding.toFixed(0)}°` : 'Valid, no crossings') : `${report.status}: ${report.reasons[0]?.message.slice(0, 90)}`;
  }
  cancelAnimationFrame(v.raf); v.renderer.dispose(); v.renderer.forceContextLoss(); host.remove(); solver.terminate(); checker.terminate(); if (run === running) { box.dataset.state = 'done'; box.dataset.counts = JSON.stringify(counts); }
}
