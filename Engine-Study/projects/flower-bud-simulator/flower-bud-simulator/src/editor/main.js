// Editor entry point: wires the state, the solver workers, the viewport and the panels together.
import { defaultRequest, twoPetalRequest } from '../core/index.js';
import { el, icon, num, clear, clone, same, clamp01, hashBytes, bitwiseEqual, download, pickFile } from './util.js';
import { createStore, locate, setPetalValue, petalValue } from './store.js';
import { Solver } from './solver.js';
import { Viewport } from './view.js';
import { editorSchema } from './schema.js';
import { panels } from './panels.js';
import { timeline } from './timeline.js';
import { planMap } from './planmap.js';
import { button, iconButton, choice, select, popover } from './controls.js';

const PRESET_KEY = 'flower-bud-presets';
const STATUS = { ok: 'OK', infeasible: 'Infeasible', 'numerical-failure': 'Numerical failure', unverified: 'Unverified', invalid: 'Invalid' };
const initial = defaultRequest();
const shapeOf = (doc) => JSON.stringify([doc.rings.map((r) => [r.id, r.count]), Object.keys(doc).sort()]);

const store = createStore({
  doc: initial, saved: clone(initial), docShape: shapeOf(initial), opening: 0.6, history: { undo: null, redo: null, depth: 0 },
  selected: null, hovered: null, ring: 0, tab: 'petal', look: 'natural', view: 'exterior', projection: 'perspective', hold: false,
  section: { on: false, kind: 'vertical', azimuth: 90, offset: 0, height: 20, flip: false }, explode: { on: false, amount: 0.7 }, isolate: false,
  diagnostics: { gaps: false, tips: false, margins: false, ids: false, target: false }, showGhost: true, targetRadius: 1.5,
  staged: {}, shown: null, attempt: null, blockers: [], busy: false, loading: true,
  scan: { state: 'idle', samples: [], text: 'Motion not checked yet' }, curves: null, coverage: null, gaps: null, order: null, cached: [], cachedCount: [0, 0],
  playing: false, direction: -1, speed: 1, loop: 'once', range: 'full', duration: 6, start: null, startNote: null, exactNote: '', exactKind: '',
});
const S = () => store.state;

const solver = new Solver({
  onPose: receivePose,
  onBusy: (busy) => store.set({ busy }),
  onCrash: (text) => { store.set({ attempt: { status: 'numerical-failure', messages: [{ code: 'WORKER_STOPPED', text, ids: [] }], opening: S().opening }, blockers: [] }); },
});

