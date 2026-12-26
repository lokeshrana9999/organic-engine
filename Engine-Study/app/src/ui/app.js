// Main window. Holds the request, shows solved geometry, and never shows a verdict for anything but the
// exact recipe hash that was checked. A rejected request keeps the last accepted shape on screen, marked stale.
import { View, THREE } from './view.js';
import { Overlay } from './overlay.js';
import { buildPanel, setPath, getPath } from './panel.js';
import { openGrid } from './grid.js';
import { topology } from '../core/topology.js';
import { defaultRecipe, validateRecipe, recipeHash, hashOf, clone, STANCES, DEPLOYMENTS, PRESET_SURFACES, defaultPose } from '../core/recipe.js';
import { chartSize } from '../core/detail.js';
import { spine } from '../core/body.js';
import { strokeCrossesItself } from '../core/clayfield.js';
import { markers, pairStrain, rigidFit } from '../check/measure.js';

const $ = (s) => document.querySelector(s), view = new View($('#view')), over = new Overlay(view, $('#marks'));
const solver = new Worker(new URL('../work/solver.js', import.meta.url), { type: 'module' }), checker = new Worker(new URL('../work/checker.js', import.meta.url), { type: 'module' });
const S = { recipe: defaultRecipe(), shown: null, attempt: null, accepted: null, report: null, reports: new Map(), stale: false, showAttempt: false, id: 0, checkId: 0, phase: 'solving', failure: null, tool: null, brush: { mode: 'raise', radius: 6, height: 0.35, falloff: 0.8 }, cut: { mode: 'off', y: 0, s: 0.45 }, look: { matte: false, wire: false, isolate: null, track: false, landmarks: false, contacts: false, camera: 'front' }, handles: true, well: false, wallStation: 2, saved: [], motion: null, undo: [], redo: [], ruler: [] };
window.tide = { S, view, over, clone, defaultRecipe, topology };

// --- topology on this thread, for drawing and picking
const mirroredTri = new Map();
const trianglesFor = (r) => { const T = topology(r.fidelity); if (!r.mirror) return T.triangles; if (!mirroredTri.has(T)) { const I = T.triangles.slice(); for (let t = 0; t < I.length; t += 3) { const x = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = x; } mirroredTri.set(T, I); } return mirroredTri.get(T); };

// --- requests ----------------------------------------------------------------
let checkTimer = 0;
function request({ check = true, history = false } = {}) {
  if (history) pushHistory();
  let hash; try { validateRecipe(S.recipe); hash = recipeHash(S.recipe); } catch (e) { S.wanted = null; S.id++; S.attempt = null; reject([{ status: 'invalid-input', code: 'invalid-input', message: e.message, locks: [e.path] }], []); panel.sync(); return; }
  S.wanted = hash; S.id++; S.phase = 'solving'; S.wantCheck = check; S.sent = performance.now(); clearTimeout(checkTimer); if (S.shown?.hash !== hash) S.report = S.reports.get(hash) ?? null;
  solver.postMessage({ id: S.id, recipe: clone(S.recipe) }); paintVerdict();
}
solver.onmessage = ({ data: m }) => {
  if (m.map) { view.setHeight(m.map.key, m.map.data ? m.map : null); return; } if (m.idle) { S.painted = true; return; } S.solveMs = m.ms; S.painted = false;
  if (m.id !== S.id && !S.playing) { if (m.X && m.status === 'valid' && !S.stale) display({ ...m }); return; }
  if (m.id !== S.id) return;
  if (m.status !== 'valid') { S.attempt = m.X ? m : null; reject(m.issues, []); return; }
  S.attempt = m; S.stale = false; S.failure = null; S.showAttempt = false; display(m); S.latency = performance.now() - S.sent; S.phase = 'unchecked';
  const old = S.reports.get(m.hash); if (old) { settle(old); S.onSolved?.(m); return; }
  if (S.wantCheck) checkTimer = setTimeout(check, 260); paintVerdict(); S.onSolved?.(m);
};
function check() { S.phase = 'checking'; S.checkId++; S.checkHash = S.attempt?.hash; checker.postMessage({ type: 'assess', id: S.checkId, recipe: clone(S.recipe) }); paintVerdict(); }
checker.onmessage = ({ data: m }) => {
  if (m.type === 'motion') { motionStep(m); return; }
  if (m.done && m.report.hash) { S.reports.set(m.report.hash, m.report); if (S.reports.size > 40) S.reports.delete(S.reports.keys().next().value); }
  if (m.id !== S.checkId || m.report.hash !== S.attempt?.hash || S.phase === 'solving') return; // an answer to an older question
  S.report = m.report; if (m.done) settle(m.report); else paintReadout();
};
function settle(report) {
  S.report = report; clearTimeout(checkTimer);
  if (report.status === 'valid') { S.phase = 'valid'; S.stale = false; S.failure = null; S.accepted = S.attempt; clearConflicts(); if (S.shown !== S.attempt) display(S.attempt); paintVerdict(); }
  else reject(report.reasons, report.conflicts);
  S.onSettled?.(report);
}
/** The request failed. Keep the last accepted shape and say so. */
function reject(reasons, conflicts) {
  S.phase = 'failed'; S.failure = { reasons, conflicts, hash: S.wanted, status: reasons[0]?.status ?? 'unverified' }; S.stale = !!S.accepted;
  if (S.accepted && !S.showAttempt) display(S.accepted); else if (S.attempt?.X) display(S.attempt); clearConflicts(); drawConflicts(conflicts); paintVerdict(); $('#reasons').hidden = false; panel.blame(reasons.flatMap((r) => r.locks ?? [])); S.onSettled?.({ status: S.failure.status, reasons, conflicts });
}
const clearConflicts = () => { over.clear('conflict'); };
function drawConflicts(list) { if (!list?.length) return; for (const c of list.slice(0, 4)) { over.dots('conflict', c.points, '#d0324a', 1.7); } list.slice(0, 3).forEach((c) => over.label('conflict', c.points[0], `${c.pair.replace('|', ' × ')}  ${c.count}`, 'red')); }