// ---------- actions ----------
const app = {
  store, schema: editorSchema,
  set: store.set,
  edit(label, mutate, options) { return store.edit(label, mutate, options); },
  select(id) { store.set({ selected: id, ...(id ? { ring: locate(S().doc, id)?.ringIndex ?? S().ring, tab: ['ring', 'flower'].includes(S().tab) ? 'petal' : S().tab } : { isolate: false }) }); },
  setRing(ring) { store.set({ ring, tab: 'ring' }); },
  setOpening(value) { store.set({ opening: Number(clamp01(value).toFixed(6)) }); },

  // playback
  togglePlay() { if (S().playing) app.pause(); else app.play(); },
  play() {
    const [lo, hi] = playRange(), { opening, direction } = S();
    let o = opening;
    if (o < lo - 1e-9 || o > hi + 1e-9 || (direction < 0 ? o <= lo + 1e-6 : o >= hi - 1e-6)) o = direction < 0 ? hi : lo;
    playhead = o; lastTick = null;
    store.set({ playing: true, opening: gridded(o) });
    prefetch();
    requestAnimationFrame(tick);
  },
  stopPreparing() { solver.stopPrefetch(); store.set({ cachedCount: [0, 0] }); },
  pause() { if (S().playing) store.set({ playing: false }); },

  // structure
  stageCount(ringId, count) {
    const staged = { ...S().staged }, current = S().doc.rings.find((r) => r.id === ringId)?.count;
    if (!Number.isInteger(count) || count < 1 || count === current) delete staged[ringId]; else staged[ringId] = count;
    store.set({ staged });
  },
  rebuild() {
    const staged = S().staged;
    if (!Object.keys(staged).length) return;
    store.edit('Rebuild petals', (d) => {
      for (const r of d.rings) if (staged[r.id]) r.count = staged[r.id];
      const exists = (id) => !!locate(d, id);
      for (const id of Object.keys(d.petals ?? {})) if (!exists(id)) delete d.petals[id];
      d.orderExceptions = (d.orderExceptions ?? []).filter((e) => exists(e.above) && exists(e.below));
    });
    store.set({ staged: {} });
  },
  ringScale(i) { const a = S().doc.rings[i]?.petal.length, b = S().saved.rings[i]?.petal.length; return a && b ? a / b : 1; },
  setRingScale(i, k) {
    const ring = S().doc.rings[i], base = S().saved.rings[i]?.petal ?? ring.petal, now = app.ringScale(i);
    store.edit(`${ring.id} scale`, (d) => { const p = d.rings[i].petal; p.length = Number((base.length * k).toFixed(6)); p.width = Number((p.width / now * k).toFixed(6)); }, { key: `scale-${i}` });
  },
  swapOrder(above, below, isException) {
    store.edit('Swap overlap order', (d) => {
      d.orderExceptions = (d.orderExceptions ?? []).filter((e) => !((e.above === above && e.below === below) || (e.above === below && e.below === above)));
      if (!isException) d.orderExceptions.push({ above: below, below: above, sMin: 0, sMax: 1 });
    });
  },
  addException(above, below) { store.edit('Add order exception', (d) => { (d.orderExceptions ??= []).push({ above, below, sMin: 0, sMax: 1 }); }); },

  undo() { const l = store.undo(); if (l) toast(`Undid: ${l}`); },
  redo() { const l = store.redo(); if (l) toast(`Redid: ${l}`); },
  resetAll() { if (store.replace('Reset everything', S().saved)) toast('Everything is back to the loaded flower'); store.set({ staged: {} }); },

  // starting pose
  saveStart(quiet) {
    const { shown } = S(); if (!shown) return;
    store.set({ start: { doc: shown.request, opening: shown.opening, positions: shown.positions.slice(), hash: shown.hash }, startNote: quiet ? null : { text: `Start saved at ${short(shown.opening)}`, kind: '' } });
  },
  async returnToStart() {
    const { start } = S(); if (!start) return null;
    app.pause(); solver.forget();                       // solve again, do not reuse a stored pose
    if (!same(start.doc, S().doc)) store.replace('Return to starting pose', start.doc);
    store.set({ opening: start.opening });
    requestPose();
    await solver.settled();
    const now = S().shown, exact = now.opening === start.opening && bitwiseEqual(now.positions, start.positions);
    let off = 0;
    if (!exact && now.positions.length === start.positions.length) for (let i = 0; i < now.positions.length; i++) off = Math.max(off, Math.abs(now.positions[i] - start.positions[i]));
    store.set({ startNote: exact ? { text: `Exact match, all ${(start.positions.length / 3).toLocaleString('en')} vertices`, kind: 'good' } : { text: `No exact match, up to ${num(off, 4)} mm apart`, kind: 'bad' } });
    return exact;
  },

  // camera and inspection
  frame(petal) { if (view.frame({ petal })) store.set({ view: petal ? 'free' : S().view }); else if (S().hold) toast('The camera is held'); },
  setView(name) { if (S().hold) { toast('The camera is held'); return; } view.setView(name); store.set({ view: name, projection: view.projection }); },
  setProjection(kind) { if (S().hold) { toast('The camera is held'); return; } view.setProjection(kind); store.set({ projection: kind }); },
  faceSection() { if (S().hold) { toast('The camera is held'); return; } view.faceSection(); store.set({ view: 'free' }); },
  leaveInspection() { store.set({ section: { ...S().section, on: false }, explode: { ...S().explode, on: false }, isolate: false }); },

  // background checks
  startScan(manual) { if (manual) clearTimeout(timers.scan); return runScan(); },
  cancelScan() { solver.cancel('scan'); solver.cancel('scan', 'last'); store.set({ scan: { ...S().scan, state: 'idle', text: S().scan.samples.length ? 'Check stopped. The strip shows an earlier result.' : 'Check stopped', stale: true } }); },
  async measureCoverage() {
    const { shown, targetRadius } = S(); if (!shown) return;
    store.set({ coverage: { pending: true }, diagnostics: { ...S().diagnostics, target: true } });
    try {
      const { coverage } = await solver.background('coverage', { request: shown.request, opening: shown.opening, radius: targetRadius });
      store.set({ coverage: { ...coverage, opening: shown.opening, radius: targetRadius } });
    } catch (e) { if (!e.cancelled) store.set({ coverage: { error: e.message } }); }
  },
  async measureCurves() {
    const doc = S().doc;
    store.set({ curves: { ...S().curves, state: 'running', progress: 0 } });
    try {
      const data = await solver.background('curves', { request: doc, count: 41 }, { onProgress: (p) => store.set({ curves: { ...S().curves, state: 'running', progress: p.value } }) });
      store.set({ curves: { state: 'done', data: { samples: data.samples, stamp: Date.now() }, doc, stale: doc !== S().doc } });
    } catch (e) { if (!e.cancelled) { store.set({ curves: { ...S().curves, state: 'idle' } }); toast(e.message); } }
  },

  // files
  presets: () => { try { return JSON.parse(localStorage.getItem(PRESET_KEY)) ?? {}; } catch { return {}; } },
  savePreset(name) {
    const all = app.presets(); all[name] = presetOf(name);
    try { localStorage.setItem(PRESET_KEY, JSON.stringify(all)); toast(`Saved “${name}”`); return true; } catch { toast('This browser does not allow saving here. Download the preset instead.'); return false; }
  },
  deletePreset(name) { const all = app.presets(); delete all[name]; try { localStorage.setItem(PRESET_KEY, JSON.stringify(all)); } catch { /* storage is off */ } },
  async loadPreset(data) {
    const request = data?.format === 'flower-bud-preset' ? data.request : data;
    const check = await solver.call('validate', { request });
    if (!check.ok) { const e = check.errors[0]; toast(`Not loaded. ${e.text}`); return false; }
    adopt(check.request, data.opening ?? request.opening ?? 1, `Load ${check.request.name}`);
    return true;
  },
  async exportSnapshot() {
    const { shown } = S(); if (!shown) return null;
    const { text } = await solver.call('snapshot', { request: shown.request, opening: shown.opening });
    return text;
  },
  async loadSnapshotText(text) {
    let m;
    try { m = await solver.call('load', { text }); } catch (e) { toast(`Not loaded. ${e.message}`); return false; }
    adopt(m.request, m.opening, `Load snapshot ${m.request.name}`);
    await settled();
    const match = !!S().shown && bitwiseEqual(S().shown.positions, m.bundle.positions);
    store.set({ startNote: null });
    toast(match ? 'Snapshot loaded. The solver gives the same vertices bit for bit.' : 'Snapshot loaded. The solver now gives a different pose from the saved one.');
    return { match, hash: m.bundle.hash };
  },
  report() {
    const { shown, gaps } = S(); if (!shown) return null;
    return {
      format: 'flower-bud-petal-report', version: 1, units: 'mm', flower: shown.request.name, opening: shown.opening, status: shown.status, positionsHash: shown.hash,
      note: 'Measured on the exported triangles at this pose. Requested values are listed separately.',
      petals: shown.measure.map((p) => { const g = gaps?.hash === shown.hash ? gaps.list.find((x) => x.id === p.id) : null; return { ...p, minGap: g?.distance ?? null, nearest: g?.neighbour ?? null }; }),
    };
  },
  exportReport(kind) {
    const r = app.report(); if (!r) return;
    if (kind === 'json') { download(`${r.flower}-petals.json`, JSON.stringify(r, null, 2)); return; }
    const head = ['petal', 'requested_length_mm', 'achieved_length_mm', 'length_drift_percent', 'requested_width_mm', 'achieved_width_mm', 'blade_area_mm2', 'surface_area_mm2', 'requested_thickness_mm', 'min_thickness_mm', 'max_thickness_mm', 'tightest_gap_mm', 'nearest_petal'];
    const rows = r.petals.map((p) => [p.id, p.requested.spineLength, p.achieved.spineLength, p.spineDriftPercent, p.requested.width, p.achieved.width, p.achieved.midArea, p.achieved.surfaceArea, p.requested.thickness, p.achieved.thicknessMin, p.achieved.thicknessMax, p.minGap ?? '', p.nearest ?? '']);
    download(`${r.flower}-petals.csv`, [head, ...rows].map((x) => x.join(',')).join('\n'), 'text/csv');
  },
};
const presetOf = (name) => ({ format: 'flower-bud-preset', version: 1, name, opening: S().opening, request: { ...clone(S().doc), opening: S().opening } });
/** Take over a loaded flower. It becomes the state that "Reset everything" returns to. */
function adopt(request, opening, label) {
  app.pause();
  store.replace(label, request);
  store.set({ saved: clone(S().doc), opening, selected: null, ring: 0, staged: {}, isolate: false });
  refit = true;
}

// ---------- poses ----------
let refit = false;
function requestPose() { solver.request({ request: S().doc, opening: S().opening }); }

function receivePose(answer) {
  const { job, bundle } = answer, usable = bundle && (answer.status === 'ok' || answer.status === 'unverified');
  const errors = answer.messages.filter((m) => m.level !== 'info');
  const ids = [...new Set(errors.flatMap((m) => m.ids ?? []))];
  const attempt = { status: answer.status, messages: answer.messages, opening: job.opening, ids, timings: answer.timings, roundTrip: answer.roundTrip };
  if (usable) {
    const before = S().shown;
    const shown = { ...bundle, opening: job.opening, request: job.request, measure: answer.measure, shape: answer.shape, status: answer.status };
    view.setGhost(null);
    view.setBundle(shown, { follow: !!before && before.request === job.request && before.opening !== job.opening });
    if (refit) { refit = false; view.frame(); }
    store.set({ shown, attempt, blockers: [], loading: false, exactNote: '' });
    if (!S().start) app.saveStart(true);
  } else {
    if (bundle) view.setGhost({ ...bundle, ids });
    store.set({ attempt, blockers: ids, loading: false });
  }
}

// ---------- playback ----------
let playhead = 0, lastTick = null;
const playRange = () => (S().range === 'last' ? [0, 0.1] : [0, 1]);
/** Playback runs on a fixed grid of frames so that a second pass can reuse solved poses. */
function frameStep() { const [lo, hi] = playRange(), frames = Math.min(300, Math.max(2, Math.round(S().duration * (hi - lo) / S().speed * 30))); return (hi - lo) / frames; }
function gridded(o) { const [lo, hi] = playRange(), k = frameStep(); return Number(Math.min(hi, Math.max(lo, lo + Math.round((o - lo) / k) * k)).toFixed(6)); }
function prefetch() {
  const [lo, hi] = playRange(), k = frameStep(), n = Math.round((hi - lo) / k), doc = S().doc, dir = S().direction;
  const all = Array.from({ length: n + 1 }, (_, i) => gridded(lo + i * k));
  const from = S().opening, ahead = all.filter((o) => (dir < 0 ? o <= from : o >= from)), rest = all.filter((o) => !ahead.includes(o));
  if (dir < 0) { ahead.reverse(); rest.reverse(); }
  const mark = () => {
    const spans = [];
    all.forEach((o) => { if (!solver.has(doc, o)) return; const last = spans.at(-1); if (last && o - last[1] < k * 1.01) last[1] = o + k / 2; else spans.push([Math.max(0, o - k / 2), Math.min(1, o + k / 2)]); });
    if (S().doc === doc) store.set({ cached: spans, cachedCount: [all.filter((o) => solver.has(doc, o)).length, all.length] });
  };
  solver.prefetch(doc, [...ahead, ...rest], mark);
}
function tick(now) {
  if (!S().playing) return;
  const dt = lastTick === null ? 0 : Math.min(0.25, (now - lastTick) / 1000); lastTick = now;
  const [lo, hi] = playRange();
  let { direction } = S();
  playhead += direction * dt * S().speed / S().duration;
  if (direction < 0 ? playhead <= lo : playhead >= hi) {
    const end = direction < 0 ? lo : hi;
    if (S().loop === 'once') { store.set({ opening: end, playing: false }); return; }
    if (S().loop === 'loop') playhead = end === lo ? hi : lo; else { playhead = end; direction = -direction; store.set({ direction }); }
  }
  const o = gridded(playhead);
  // Without a stored frame, wait for the solver instead of piling up requests.
  if (solver.has(S().doc, o) || !solver.flight) store.set({ opening: o });
  requestAnimationFrame(tick);
}