function display(m) {
  S.shown = m; const T = topology(m.recipe.fidelity), tri = trianglesFor(m.recipe); view.update(T, tri, m.X, m.N, S.restX ?? (S.restX = m.X)); if (S.restX.length !== m.X.length) S.restX = m.X;
  view.setPads([m.info.pads.L, m.info.pads.R]); applyCut(); landmarks(); contacts(); paintReadout(); placeHandles();
}

// --- verdict and readout -------------------------------------------------------
const WORD = { 'invalid-input': 'Invalid input', infeasible: 'Not possible', 'numerical-failure': 'Solver failed', unverified: 'Not verified' };
function paintVerdict() {
  const v = $('#verdict'), b = v.querySelector('b'), s = v.querySelector('span'); let state = 'checking', word = 'Solving', note = '';
  if (S.phase === 'unchecked') { word = 'Preview'; note = 'fast solve, not checked yet'; state = 'preview'; } else if (S.phase === 'checking') { word = 'Checking'; note = 'preview shown'; }
  else if (S.phase === 'valid') { state = 'valid'; const c = S.report?.checks.seal; word = 'Valid'; note = c?.verdict === 'closed' ? 'seam certified closed, no crossings' : 'this pose has no crossings'; }
  else if (S.phase === 'failed') { state = S.stale && !S.showAttempt ? 'stale' : 'failed'; word = WORD[S.failure.status] ?? 'Not possible'; note = S.stale && !S.showAttempt ? 'showing last valid shape' : 'showing the rejected shape'; }
  v.dataset.state = state; b.textContent = word; s.textContent = note; paintReasons();
}
function paintReasons() {
  const box = $('#reasons'); box.replaceChildren(); const add = (tag, text, to = box) => { const e = document.createElement(tag); e.textContent = text; to.append(e); return e; };
  if (S.failure) {
    add('h3', S.stale ? 'Request rejected. The shape on screen is the last valid one.' : 'Request rejected'); for (const r of S.failure.reasons.slice(0, 5)) add('p', r.message);
    const row = add('div', ''); row.className = 'row'; const btn = (t, f) => { const b = add('button', t, row); b.type = 'button'; b.onclick = f; }; if (S.accepted) btn('Return to valid settings', () => { pushHistory(); S.recipe = clone(S.accepted.recipe); panel.sync(); request(); });
    if (S.attempt?.X && S.accepted) btn(S.showAttempt ? 'Show last valid shape' : 'Show rejected shape', () => { S.showAttempt = !S.showAttempt; display(S.showAttempt ? S.attempt : S.accepted); paintVerdict(); });
    if (S.failure.conflicts?.length) btn('Go to first conflict', () => { const p = S.failure.conflicts[0].points[0]; view.flyTo([p[0] * 1.2 - 60, p[1] - 330, p[2] + 160], p); }); return;
  }
  const c = S.report?.checks; if (!c || S.phase !== 'valid') { add('p', S.phase === 'valid' ? '' : 'The checker solves these settings again on its own thread and inspects that mesh. Its verdict appears here.'); return; }
  add('h3', 'Checked on the exported triangles'); const u = add('ul', ''), li = (t) => add('li', t, u);
  li(`${c.crossings.total} crossing triangle pairs`); if (c.seal?.verdict === 'closed') li(`Seam closed over ${c.seal.seamLength.toFixed(0)} mm, both ends, ${c.seal.contactArea.toFixed(0)} mm² of contact`); li(`12 mm probe passes, narrowest ${c.probe.narrowest.toFixed(1)} mm`); if (c.shell) li(`At least ${c.shell.least.toFixed(1)} mm of clay around the well`); if (c.support) li(c.support.balanced ? `Even-density balance point is ${c.support.margin.toFixed(0)} mm inside the feet` : `Balance point is ${(-c.support.margin).toFixed(0)} mm outside the feet: this is an art pose on a virtual support`);
  if (c.retention) { const q = Object.entries(c.retention).filter(([k]) => k !== 'S-H'), w = q.reduce((a, b) => (Math.abs(b[1].volumeDrift) > Math.abs(a[1].volumeDrift) ? b : a)); li(`Ribbon length drift ${(100 * c.retention['R-1'].lengthDrift).toFixed(2)}%, largest leaf volume change ${(100 * w[1].volumeDrift).toFixed(1)}% (${w[0]})`); }
  if (c.sampling) { const thin = Object.entries({ skin: 'skin', well: 'well', ribbon: 'ribbon' }).filter(([k]) => c.sampling[k] && c.sampling[k].median < c.sampling.want).map(([k, n]) => `${n} ${c.sampling[k].median}`); if (thin.length) li(`Raised lines are under-sampled by the mesh (edges across, of ${c.sampling.want} wanted): ${thin.join(', ')}. Fine density helps; the drawing uses the exact height function`); }
  add('p', 'This covers the pose shown. Use "Certify motion" under Inspect to check movement between poses.');
}
$('#verdict').onclick = () => { const r = $('#reasons'); r.hidden = !r.hidden; };
function paintReadout() {
  const el = $('#readout'), m = S.shown; if (!m) return; const p = S.recipe.pose, i = m.info, c = S.report?.checks ?? {}, open = !el.classList.contains('closed'), rows = [], row = (name, want, got, unit, tol = 0.6) => rows.push([name, want === null ? '' : `${(+want).toFixed(unit === 'mm' || unit === '°' ? 0 : 2)}`, got === null ? '…' : `${typeof got === 'number' ? got.toFixed(unit === '' ? 2 : 1) : got}${unit ? ` ${unit}` : ''}`, want !== null && typeof got === 'number' && Math.abs(want - got) > tol]);
  row('Left clearance', p.liftL, i.clearance.L, 'mm'); row('Right clearance', p.liftR, i.clearance.R, 'mm'); row('Left load share', p.load, i.loads.L / ((i.loads.L + i.loads.R) || 1), '', 0.02); row('Pads apart', null, Math.hypot(i.pads.R[0] - i.pads.L[0], i.pads.R[1] - i.pads.L[1]), 'mm'); row('Bridge height', null, i.bridge[2], 'mm');
  row('Balance point', null, c.support && !S.stale ? (c.support.balanced ? `${c.support.margin.toFixed(0)} mm inside feet` : `${(-c.support.margin).toFixed(0)} mm out, propped`) : null, '');
  row('Well length', S.recipe.well.length, i.well.length, 'mm', 0.05); row('Narrowest passage', 12, S.stale ? null : c.probe?.narrowest ?? null, 'mm', 1e9); row('Ribbon wrap', S.recipe.active.opening > 0.98 ? S.recipe.leaves['R-1'].wrap : null, S.stale ? null : c.wrap?.winding ?? null, '°', 12); row('Ribbon length', i.ribbon.L, c.retention && !S.stale ? c.retention['R-1'].length : null, 'mm', 2.2); row('Storage height', i.store.need, i.store.room, 'mm', 1e9);
  el.innerHTML = `<h2><span>Requested and achieved</span><span>${open ? '–' : '+'}</span></h2><table><tr><th>${S.stale && !S.showAttempt ? 'last valid shape' : ''}</th><th>asked</th><th>solved</th></tr>${rows.map((r) => `<tr class="${r[3] ? 'off' : ''}"><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</table>`; el.querySelector('h2').onclick = () => { el.classList.toggle('closed'); paintReadout(); };
}

// --- history, reset, save -------------------------------------------------------
function pushHistory() { S.undo.push(clone(S.recipe)); if (S.undo.length > 60) S.undo.shift(); S.redo = []; }
const step = (from, to) => { if (!from.length) return; to.push(clone(S.recipe)); S.recipe = from.pop(); panel.sync(); request(); };
const actions = {
  S, view, request, pushHistory, undo: () => step(S.undo, S.redo), redo: () => step(S.redo, S.undo),
  edit(path, value, { live = false } = {}) { if (!live) pushHistory(); setPath(S.recipe, path, value); panel.sync(); request(); },
  reset() { stop(); pushHistory(); S.recipe = defaultRecipe(); S.failure = null; S.cut = { mode: 'off', y: 0, s: 0.45 }; Object.assign(S.look, { matte: false, wire: false, isolate: null, track: false, landmarks: false, contacts: false }); applyLook(); setCamera('front'); panel.sync(); request(); },
  stance(name) { pushHistory(); const keep = { pinL: S.recipe.pose.pinL, pinR: S.recipe.pose.pinR }; S.recipe.pose = { ...defaultPose(), ...STANCES[name], ...keep }; panel.sync(); request(); },
  mirror() { pushHistory(); const r = S.recipe, p = r.pose; r.mirror = !r.mirror; r.pose = { ...p, spreadL: p.spreadR, spreadR: p.spreadL, swingL: p.swingR, swingR: p.swingL, flexL: p.flexR, flexR: p.flexL, liftL: p.liftR, liftR: p.liftL, load: 1 - p.load, pinL: p.pinR, pinR: p.pinL }; r.active.bias = -r.active.bias; panel.sync(); request(); },
  save(name) { if (S.phase === 'failed') return; const m = S.shown; view.render(); const c = document.createElement('canvas'); c.width = 252; c.height = 168; const k = view.canvas, a = Math.min(k.width / 1.5, k.height); c.getContext('2d').drawImage(k, (k.width - a * 1.5) / 2, (k.height - a) / 2, a * 1.5, a, 0, 0, 252, 168); S.saved.push({ name: name || `Study ${S.saved.length + 1}`, recipe: clone(m.recipe), hash: m.hash, status: S.phase === 'valid' ? 'checked' : 'not checked', image: c.toDataURL('image/jpeg', 0.85), camera: view.state(), snap: m }); panel.sync(); },
  load(i) { pushHistory(); S.recipe = clone(S.saved[i].recipe); if (S.saved[i].camera) view.setPose(...S.saved[i].camera); panel.sync(); request(); }, remove(i) { S.saved.splice(i, 1); panel.sync(); },
  peek(i, on) { if (S.saved[i].snap) display(on ? S.saved[i].snap : S.stale && !S.showAttempt ? S.accepted : S.attempt ?? S.accepted); else if (on) actions.load(i); },
  exportFile() { const o = { schema: 'tide-cradle-study/1', recipe: S.recipe, camera: view.state(), saved: S.saved.map(({ snap, ...q }) => q), verdict: S.phase === 'valid' ? { hash: S.report.hash, status: S.report.status } : null }, a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(o, null, 1)], { type: 'application/json' })); a.download = `tide-cradle-${S.wanted}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); },
  async importFile(file) { try { const o = JSON.parse(await file.text()), r = o.recipe ?? o; validateRecipe(r); pushHistory(); S.recipe = clone(r); if (o.saved) S.saved = o.saved; if (o.camera) view.setPose(...o.camera); panel.sync(); request(); } catch (e) { S.id++; S.attempt = null; reject([{ status: 'invalid-input', code: 'bad-file', message: `That file could not be opened: ${e.message}. Your current settings are unchanged.` }], []); } },
  setCut(c) { Object.assign(S.cut, c); applyCut(); panel.sync(); }, setLook(o) { Object.assign(S.look, o); applyLook(); panel.sync(); }, setTool(t) { S.tool = S.tool === t ? null : t; $('#stage').className = S.tool ?? ''; view.controls.enableRotate = S.tool !== 'brush'; if (S.tool !== 'ruler') { S.ruler = []; over.clear('ruler'); } panel.sync(); },
  openGrid: () => { stop(); openGrid($('#grid'), S.recipe, S.look.matte); }, certify, setWell(on) { S.well = on; if (on && S.cut.mode === 'off') actions.setCut({ mode: 'well' }); placeHandles(); panel.sync(); }, setWallStation(i) { S.wallStation = i; placeHandles(); panel.sync(); },
  deploy(a) { stop(); if (S.recipe.locks.deployment) return; pushHistory(); S.recipe.active.opening = a; syncTide(); request(); }, contacts, clone,
};

// --- looks, cuts, landmarks -------------------------------------------------------
function applyLook() { const l = S.look; view.setMatte(l.matte); view.setWire(l.wire); view.isolate(l.isolate); view.track(l.track ? 'R-1' : null); landmarks(); contacts(); }
function wellCurve() { const line = S.shown.info.well.line, ys = new Float32Array(33); for (let i = 0; i < 33; i++) { const x = -160 + 10 * i; let b = line[0].C, e = 1e9; for (let k = 0; k + 1 < line.length; k++) { const p = line[k].C, q = line[k + 1].C, t = Math.min(1, Math.max(0, (x - p[0]) / (q[0] - p[0] || 1e-9))), c = p.map((v, d) => v + t * (q[d] - v)), g = Math.abs(c[0] - x); if (g < e) { e = g; b = c; } } ys[i] = b[1]; } return ys; }
function applyCut() { const c = S.cut; if (!S.shown) return; if (c.mode === 'off') view.setCut(null); else if (c.mode === 'banks') view.setCut({ p: [0, c.y, 0], n: [0, -1, 0] }); else if (c.mode === 'side') view.setCut({ p: [c.x ?? 0, 0, 0], n: [-1, 0, 0] }); else if (c.mode === 'well') view.setCut({ curve: wellCurve(), x: [-160, 160] }); else { const L = S.shown.info.well.line, x = c.s * 40, i = Math.min(39, Math.floor(x)), t = x - i, m = (k) => L[i][k].map((v, d) => v + t * (L[i + 1][k][d] - v)); view.setCut({ p: m('C'), n: m('T').map((v) => -v) }); } }
function landmarks() {
  over.clear('land'); if (!S.look.landmarks || !S.shown) return; const T = topology(S.shown.recipe.fidelity), M = markers(T), keys = Object.keys(M), g = (X, v) => [X[3 * v], X[3 * v + 1], X[3 * v + 2]];
  if (!S.reference || S.reference.length !== S.shown.X.length) { over.label('land', [0, 0, 250], 'Press "Set reference" first'); return; }
  const A = keys.map((k) => g(S.reference, M[k])), B = keys.map((k) => g(S.shown.X, M[k])), fit = rigidFit(A, B); keys.forEach((k, i) => { const p = fit.map(A[i]); over.line('land', [p, B[i]], '#b86a12'); }); over.dots('land', A.map(fit.map), '#f4ede5', 1.6); over.dots('land', B, '#b86a12', 1.8); keys.forEach((k, i) => over.label('land', B[i], `${k} ${fit.residual[i].toFixed(1)} mm`));
  S.strain = pairStrain(S.reference, S.shown.X, M).slice(0, 3); panel.strain(S.strain);
}
function contacts() {
  over.clear('contact'); if (!S.look.contacts || !S.shown) return; const { recipe, X, info } = S.shown, T = topology(recipe.fidelity), { nf, nl, nb } = T.rowsOf, r = nf + nl + nb / 2, pts = [], ok = S.report?.checks.seal?.verdict === 'closed' && !S.stale && S.report.hash === S.shown.hash;
  if (recipe.active.opening === 0) { for (let k = T.rear; k <= T.front; k += 1) { const v = 3 * T.shelter[r][k]; pts.push([X[v], X[v + 1], X[v + 2]]); } over.tube('contact', pts, ok ? '#2d6b4f' : '#b86a12', 1.1); }
  const st = S.report?.hash === S.shown.hash ? S.report.checks.support : null; if (st?.hull.length > 2) { over.line('contact', [...st.hull, st.hull[0]].map((p) => [p[0], p[1], 0.5]), '#1f6b77', true); const at = [st.centre[0], st.centre[1], 0.6]; over.dots('contact', [at], st.balanced ? '#1f6b77' : '#b86a12', 3); over.label('contact', at, st.balanced ? `Balance point, ${st.margin.toFixed(0)} mm inside the feet` : `Balance point, ${(-st.margin).toFixed(0)} mm outside: held by a virtual support`); }
  for (const s of ['L', 'R']) if (info.clearance[s] < 0.05) over.line('contact', Array.from({ length: 48 }, (_, i) => [info.pads[s][0] + 43 * Math.cos(i * Math.PI / 24), info.pads[s][1] + 40 * Math.sin(i * Math.PI / 24), 0.4]), '#1f6b77', true);
}
actions.setReference = () => { S.reference = Float64Array.from(S.shown.X); S.look.landmarks = true; landmarks(); panel.sync(); };