// ---------- background checks ----------
const timers = {};
const later = (name, ms, fn) => { clearTimeout(timers[name]); if (auto) timers[name] = setTimeout(fn, ms); };
let auto = true;

// Without a worker these take seconds and stop the page, so they wait for the person to ask.
const autoScan = () => { if (solver.inBackground) runScan(); else if (S().scan.state !== 'running' && !S().scan.samples.length) store.set({ scan: { ...S().scan, text: 'Motion not checked. Checking pauses the page for a while here' } }); };
const autoGaps = () => { if (solver.inBackground || S().diagnostics.gaps) runGaps(); };

async function runScan() {
  const doc = S().doc;
  const show = (patch) => store.set({ scan: { ...S().scan, ...patch } });
  show({ state: 'running', progress: 0, text: 'Checking the motion from open to closed', samples: S().scan.doc === doc ? S().scan.samples : [], stale: false });
  const parts = [0, 0], found = [];
  const onProgress = (i, weight) => (p) => {
    parts[i] = p.value * weight; found.push(p.sample);
    show({ progress: parts[0] + parts[1], samples: [...found] });
  };
  try {
    const [whole, last] = await Promise.all([
      solver.background('scan', { request: doc, from: 1, to: 0.1, samples: 28 }, { onProgress: onProgress(0, 0.6) }),
      solver.background('scan', { request: doc, from: 0.1, to: 0, samples: 21 }, { onProgress: onProgress(1, 0.4), slot: 'last' }),
    ]);
    if (S().doc !== doc) return;
    const stop = whole.scan.firstFailure ?? last.scan.firstFailure;
    const reached = whole.scan.firstFailure ? whole.scan.achieved : last.scan.firstFailure ? last.scan.achieved : 0;
    const samples = [...whole.scan.samples, ...last.scan.samples.slice(1)];
    const clearAgain = stop && last.scan.samples.at(-1).status === 'ok';
    const who = (stop?.blockers ?? []).join(' and ');
    store.set({ scan: { state: 'done', doc, samples, stop, reached, stale: false, verdict: stop ? 'blocked' : 'clear',
      text: !stop ? `Clear at all ${samples.length} sampled poses from open to closed`
        : `Closing stops at ${num((reached ?? 1) * 100, 1)}% open${who ? `, blocked by ${who}` : ''}${clearAgain ? '. The closed bud alone would be clear, but the path to it is not' : ''}` } });
  } catch (e) {
    if (!e.cancelled) show({ state: 'idle', text: `The check failed: ${e.message}` });
    else if (S().doc === doc && S().scan.state === 'running') show({ state: 'idle', stale: true, text: 'Check stopped' });
  }
}
async function runGaps() {
  const { shown } = S();
  if (!shown || S().playing || S().gaps?.hash === shown.hash) return;
  try {
    const { gaps } = await solver.background('gaps', { request: shown.request, opening: shown.opening });
    if (S().shown?.hash === shown.hash) store.set({ gaps: { list: gaps, hash: shown.hash, stamp: shown.hash } });
  } catch (e) { if (!e.cancelled) console.warn(e.message); }
}
async function runOrder() {
  const doc = S().doc;
  try { const r = await solver.background('order', { request: doc }); if (S().doc === doc) store.set({ order: { pairs: r.pairs, conflicts: r.conflicts, stamp: r.conflicts.length + JSON.stringify(doc.orderExceptions) } }); } catch (e) { if (!e.cancelled) console.warn(e.message); }
}