// --- certified motion ----------------------------------------------------------
/** Straight steps between solved poses. A step that is not clean is halved until it is, or until it is as short as one drawn frame. */
const FINEST = 1 / 200;
function certify(steps = 24) {
  if (S.motion?.running) { S.motion.running = false; checker.postMessage({ type: 'cancel-motion' }); panel.sync(); return; }
  const to = clone(S.recipe), a1 = to.active.opening, from = 0; if (a1 === 0) { panel.note?.(''); return; } S.motion = { running: true, done: 0, steps: 0, parts: [], from, to: a1, recipe: to, id: ++S.checkId }; const n = Math.max(1, Math.round(steps * a1)); for (let i = 0; i < n; i++) sendStep((a1 * i) / n, (a1 * (i + 1)) / n); panel.sync();
}
function sendStep(t0, t1) { const M = S.motion, A = clone(M.recipe), B = clone(M.recipe); A.active.opening = t0; B.active.opening = t1; checker.postMessage({ type: 'motion', id: M.id, part: M.steps++, from: A, to: B, t0, t1 }); }
function motionStep(m) { const M = S.motion; if (!M || m.id !== M.id || !M.running) return; M.done++; if (m.verdict !== 'clear' && m.verdict !== 'allowed-contact' && m.t1 - m.t0 > 2 * FINEST) { const mid = (m.t0 + m.t1) / 2; sendStep(m.t0, mid); sendStep(mid, m.t1); } else M.parts.push(m); if (M.done === M.steps) M.running = false; panel.sync(); }

// --- deployment bar -------------------------------------------------------------
const tick = $('#ticks'); for (const [k, a] of Object.entries(DEPLOYMENTS)) { const b = document.createElement('button'); b.type = 'button'; b.textContent = k[0].toUpperCase() + k.slice(1); b.style.left = `${a * 100}%`; b.onclick = () => actions.deploy(a); tick.append(b); }
const syncTide = () => { const a = S.recipe.active.opening, off = S.recipe.locks.deployment; $('#opening').value = a; if (document.activeElement !== $('#openingN')) $('#openingN').value = +a.toFixed(3); for (const q of ['#opening', '#openingN', '#play']) $(q).disabled = off; $('#play').textContent = S.playing ? 'Pause' : a >= 1 ? 'Close' : 'Play'; };
let grabbed = false; $('#opening').oninput = (e) => { if (!grabbed) { pushHistory(); grabbed = true; } stop(); S.recipe.active.opening = +e.target.value; syncTide(); request(); }; $('#opening').onchange = () => { grabbed = false; }; $('#openingN').onchange = (e) => { if (e.target.value !== '') { pushHistory(); S.recipe.active.opening = +e.target.value; syncTide(); request(); } };
function stop() { if (S.playing) { S.playing = null; S.onSolved = null; syncTide(); } }
function play() { if (S.playing) { stop(); request(); return; } if (S.recipe.locks.deployment) return; pushHistory(); const a0 = S.recipe.active.opening, dir = a0 >= 0.999 ? -1 : 1; S.playing = { dir, last: performance.now() }; const go = () => { const P = S.playing; if (!P) return; const n = performance.now(), dt = Math.min(0.12, (n - P.last) / 1000); P.last = n; let a = S.recipe.active.opening + (P.dir * dt) / 7.5; const end = a >= 1 || a <= 0; S.recipe.active.opening = a = Math.min(1, Math.max(0, a)); syncTide(); if (end) { stop(); request(); return; } S.onSolved = () => requestAnimationFrame(go); request({ check: false }); }; go(); syncTide(); }
$('#play').onclick = play; actions.play = play;
addEventListener('keydown', (e) => { if (e.target.matches('input,select,textarea,button')) return; if (e.code === 'Space') { e.preventDefault(); play(); } if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); e.shiftKey ? actions.redo() : actions.undo(); } });