// ---------- layout ----------
const host = document.getElementById('app');
const stage = el('div', { class: 'stage' });
const viewport = el('main', { class: 'viewport', 'aria-label': 'Flower view' }, stage);
const views = choice({ label: 'View', hideLabel: true, options: [['exterior', 'Exterior'], ['overhead', 'Overhead'], ['front', 'Front', 'Front, orthographic'], ['side', 'Side', 'Side, orthographic'], ['top', 'Top', 'Top, orthographic']], get: () => S().view, set: (v) => app.setView(v) });
const looks = choice({ label: 'Look', hideLabel: true, options: [['natural', 'Natural'], ['matte', 'Matte blue'], ['wire', 'Wire'], ['inspection', 'Inspection']], get: () => S().look, set: (v) => app.set({ look: v }) });
const projection = choice({ label: 'Projection', hideLabel: true, options: [['perspective', 'Perspective'], ['orthographic', 'Orthographic']], get: () => S().projection, set: (v) => app.setProjection(v) });
const holdButton = el('button', { type: 'button', class: 'icon-button', 'data-action': 'hold', title: 'Hold the camera while everything else changes', on: { click: () => app.set({ hold: !S().hold }) } });
const cameraTools = el('div', { class: 'floating text' }, holdButton, el('button', { type: 'button', class: 'icon-button', title: 'Frame the flower (F)', on: { click: () => app.frame() } }, icon('frame'), 'Frame'));
const inset = planMap({ onSelect: (id) => app.select(id), onToggleOrder() {}, compact: true });
const insetHost = el('div', { class: 'map-inset' }, inset.node);
const banner = el('div', { class: 'banner', role: 'status', hidden: true });
const modeNote = el('div', { class: 'mode-note', hidden: true }, el('span'), button('Leave', () => app.leaveInspection(), { class: 'button quiet small' }));
const toastNode = el('div', { class: 'toast', role: 'status', hidden: true });
viewport.append(el('div', { class: 'overlay top' }, el('div', { class: 'group-left' }, views.node, projection.node, cameraTools), el('div', { class: 'group-right' }, looks.node)), insetHost, banner, modeNote, toastNode);

const undoButton = iconButton('undo', 'Undo (Z)', () => app.undo(), { 'data-action': 'undo' }), redoButton = iconButton('redo', 'Redo (Shift+Z)', () => app.redo(), { 'data-action': 'redo' });
const docName = el('span', { class: 'doc-name' }), chip = el('button', { type: 'button', class: 'chip', on: { click: () => { bannerClosed = !bannerClosed; render(); } } }), busy = el('span', { class: 'busy', title: 'Solving' });
const presetList = el('div', {}), presetName = el('input', { type: 'text', placeholder: 'Preset name', 'aria-label': 'Preset name', maxLength: 60 });
const item = (text, fn, extra = {}) => el('button', { type: 'button', class: 'menu-item', on: { click: () => { closeMenus(); fn(); } }, ...extra }, text);
const listPresets = () => clear(presetList, Object.entries(app.presets()).map(([name, p]) => el('div', { class: 'preset-row' }, item(el('span', { text: name }), () => app.loadPreset(p)), iconButton('close', `Delete ${name}`, () => { app.deletePreset(name); listPresets(); }))), Object.keys(app.presets()).length ? null : el('p', { class: 'hint', text: 'No presets saved in this browser.' }));
const readJson = async () => { const f = await pickFile(); if (!f) return; let data; try { data = JSON.parse(await f.text()); } catch { toast('Not loaded. The file is not valid JSON.'); return; } if (data?.format === 'flower-bud-snapshot') app.loadSnapshotText(JSON.stringify(data)); else app.loadPreset(data); };
const saveNow = () => { const n = presetName.value.trim(); if (n && app.savePreset(n)) { presetName.value = ''; listPresets(); } else if (!n) presetName.focus(); };
const presetMenu = popover(el('button', { type: 'button', class: 'button', 'data-action': 'presets', text: 'Presets' }), [
  el('h2', { text: 'Saved in this browser' }), presetList, el('div', { class: 'save-row' }, presetName, button('Save', saveNow, { class: 'button primary' })), el('hr'),
  el('h2', { text: 'Start from' }), item('Default flower, 5 + 7 + 9 petals', () => app.loadPreset(defaultRequest())), item('Two petals', () => app.loadPreset(twoPetalRequest())), el('hr'),
  item('Download preset file', () => download(`${S().doc.name}.preset.json`, JSON.stringify(presetOf(S().doc.name), null, 2))), item('Open preset file…', readJson),
], { onOpen: listPresets });
presetName.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveNow(); });
const fileMenu = popover(el('button', { type: 'button', class: 'button', 'data-action': 'files', text: 'Export' }), [
  item('Snapshot of this pose, JSON', async () => { const t = await app.exportSnapshot(); if (t) download(`${S().doc.name}-${num(S().shown.opening * 100, 1)}.snapshot.json`, t); }), item('Petal report, CSV', () => app.exportReport('csv')), item('Petal report, JSON', () => app.exportReport('json')), el('hr'), item('Open snapshot…', readJson),
]);
const closeMenus = () => { presetMenu.close(); fileMenu.close(); };
const topbar = el('header', { class: 'topbar' }, el('h1', { text: 'Flower bud editor' }), docName, undoButton, redoButton, button('Reset', () => app.resetAll(), { title: 'Return everything to the loaded flower' }), el('span', { class: 'divider' }), presetMenu.node, fileMenu.node, el('span', { class: 'spacer' }), el('div', { class: 'status' }, busy, chip));

const side = panels(app), time = timeline(app);
host.replaceChildren(topbar, viewport, time.node, side.node);
const view = new Viewport(stage, {
  onPick: (id) => { if (id !== S().selected) app.select(id); },
  onHover: (id) => { if (id !== S().hovered) store.set({ hovered: id }); stage.style.cursor = id ? 'pointer' : ''; },
  onCamera: () => { if (S().view !== 'free') store.set({ view: 'free' }); },
});

const topOverlay = viewport.querySelector('.overlay.top');
new ResizeObserver(() => { view.insetTop = topOverlay.offsetHeight + 24; }).observe(topOverlay);
view.insetTop = topOverlay.offsetHeight + 24;

let toastTimer;
function toast(text) { toastNode.textContent = text; toastNode.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastNode.hidden = true; }, 4200); }