// --- cameras --------------------------------------------------------------------
const CAMS = [['front', 'Front'], ['three', 'Three-quarter'], ['over', 'Overhead'], ['rear', 'Rear'], ['under', 'Underside'], ['graze', 'Grazing'], ['left', 'Left side']];
for (const [k, n] of CAMS) { const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.dataset.cam = k; b.onclick = () => setCamera(k); $('#cameras').append(b); }
function setCamera(k) { S.look.camera = k; view.setCamera(k); document.querySelectorAll('#cameras button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.cam === k)); } actions.setCamera = setCamera;

// --- direct handles ---------------------------------------------------------------
const handles = new Map();
function handle(key, cls, label, at, drag) { let h = handles.get(key); if (!h) { const el = document.createElement('button'); el.type = 'button'; el.className = `handle ${cls}`; $('#handles').append(el); h = { el }; handles.set(key, h); el.onpointerdown = (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('drag'); pushHistory(); const d = h.drag; let start = null; const from = h.p.slice(), base = clone(S.recipe); const move = (q) => { const p = view.onPlane(q.clientX, q.clientY, from, d.normal); if (!p) return; start ??= p; d.apply(p.map((v, i) => v - start[i]), base, q); panel.sync(); request(); }; el.onpointermove = move; el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; el.classList.remove('drag'); }; }; } h.p = at; h.drag = drag; h.live = true; h.el.dataset.label = label; h.el.setAttribute('aria-label', label); }
const lim = (v, a, b) => Math.min(b, Math.max(a, v)), PER = Math.PI / 180 * 150;
function placeHandles() {
  for (const h of handles.values()) h.live = false; const m = S.shown;
  if (m && S.handles && !S.tool) {
    for (const s of ['L', 'R']) { const p = m.info.pads[s], out = s === 'L' ? -1 : 1; handle(`pad${s}`, 'pad', `${s === 'L' ? 'Left' : 'Right'} pad: drag to spread and swing, Shift to lift`, [p[0], p[1] - 42, p[2] + 12], { normal: S.shift ? [0, 1, 0] : [0, 0, 1], apply: (d, base, e) => { const P = S.recipe.pose, b = base.pose; if (e.shiftKey) P[`lift${s}`] = lim(b[`lift${s}`] + d[2] + (Math.abs(d[2]) < 1e-9 ? d[1] : 0), 0, 50); else { P[`spread${s}`] = lim(b[`spread${s}`] + (out * d[0]) / PER, 0, 45); P[`swing${s}`] = lim(b[`swing${s}`] + (-d[1]) / PER, -35, 35); } } }); }
    if (S.well) { const A = m.info.well.anchors, sx = m.recipe.mirror ? -1 : 1; for (const k of ['h1', 'h2']) handle(k, 'well', k === 'h1' ? 'Upper bend' : 'Lower bend', A[k], { normal: [0, 1, 0], apply: (d, base) => { const key = k === 'h1' ? 'handle1' : 'handle2'; S.recipe.well[key] = [lim(base.well[key][0] + sx * d[0], -14, 14), lim(base.well[key][1] + d[2], -14, 14)]; } });
      const i = S.wallStation, s = [0, 0.2, 0.45, 0.7, 0.9][i], L = m.info.well.line[Math.round(s * 40)], q = m.info.well.achieved[i]; [['N', 1, 0], ['B', 1, 1], ['N', -1, 2], ['B', -1, 3]].forEach(([ax, sg, k]) => { const dir = L[ax].map((v) => v * sg), r = (ax === 'N' ? q.h : q.w) / 2, p = L.C.map((v, d) => v + dir[d] * r); if (i === 0 && S.recipe.well.lockEntrance) return; handle(`wall${k}`, 'wall', `Wall ${['crown', 'rear', 'floor', 'front'][k]}: ${S.recipe.well.stations[i].offsets[k].toFixed(1)} mm`, p, { normal: view.facing(), apply: (d, base) => { S.recipe.well.stations[i].offsets = base.well.stations[i].offsets.map((o, n) => (n === k ? lim(o + d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2], -5, 5) : o)); } }); }); }
  }
  for (const [k, h] of handles) if (!h.live) { h.el.remove(); handles.delete(k); }
  view.invalidate();
}
view.onFrame = () => { const w = view.canvas.clientWidth, h = view.canvas.clientHeight, v = new THREE.Vector3(); for (const q of handles.values()) { v.set(...q.p).project(view.camera); q.el.style.left = `${((v.x + 1) / 2) * w}px`; q.el.style.top = `${((1 - v.y) / 2) * h}px`; } over.tick(); };