// ---------- status in plain words ----------
let bannerClosed = false;
const sentence = (t) => { const s = t.trim().replace(/^./, (c) => c.toUpperCase()); return /[.!?]$/.test(s) ? s : `${s}.`; };
const short = (o) => `${Number((o * 100).toFixed(2))}%`;
const joined = (ids) => (ids.length < 2 ? ids.join('') : `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}`);
/** "petals.R1P2.thickness" with a range error becomes "Thickness of R1P2 is 4 mm. Allowed: 0.2 to 1 mm." */
function plain(m) {
  if (m.code !== 'OUT_OF_RANGE' || !m.path || !Array.isArray(m.expected)) return sentence(m.text);
  const parts = m.path.replace(/\[(\d+)\]/g, '.$1').split('.'), scaled = /Scale$/.test(parts.at(-1)), k = scaled ? 100 : 1;
  const unit = scaled ? '%' : m.text.match(/^\S+ \S+ (mm|deg) is/)?.[1] ?? '';
  const name = parts.at(-1).replace(/Scale$/, '').replace(/([A-Z])/g, (c) => ` ${c.toLowerCase()}`);
  const owner = parts[0] === 'petals' ? ` of ${parts[1]}` : parts[0] === 'rings' ? ` of ring ${S().doc.rings[parts[1]]?.id}` : parts.length > 2 || parts[0] === 'base' ? ` of the ${parts[0]}` : '';
  const v = (x) => `${Number((x * k).toFixed(4))}${unit ? ` ${unit}` : ''}`;
  return sentence(`${name}${owner} is ${v(m.observed)}. Allowed: ${Number((m.expected[0] * k).toFixed(4))} to ${v(m.expected[1])}`);
}
/** What happened, who is involved, and where closing stops. */
export function describe(s) {
  const a = s.attempt; if (!a) return null;
  const errors = a.messages.filter((m) => m.level !== 'info'), first = errors[0], ids = (first?.ids ?? []).filter(Boolean);
  const petals = ids.filter((id) => locate(s.doc, id)), at = `at ${short(a.opening)} open`;
  const where = first?.at?.s >= 0.8 ? ' near the tip' : first?.at?.s <= 0.2 ? ' near the base' : first?.at?.s !== undefined ? ' along the blade' : '';
  let title = '';
  if (a.status === 'infeasible') {
    title = { CROSSING: `${joined(ids)} would cross${where} ${at}`, TIP_TRAPPED: `The tip of ${ids[0]} is trapped by ${joined(ids.slice(1))} ${at}`, NO_ROOM: `${ids[0]} has no room next to ${joined(ids.slice(1))} ${at}`, PROFILE_UNREACHABLE: `Ring ${ids[0]} cannot close into this shape` }[first?.code]
      ?? (/^(ORDER|NESTING)/.test(first?.code ?? '') ? `The overlap order of ${joined(petals)} contradicts itself` : `The petals do not fit ${at}`);
  } else if (a.status === 'numerical-failure') title = `The solver did not find an answer ${at}`;
  else if (a.status === 'invalid') title = 'A value is outside its allowed range';
  else if (a.status === 'unverified') title = `Not checked for crossings ${at}`;
  const lines = first ? [plain(first)] : [];
  if (errors.length > 1) lines.push(`${errors.length - 1} more ${errors.length === 2 ? 'problem' : 'problems'} at this pose.`);
  const scan = s.scan;
  if (a.status === 'infeasible' && scan.stop && !scan.stale) lines.push(scan.reached === null ? 'The open flower is already blocked.' : `Closing stops at ${short(scan.reached)} open.`);
  if (a.status !== 'ok' && a.status !== 'unverified' && s.shown) lines.push(s.shown.request === s.doc ? `The view keeps the last valid pose, ${short(s.shown.opening)} open.` : `The view keeps the last valid pose from before this change, ${short(s.shown.opening)} open.`);
  return { title, text: lines.join(' ') };
}
let bannerKey = '';
function renderStatus(s) {
  const status = s.attempt?.status ?? 'none', d = describe(s);
  chip.dataset.status = status; chip.textContent = s.loading ? 'Solving' : STATUS[status] ?? '';
  chip.title = status === 'ok' ? 'No crossings found by the exact triangle check at this pose' : d?.title ?? '';
  busy.classList.toggle('on', s.busy);
  const show = !!d && status !== 'ok' && !bannerClosed, key = `${show}|${d?.title}|${d?.text}|${s.showGhost}`;
  if (key === bannerKey) return;
  bannerKey = key; banner.hidden = !show;
  if (show) clear(banner, el('strong', { text: d.title }), el('p', { text: d.text }), el('div', { class: 'banner-actions' },
    s.shown && status !== 'invalid' && s.shown.request === s.doc && s.shown.opening !== s.opening ? button('Go to last valid pose', () => app.setOpening(S().shown.opening)) : null, S().history.undo ? button('Undo', () => app.undo()) : null,
    s.attempt.ids.length ? button(s.showGhost ? 'Hide ghost' : 'Show ghost', () => app.set({ showGhost: !S().showGhost }), { class: 'button quiet' }) : null));
}

let queued = false;
function render() {
  const s = S();
  side.update(s); time.update(s);
  views.update(); looks.update(); projection.update();
  holdButton.replaceChildren(icon(s.hold ? 'lock' : 'unlock'), s.hold ? 'Camera held' : 'Hold camera'); holdButton.setAttribute('aria-pressed', s.hold);
  docName.textContent = s.doc.name; undoButton.disabled = !s.history.undo; redoButton.disabled = !s.history.redo;
  undoButton.title = s.history.undo ? `Undo ${s.history.undo} (Z)` : 'Nothing to undo'; redoButton.title = s.history.redo ? `Redo ${s.history.redo} (Shift+Z)` : 'Nothing to redo';
  insetHost.hidden = s.tab === 'order' || (s.tab === 'petal' && !s.selected);
  if (!insetHost.hidden) inset.update({ doc: s.doc, order: s.order, selected: s.selected, hovered: s.hovered, blockers: s.blockers });
  const modes = [s.section.on && 'Cut', s.explode.on && 'Exploded', s.isolate && s.selected && `Only ${s.selected}`].filter(Boolean);
  modeNote.hidden = !modes.length; modeNote.firstChild.textContent = `${modes.join(', ')}. The solved pose is unchanged`;
  viewport.classList.toggle('held', s.hold); viewport.classList.toggle('wire', s.look === 'wire');
  renderStatus(s);
}
const scheduleRender = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; render(); }); };