for (const [ev, on] of [['keydown', true], ['keyup', false]]) addEventListener(ev, (e) => { if (e.key === 'Shift' && S.shift !== on) { S.shift = on; placeHandles(); } }); // Shift turns the pad handles into lifts
addEventListener('blur', () => { S.shift = false; });

// --- brush, ruler, picking ----------------------------------------------------------
/** Picked surface point to the recipe address of its chart, or null where the brush cannot work. */
function addressOf(hit) { const g = hit.group, [a, b] = hit.uv; if (g === 'skin') return { chart: 'skin', at: [a * spine.S, ((b % 1) - 0.5) * 2 * Math.PI] }; if (g === 'S-L' || g === 'S-R') return { chart: g, at: [a, Math.min(1, b)] }; if (g === 'well') return { chart: 'well', at: [a, b % 1] }; if (/^(I-|R-|S-H)/.test(g)) return { chart: g, at: [a, 2 * b - 1] }; return null; }
let stroke = null; const canvas = $('#view');
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !S.tool || !S.shown) return; const hit = view.pick(e.clientX, e.clientY); if (!hit) return;
  if (S.tool === 'ruler') { if (S.ruler.length === 2) S.ruler = []; S.ruler.push(hit.point); over.clear('ruler'); over.dots('ruler', S.ruler, '#2a2850', 1.4); if (S.ruler.length === 2) { over.line('ruler', S.ruler, '#2a2850'); over.label('ruler', S.ruler[0].map((v, i) => (v + S.ruler[1][i]) / 2), `${Math.hypot(...S.ruler[0].map((v, i) => v - S.ruler[1][i])).toFixed(1)} mm`); } return; }
  const a = addressOf(hit); if (!a) return; canvas.setPointerCapture(e.pointerId); stroke = { ...a, points: [a.at], world: [hit.point] };
});
canvas.addEventListener('pointermove', (e) => { if (!stroke) return; const hit = view.pick(e.clientX, e.clientY), a = hit && addressOf(hit); if (!a || a.chart !== stroke.chart) return; const w = stroke.world.at(-1), d = Math.hypot(...hit.point.map((v, i) => v - w[i])); if (d < 1.6) return; const p = a.at.slice(), last = stroke.points.at(-1), T = a.chart === 'skin' ? 2 * Math.PI : a.chart === 'well' ? 1 : 0; if (T) p[1] -= T * Math.round((p[1] - last[1]) / T); stroke.points.push(p); stroke.world.push(hit.point); over.clear('stroke'); over.tube('stroke', stroke.world, '#e8a02c', 0.9); });
canvas.addEventListener('pointerup', () => {
  if (!stroke) return; const s = stroke; stroke = null; over.clear('stroke'); const B = S.brush, z = chartSize(S.recipe, s.chart), mm = s.points.map(([a, b]) => [a * z[0], b * (typeof z[1] === 'function' ? z[1](a) : s.chart === 'skin' ? 40 : z[1])]);
  if (B.mode !== 'protect' && strokeCrossesItself(mm)) { panel.note('That stroke crosses itself, so its pressure would count twice. Draw it in two passes.'); return; }
  pushHistory(); if (B.mode === 'protect') (S.recipe.surface.protect ??= []).push({ chart: s.chart, at: s.points[0], radius: B.radius }); else S.recipe.surface.strokes.push({ id: `s${Date.now().toString(36)}`, chart: s.chart, points: thin(s.points, 40), radius: B.radius, height: B.height, falloff: B.falloff, mode: B.mode }); panel.note(''); panel.sync(); request();
});
const thin = (p, n) => (p.length <= n ? p : Array.from({ length: n }, (_, i) => p[Math.round((i * (p.length - 1)) / (n - 1))]));
canvas.addEventListener('dblclick', (e) => { if (S.tool) return; const h = view.pick(e.clientX, e.clientY); if (h && /^[SIR]-/.test(h.part)) { S.leaf = h.part; panel.show('Leaves'); } });
canvas.addEventListener('pointerdown', () => document.querySelectorAll('#cameras button').forEach((b) => b.setAttribute('aria-pressed', false)));

const panel = buildPanel($('#tabs'), $('#pages'), actions, { getPath, setPath, syncTide }); window.tide.actions = actions; window.tide.panel = panel; Object.assign(window.tide, { hashOf, surfaces: PRESET_SURFACES, setStance: (r, k) => { r.pose = { ...defaultPose(), ...STANCES[k] }; } });
setCamera('front'); panel.sync(); request();