// ---------- reactions ----------
store.subscribe((s, changed) => {
  const has = (...k) => k.some((x) => changed.has(x));
  if (has('doc')) {
    const patch = { docShape: shapeOf(s.doc), scan: { ...s.scan, state: 'idle', stale: s.scan.samples.length > 0, text: s.scan.samples.length ? 'The flower changed since the last motion check' : s.scan.text }, coverage: null, cached: [], cachedCount: [0, 0] };
    if (s.curves?.data) patch.curves = { ...s.curves, stale: s.curves.doc !== s.doc };
    if (s.selected && !locate(s.doc, s.selected)) patch.selected = null;
    if (s.ring >= s.doc.rings.length) patch.ring = 0;
    solver.cancel('scan'); solver.cancel('scan', 'last'); solver.cancel('order'); solver.stopPrefetch();
    store.set(patch);
    later('scan', 1600, autoScan); later('order', 250, runOrder);
    if (s.playing) app.pause();
  }
  if (has('doc', 'opening')) requestPose();
  if (has('opening') && !s.playing) { bannerClosed = false; if (s.coverage && !s.coverage.pending) store.set({ coverage: null }); }
  if (has('direction', 'speed', 'range', 'duration') && s.playing) { playhead = s.opening; prefetch(); }
  if (has('playing') && !s.playing) later('gaps', 500, autoGaps);
  if (has('diagnostics') && s.diagnostics.gaps) later('gaps', 100, autoGaps);
  if (has('shown')) { solver.cancel('gaps'); later('gaps', 700, autoGaps); }
  if (has('hold')) view.setHold(s.hold);
  if (has('selected', 'hovered', 'blockers', 'look', 'section', 'explode', 'isolate', 'diagnostics', 'showGhost', 'targetRadius', 'gaps', 'shown')) {
    const was = view.inspecting, options = {};
    for (const k of ['selected', 'hovered', 'blockers', 'look', 'section', 'explode', 'isolate', 'diagnostics']) if (has(k) || view.options[k] === undefined) options[k] = s[k];
    options.ghost = s.showGhost;
    options.target = { center: [0, 0, s.doc.base.height + s.targetRadius + 1], radius: s.targetRadius };
    options.gaps = s.gaps?.hash === s.shown?.hash ? s.gaps.list : [];
    view.setOptions(options);
    if (was && !view.inspecting && s.shown) {
      const exact = view.displayIsExact() && hashBytes(s.shown.positions) === s.shown.hash;
      store.set({ exactNote: exact ? 'Back on the exact solved pose. Every displayed vertex matches bit for bit.' : 'The displayed pose differs from the solved one.', exactKind: exact ? 'good' : 'bad' });
    }
  }
  scheduleRender();
});

document.addEventListener('keydown', (e) => {
  const t = e.target, typing = t.matches?.('input[type="text"], input[type="number"], select, textarea');
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && key === 'z') { if (typing && t.dataset.dirty) return; e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); return; }
  if ((e.ctrlKey || e.metaKey) && key === 'y') { e.preventDefault(); app.redo(); return; }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === ' ' && !t.closest?.('button, summary, [role="button"], input')) { e.preventDefault(); app.togglePlay(); }
  else if (key === 'z') { if (e.shiftKey) app.redo(); else app.undo(); }
  else if (key === 'f') app.frame();
  else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !t.matches?.('input, [role="radio"], [role="tab"], [role="slider"]')) { e.preventDefault(); app.pause(); app.setOpening(clamp01(S().opening + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.001 : 0.01))); }
  else if (e.key === 'Escape') { if (view.inspecting) app.leaveInspection(); else if (S().selected) app.select(null); }
});

// A button pressed with the mouse gives focus back, so that space always plays.
document.addEventListener('click', (e) => { const b = e.detail > 0 && e.target.closest?.('button'); if (b && !b.closest('.popover')) b.blur(); });

/** Everything solved, state applied, interface drawn. */
async function settled() { await solver.settled(); render(); await new Promise((r) => setTimeout(r)); await solver.settled(); }

render(); view.setOptions({ target: null });
requestPose(); later('order', 400, runOrder); later('scan', 2500, autoScan);

window.__editor = {
  app, store, solver, view, describe: () => describe(S()), settled, petalValue, setPetalValue, hashBytes,
  get state() { return S(); },
  positionsHash: () => S().shown?.hash ?? null,
  displayedHash: () => (view.shown ? hashBytes(view.geometry.getAttribute('position').array) : null),
  setOpening: async (o) => { app.setOpening(o); await settled(); return S().shown.hash; },
  select: async (id) => { app.select(id); await settled(); },
  /** Tests on machines without a graphics card draw only the frames they need. */
  setAutoDraw(on) { view.autoDraw = on; if (on) view.invalidate(); },
  setAutoChecks(on) { auto = on; if (!on) { for (const t of Object.values(timers)) clearTimeout(t); for (const n of ['scan', 'gaps', 'order']) solver.cancel(n); solver.cancel('scan', 'last'); } },
  draw() { render(); view.draw(); view.finish(); return view.lastDrawMs; },
  runGaps, runScan, runOrder,
};
