// Studio wiring: one mesh on screen, one inspection of exactly that mesh.
import { loadSnapshot, serializeSnapshot, defaultPolicy } from '../src/core/snapshot.js';
import { fixtures, compareReport } from '../src/fixtures/index.js';
import { PRESET_SCHEMA } from '../src/build/session.js';
import { Lane } from './engine.js';
import { GeneratorPanel, BUILTIN } from './generator-panel.js';
import { ReportPanel, swatch } from './report-panel.js';
import { IntervalPanel } from './interval-panel.js';
import { Tour } from './tour.js';
import { SeamMap, MapData } from './seammap.js';
import { Viewer } from './view3d.js';
import { sectionRange, seamFrame, add, mul } from './geometry.js';
import { CLASSES, CLASS_ORDER, materialColor } from './palette.js';
import { classLabel, du, el, largestBreak, num, percent, plural, verdictWord } from './format.js';
import { download, fileName } from './store.js';

const $ = (id) => document.getElementById(id);
const radio = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;
const setRadio = (name, value) => { for (const i of document.querySelectorAll(`input[name="${name}"]`)) i.checked = i.value === value; };
const onRadio = (name, fn) => { for (const i of document.querySelectorAll(`input[name="${name}"]`)) i.addEventListener('change', () => fn(i.value)); };

const state = { item: null, base: null, source: 'generator', userMode: 'exact', selection: null, dropped: 0, build: null };
const waiting = new Set();

// --- components ------------------------------------------------------------------------

const viewer = new Viewer($('scene'), { onPick: (hit) => (hit ? pickTriangle(hit.tri, hit.point) : clearSelection()), onChange: () => { $('fit-hint').hidden = !state.item || viewer.meshInView(); } });
const map = new SeamMap({ map: $('map'), lens: $('lens'), section: $('closeup') }, { onHover: hoverText, onSelect: pickOnMap, onFocus: lensControls });
const panel = new ReportPanel({ onSelect: (e) => selectEvent(e), onFocusSeam: focusSeam, onZoom: zoomToWitness, onClear: clearSelection });
const lane = new Lane({ onBusy: () => settle() });
const batch = new Lane({ patience: 0 });
map.onReading = (r) => {
  const text = r.gap === null ? 'A and B do not face each other here.'
    : r.touching ? 'Opening 0: the surfaces meet here.'
      : r.gap > 0 ? `Opening ${du(r.gap)}, ${num(r.gap / r.tolerance, 2)} \u00d7 tolerance.` : `Overlap ${du(-r.gap)}, ${num(-r.gap / r.tolerance, 2)} \u00d7 tolerance.`;
  $('gap-read').textContent = `s ${num(r.s)}, t ${num(r.t)}. ${text}`;
};

// --- one mesh, one inspection ----------------------------------------------------------

/** item: { snapshot, name, source, fixture?, policy?, preview?, report? } */
function display(item) {
  item.frame ??= seamFrame(item.snapshot);
  // An edit or a preview keeps cursor and section where they are. A different mesh starts at its largest break, or in the middle without one.
  const other = !state.item || state.item.source !== item.source || state.item.fixture !== item.fixture || (item.source === 'file' && !item.preview && state.base !== item);
  state.item = item;
  if (!item.preview) state.base = item;
  state.selection = null;
  viewer.setSnapshot(item.snapshot, item.frame);
  if (!viewer.placed) { viewer.placed = true; viewer.view('angled'); }
  sectionControls(other);
  const a = item.snapshot.arrays;
  $('mesh-caption').textContent = `${item.name}. ${plural(a.positions.data.length / 3, 'vertex', 'vertices')}, ${plural(a.indices.data.length / 3, 'triangle')}`;
  legend();
  if (item.report && item.mode === mode()) showReport(item); else inspectItem(item);
  if (other) { map.setFocus(item.data.length / 2, middleT(item.data), { pinned: false }); map.setLensZoom(12); }
}

const middleT = (d) => Math.min(Math.max(0, d.tRange[0]), d.tRange[1]);
const mode = () => radio('mode');
const policyOf = (item) => ({ ...(item.fixture?.policy ?? {}), mode: mode() });

async function inspectItem(item) {
  item.report = null; item.status = 'pending'; item.error = null; item.mode = mode();
  showReport(item);
  const answer = await lane.run('inspect', { snapshot: item.snapshot, policy: policyOf(item) });
  if (answer.stale || state.item !== item) { state.dropped++; settle(); return; } // outdated answer: never shown
  item.elapsed = answer.ms;
  if (answer.ok) { item.report = answer.result; item.status = 'done'; } else { item.status = 'failed'; item.error = answer.error; }
  showReport(item);
  settle();
}

function comparison(item) {
  const f = item.fixture;
  if (!f || item.preview || f.interval) return null;
  const expected = f.expected.verdict, native = f.policy?.mode ?? 'exact';
  if (item.mode !== native) return { expected, state: 'none', note: `The expected outcome was written for the ${native} reading.` };
  if (item.status !== 'done') return { expected, state: 'none' };
  const wrong = compareReport(item.report, f.expected);
  return { expected, observed: item.report.verdict, state: wrong.length ? 'mismatch' : 'match', note: wrong.length ? wrong.map((w) => `${w.field}: expected ${brief(w.expected)}, observed ${brief(w.observed)}`).join('. ') : f.expected.notes };
}
const brief = (x) => {
  if (Array.isArray(x?.s)) return `s ${x.s.map((v) => num(v)).join(' to ')}`;
  if (Array.isArray(x) && x[0]?.s0 !== undefined) return x.map((g) => `s ${num(g.s0)} to ${num(g.s1)} ${g.class}`).join(' and ');
  const t = typeof x === 'string' ? x : JSON.stringify(x); return t === undefined ? 'nothing' : t.length > 90 ? `${t.slice(0, 90)}\u2026` : t;
};

function showReport(item) {
  const report = item.report ?? null;
  item.data = new MapData(item.snapshot, item.frame, report);
  map.setData(item.data);
  viewer.setReport(report, item.data.route);
  panel.render({ report, status: item.status, error: item.error, elapsed: item.elapsed, comparison: comparison(item) });
  if (state.source === 'generator' && !item.preview) generator.renderValues(item.status);
  if (item.fixture && item.status === 'done' && !item.preview) recordOutcome(item.fixture, item.report);
  if (item.source === 'file') fileValues(item);
  const tolerance = report?.tolerance ?? defaultPolicy(item.snapshot).tolerance;
  $('tolerance').textContent = `tolerance ${du(tolerance)}`;
  $('export-report').disabled = !report;
  legend();
  hoverText(null);
}

// --- selection -------------------------------------------------------------------------

const triangleInfo = (t) => {
  const s = state.item.snapshot, m = viewer.materialOf(t);
  return { material: m?.name ?? `material ${s.arrays.materialIds.data[t]}`, id: s.arrays.triangleIds?.data[t] ?? null };
};
const centroid = (points) => mul(points.reduce(add, [0, 0, 0]), 1 / points.length);

function selectEvent(event) {
  const { frame } = state.item;
  state.selection = { event, triangles: event.triangles, describe: triangleInfo };
  viewer.select(event.triangles);
  map.select(event.triangles);
  const at = event.s && event.t ? { s: (event.s[0] + event.s[1]) / 2, t: (event.t[0] + event.t[1]) / 2 } : frame.toST(centroid(event.points?.length ? event.points : viewer.triangle(event.triangles[0])));
  // Frame the overlap when it has a size, else the smaller of the two triangles.
  const spread = (list) => { const q = list.map((p) => frame.toST(p)).filter(Boolean); return q.length ? Math.max(...['s', 't'].map((k) => Math.max(...q.map((x) => x[k])) - Math.min(...q.map((x) => x[k])))) : 0; };
  const size = spread(event.points ?? []) || Math.min(...event.triangles.map((t) => spread(viewer.triangle(t))));
  if (at) map.setFocus(at.s, at.t, { pinned: true, window: size ? size * 3 : null });
  panel.select(state.selection);
}

function selectTriangle(tri, s, t) {
  const data = state.item.data, cell = data.cellOf.get(tri), cls = cell?.class ?? null;
  state.selection = { triangles: [tri], class: cls, cell, describe: triangleInfo };
  viewer.select([tri]); map.select([tri]);
  if (s !== undefined) map.setFocus(s, t, { pinned: true });
  panel.select(state.selection);
}

function pickTriangle(tri, point) {
  const events = [...(state.item.data.eventsOf.get(tri) ?? [])].sort((a, b) => CLASS_ORDER.indexOf(a.class) - CLASS_ORDER.indexOf(b.class));
  if (events.length) { selectEvent(events[0]); return; }
  const q = state.item.frame.toST(point);
  if (q?.inside && state.item.data.cellOf.has(tri)) selectTriangle(tri, q.s, q.t); else selectTriangle(tri);
}

function pickOnMap({ cells, event }) {
  if (event) { selectEvent(event); return; }
  const cell = cells[0];
  if (!cell) { clearSelection(); return; }
  // Prefer the witness pair made of the two triangles that are both under the cursor.
  const under = new Set(cells.map((c) => c.tri)), events = state.item.data.eventsOf.get(cell.tri) ?? [];
  const pair = events.find((e) => e.class === cell.class && e.triangles.every((t) => under.has(t))) ?? events.find((e) => e.class === cell.class);
  if (!pair) { selectTriangle(cell.tri); return; }
  state.selection = { event: pair, triangles: pair.triangles, describe: triangleInfo };
  viewer.select(pair.triangles); map.select(pair.triangles); panel.select(state.selection);
}

function clearSelection() { state.selection = null; viewer.select([]); map.select([]); panel.select(null); }

function zoomToWitness() {
  const q = state.selection;
  if (!q) return;
  // Centre on the event itself, wide enough to show the smaller of its triangles.
  const corners = q.triangles.map((t) => viewer.triangle(t)), points = q.event?.points ?? [];
  const reach = Math.min(...corners.map(([a, ...rest]) => Math.max(...rest.map((x) => Math.hypot(x[0] - a[0], x[1] - a[1], x[2] - a[2]))) / 2));
  if (points.length) viewer.zoomTo(points, reach); else viewer.zoomTo(corners.flat());
}

function focusSeam(s, width) {
  const d = state.item.data, near = d.route;
  const t = near.length ? near.reduce((a, q) => (Math.abs(q.t) < Math.abs(a.t) ? q : a)).t : middleT(d);
  map.setFocus(s, t, { pinned: true, window: width ? Math.max(width, 1e-9) : undefined });
}

function hoverText(q) {
  const out = $('hover-read');
  if (!q) { out.textContent = state.item?.data.cells.length ? 'Move over the map to read it, click to pin and select.' : state.item?.status === 'pending' ? 'Inspecting.' : 'This mesh has no mapped seal surface.'; return; }
  const worst = ['A', 'B'].map((side) => q.cells.find((c) => c.side === side)).filter(Boolean); // cells come worst first
  const parts = worst.map((c) => `${c.side}: triangle ${c.tri}, ${triangleInfo(c.tri).material}, ${classLabel(c.class).toLowerCase()}, ${percent(c.coveredFraction)} covered${c.clearance > 0 ? `, clearance ${du(c.clearance)}` : ''}`);
  out.textContent = `s ${num(q.s)}, t ${num(q.t)}. ${parts.join('. ') || 'No seal surface here'}`;
}

function lensControls(focus) {
  $('lens-zoom').value = String(Math.log10(map.lensZoom));
  $('lens-read').textContent = `${num(map.lensZoom, 1)}\u00d7`;
  $('unpin').hidden = !focus.pinned;
}

// --- view controls ---------------------------------------------------------------------

function setPaint(value) { setRadio('paint', value); viewer.setMode(value); legend(); }
function setHalf(value) { setRadio('half', value); viewer.setHalf(value); }
function setOverlay(name, on) { document.querySelector(`[data-overlay="${name}"]`).checked = on; viewer.setOverlay(name, on); }
function setView(name) { viewer.view(name); setRadio('projection', viewer.cameraState().projection); }

function sectionControls(reset = false) {
  const axis = $('section-axis').value, [lo, hi] = sectionRange(state.item.frame, axis, state.item.snapshot.arrays.positions.data), slider = $('section-value');
  if (reset) state.sectionValue = axis === 's' ? state.item.frame.length / 2 : 0;
  slider.min = String(lo); slider.max = String(hi); slider.value = String(state.sectionValue);
  applySection();
}
function applySection() {
  const on = $('section-on').checked, axis = $('section-axis').value;
  for (const id of ['section-axis', 'section-value', 'section-flip', 'section-cap']) $(id).disabled = !on;
  $('section-read').textContent = on ? `${{ s: 's', t: 't', h: 'h' }[axis]} ${num(state.sectionValue)} du` : '';
  viewer.setSection({ on, axis, value: state.sectionValue, flip: $('section-flip').checked, cap: $('section-cap').checked });
}
function setSection({ on = false, axis = 's', value, flip = false, cap = true }) {
  $('section-on').checked = on; $('section-axis').value = axis; $('section-flip').checked = flip; $('section-cap').checked = cap;
  sectionControls(true);
  if (value !== undefined) { state.sectionValue = value; $('section-value').value = String(value); applySection(); }
}

function legend() {
  const host = $('scene-legend'), paint = radio('paint'), key = (color, text) => el('span', { class: 'key' }, el('i', { class: 'swatch', style: `background:${color}` }), text);
  host.hidden = paint !== 'material' && paint !== 'events';
  if (paint === 'material') { const used = new Set(state.item?.snapshot.arrays.materialIds.data); host.replaceChildren(...(state.item?.snapshot.materials ?? []).filter((m) => used.has(m.id)).map((m) => key(materialColor(m), m.name))); }
  if (paint === 'events') host.replaceChildren(...CLASS_ORDER.map((c) => key(c === 'separated' ? '#b4bdc5' : CLASSES[c].color, CLASSES[c].label)), key('#dfe3e6', 'No close pair'));
}

for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => setView(b.dataset.view));
$('fit').addEventListener('click', () => viewer.fit());
$('fit-hint').addEventListener('click', () => viewer.fit());
onRadio('projection', (v) => viewer.setProjection(v));
onRadio('paint', setPaint);
onRadio('half', setHalf);
for (const c of document.querySelectorAll('[data-overlay]')) c.addEventListener('change', () => viewer.setOverlay(c.dataset.overlay, c.checked));
$('section-on').addEventListener('change', applySection);
$('section-axis').addEventListener('change', () => sectionControls(true));
$('section-value').addEventListener('input', () => { state.sectionValue = Number($('section-value').value); applySection(); });
$('section-flip').addEventListener('change', applySection);
$('section-cap').addEventListener('change', applySection);
document.addEventListener('pointerdown', (e) => { const m = $('layers'); if (m.open && !m.contains(e.target)) m.open = false; });
$('layers').addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('layers').open = false; $('layers').querySelector('summary').focus(); } });
$('lens-zoom').addEventListener('input', () => map.setLensZoom(10 ** Number($('lens-zoom').value)));
$('unpin').addEventListener('click', () => map.setFocus(map.focus.s, map.focus.t, { pinned: false }));
onRadio('section-mode', (v) => map.setSectionMode(v));
onRadio('mode', (v) => { state.userMode = v; if (state.item) inspectItem(state.item); });

// --- tabs ------------------------------------------------------------------------------

function tabs(ids, onShow) {
  const list = ids.map((id) => $(id));
  const show = (tab, focus = false) => {
    for (const t of list) { const on = t === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; $(t.getAttribute('aria-controls')).hidden = !on; }
    if (focus) tab.focus();
    onShow(tab.id);
  };
  for (const [i, t] of list.entries()) {
    t.addEventListener('click', () => show(t));
    t.addEventListener('keydown', (e) => { const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (step) { e.preventDefault(); show(list[(i + step + list.length) % list.length], true); } });
  }
  return (id) => show($(id));
}
const showSource = tabs(['tab-generator', 'tab-library', 'tab-file'], (id) => {
  if (id === 'tab-generator' && state.source !== 'generator') showGenerator();
});
const showBoard = tabs(['tab-map', 'tab-interval'], () => map.invalidate());

// --- banner ----------------------------------------------------------------------------

function banner(kind, badge, text, action) {
  const host = $('banner');
  host.hidden = !kind;
  if (!kind) { host.replaceChildren(); return; }
  host.className = `banner ${kind}`;
  host.replaceChildren(...(badge ? [el('strong', {}, badge)] : []), el('span', {}, text), ...(action ? [el('button', { type: 'button', onclick: action.run }, action.label)] : []));
}

// --- generator -------------------------------------------------------------------------

function showGenerator() {
  const { current } = generator.session;
  banner(null);
  state.source = 'generator';
  setHistory(true);
  if (radio('mode') !== state.userMode) setRadio('mode', state.userMode);
  if (current) display(generatorItem ?? (generatorItem = makeGeneratorItem(current)));
}
let generatorItem = null;
const makeGeneratorItem = (current) => ({ snapshot: current.snapshot, name: `Split gasket, ${current.fixture.kind === 'flat' ? 'flat' : 'curved 20\u00b0'}`, source: 'generator' });
function setHistory(on) { const s = generator.session; $('undo').disabled = !on || !s.canUndo; $('redo').disabled = !on || !s.canRedo; $('reset').disabled = !on; }

function onAttempt(attempt, session) {
  state.build = { status: attempt.status, ms: session.current?.timing?.totalMs ?? null };
  const switched = state.source !== 'generator';
  if (attempt.ok) {
    banner(null);
    generatorItem = makeGeneratorItem(session.current);
    showGenerator();
  } else {
    if (switched) showGenerator();
    const word = { infeasible: 'Infeasible', 'numerical-failure': 'Numerical failure', unverified: 'Unverified' }[attempt.status] ?? attempt.status;
    banner(attempt.status === 'unverified' ? 'warn' : 'error', word, `${attempt.message}. The last valid mesh stays on screen.`);
    generator.renderValues(state.item?.status);
  }
}
const generator = new GeneratorPanel({ onAttempt });
$('undo').addEventListener('click', () => generator.undo());
$('redo').addEventListener('click', () => generator.redo());
$('reset').addEventListener('click', () => generator.reset());
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || state.source !== 'generator' || e.target.matches?.('input[type="text"]')) return;
  const key = e.key.toLowerCase(), redo = key === 'y' || (key === 'z' && e.shiftKey);
  if (key !== 'z' && key !== 'y') return;
  e.preventDefault();
  if (redo ? generator.session.canRedo : generator.session.canUndo) generator[redo ? 'redo' : 'undo']();
});

// --- fault library ---------------------------------------------------------------------

const outcomes = new Map();
const rows = new Map();
const INTERVAL_WORDS = { clear: 'clear', 'allowed-contact': 'contact', fault: 'fault', unresolved: 'unresolved' };
const word = (f, v) => (f.interval ? INTERVAL_WORDS[v] ?? v : verdictWord(v).toLowerCase());

function recordOutcome(f, report) {
  if (f.interval ? report.schema !== 'gasket-closure-interval' : report.mode !== (f.policy?.mode ?? 'exact')) return;
  const wrong = compareReport(report, f.expected);
  outcomes.set(f.id, { verdict: report.verdict, wrong });
  rows.get(f.id).outcome.replaceChildren(`Expected ${word(f, f.expected.verdict)}, observed ${word(f, report.verdict)} `, el('span', { class: `badge ${wrong.length ? 'bad' : 'good'}` }, wrong.length ? 'Differs' : 'Matches'));
}

function buildLibrary() {
  const group = (title, list) => [el('li', {}, el('h3', {}, title)), ...list.map((f) => {
    const outcome = el('small', { class: 'outcome' }, `Expected ${word(f, f.expected.verdict)}`);
    const button = el('button', { type: 'button', onclick: () => loadFixture(f.id) }, el('b', {}, f.title), el('small', {}, f.description), outcome);
    rows.set(f.id, { button, outcome });
    return el('li', {}, button);
  })];
  $('fixture-list').replaceChildren(...group('Meshes', fixtures.filter((f) => !f.interval)), ...group('Motions', fixtures.filter((f) => f.interval)));
}

function loadFixture(id) {
  const f = fixtures.find((x) => x.id === id);
  if (!f) throw new RangeError(`unknown fixture ${id}`);
  let snapshot;
  try { snapshot = f.make(); } catch (error) { banner('error', 'Fixture not built', `${f.title}: ${error.message}. The last valid mesh stays on screen.`); return false; }
  banner(null);
  state.source = 'library';
  setHistory(false);
  showSource('tab-library');
  for (const [key, { button }] of rows) if (key === id) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current');
  setRadio('mode', f.policy?.mode ?? 'exact');
  map.expectNewMesh();
  display({ snapshot, name: f.title, source: 'library', fixture: f });
  if (f.interval) { showBoard('tab-interval'); interval.choose(id); } else showBoard('tab-map');
  return true;
}

$('check-all').addEventListener('click', async () => {
  const button = $('check-all'), note = $('library-note');
  if (batch.busy) { batch.cancel(); return; }
  button.textContent = 'Stop';
  let done = 0, wrong = 0;
  for (const f of fixtures) {
    note.textContent = `Checking ${done + 1} of ${fixtures.length}: ${f.title}.`;
    const answer = await (f.interval ? batch.run('interval', { frames: f.interval.frames, motion: f.interval.motion, policy: { mode: 'exact', ...f.policy } }) : batch.run('inspect', { snapshot: f.make(), policy: { mode: 'exact', ...f.policy } }));
    if (answer.stale) { note.textContent = `Stopped after ${done} of ${fixtures.length}.`; button.textContent = 'Check all'; settle(); return; }
    done++;
    if (answer.ok) recordOutcome(f, answer.result);
    else { outcomes.set(f.id, { verdict: null, wrong: [answer.error] }); rows.get(f.id).outcome.replaceChildren(`Expected ${word(f, f.expected.verdict)}. The check did not finish: ${answer.error} `, el('span', { class: 'badge bad' }, 'Not verified')); }
    if (outcomes.get(f.id).wrong.length) wrong++;
  }
  note.textContent = wrong ? `${wrong} of ${done} differ from the expected outcome.` : `All ${done} match the expected outcome.`;
  button.textContent = 'Check all';
  settle();
});

// --- mesh files ------------------------------------------------------------------------

function showMesh(snapshot, name) {
  banner(null);
  state.source = 'file';
  setHistory(false);
  showSource('tab-file');
  showBoard('tab-map');
  setRadio('mode', state.userMode);
  map.expectNewMesh();
  display({ snapshot, name, source: 'file' });
}

async function openFile(file) {
  if (!file) return;
  const note = $('file-note');
  try {
    const raw = JSON.parse(await file.text());
    if (raw?.schema === PRESET_SCHEMA) { showSource('tab-generator'); generator.load(raw); return; }
    const snapshot = loadSnapshot(raw);
    showMesh(snapshot, snapshot.name === 'untitled' ? file.name : snapshot.name);
    note.replaceChildren(el('span', { class: 'badge good' }, 'Loaded'), file.name);
  } catch (error) {
    if (state.source !== 'file') showSource('tab-file');
    const why = error instanceof SyntaxError ? 'this is not valid JSON' : error.message;
    note.replaceChildren(el('span', { class: 'badge bad' }, 'Not loaded'), `${file.name}: ${why}`);
    banner('error', 'File refused', `${file.name}: ${why}${error.code ? ` (${error.code})` : ''}. The last valid mesh stays on screen.`);
  }
}

function fileValues(item) {
  const s = item.snapshot, row = (a, b) => el('tr', {}, el('th', { scope: 'row' }, a), el('td', {}, b));
  $('file-values').replaceChildren(el('tbody', {}, row('Name', s.name), row('Vertices', (s.arrays.positions.data.length / 3).toLocaleString('en-US')), row('Triangles', (s.arrays.indices.data.length / 3).toLocaleString('en-US')), row('Materials', String(s.materials.length)), row('Allowed pairs', String(s.allowedPairs.length)), row('Seam length', s.seal ? du(item.frame.length) : 'no seal declared'), row('Reference half-width', du(s.referenceHalfWidth))));
}

$('file-open').addEventListener('click', () => $('file-input').click());
$('file-input').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; openFile(f); });
let drags = 0;
const hasFile = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
document.addEventListener('dragenter', (e) => { if (hasFile(e)) { e.preventDefault(); drags++; $('drop-shade').hidden = false; } });
document.addEventListener('dragover', (e) => { if (hasFile(e)) e.preventDefault(); });
document.addEventListener('dragleave', (e) => { if (hasFile(e) && --drags <= 0) { drags = 0; $('drop-shade').hidden = true; } });
document.addEventListener('drop', (e) => { if (!hasFile(e)) return; e.preventDefault(); drags = 0; $('drop-shade').hidden = true; openFile(e.dataTransfer.files[0]); });

$('export-snapshot').addEventListener('click', () => { const { snapshot, name } = state.item; download(fileName(name, 'snapshot'), JSON.stringify(serializeSnapshot(snapshot))); });
$('export-report').addEventListener('click', () => { const { report, name } = state.item; if (report) download(fileName(name, 'report'), JSON.stringify(report, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v), 1)); });

// --- interval --------------------------------------------------------------------------

const interval = new IntervalPanel($('panel-interval'), fixtures.filter((f) => f.interval), {
  request: () => ({ request: generator.session.request, fixture: generator.session.fixture }),
  policy: (f) => ({ ...(f?.policy ?? {}), mode: mode() }),
  onPreview(p) {
    if (!p) { if (state.item?.preview) { banner(null); display(state.base); } return; }
    banner('info', 'Interval preview', `${p.name}. Position t ${num(p.t, 5)}, the verdict is for this position only.`, { label: 'Leave preview', run: () => interval.on.onPreview(null) });
    display({ snapshot: p.snapshot, name: `${p.name}, t ${num(p.t, 5)}`, source: state.base?.source, fixture: state.base?.fixture, preview: true });
  },
  onSelect(triangles) { viewer.select(triangles); map.select(triangles); },
  onDone: (f, report) => { if (f) recordOutcome(f, report); settle(); },
});

// --- tour ------------------------------------------------------------------------------

/** Everything a tour step may set, in one place. Unlike an edit, a step does place the camera. */
async function stageView({ view = 'angled', paint = 'clean', half = 'both', section = {}, overlays = {}, focus = 'middle' }) {
  showBoard('tab-map');
  setPaint(paint); setHalf(half); setSection(section); setView(view);
  for (const [name, on] of Object.entries({ events: true, witnesses: true, contact: false, route: true, loops: false, stations: true, ...overlays })) setOverlay(name, on);
  const item = state.item;
  await whenIdle();
  if (state.item !== item || !item.report) return;
  const g = largestBreak(item.report.coverage);
  const fault = item.report.events.find((e) => e.class === 'crossing' && e.s) ?? item.report.events.find((e) => e.class === 'invalid-coincidence' && e.s);
  if (focus === 'fault' && fault) selectEvent(fault);
  else if (typeof focus === 'object') { map.setFocus(focus.s, focus.t, { pinned: true }); map.setLensZoom(focus.zoom); }
  else if (focus === 'break' && g) focusSeam((g.s0 + g.s1) / 2, Math.max(g.length * 4, 1e-9));
  else { map.setFocus(item.data.length / 2, 0, { pinned: true }); map.setLensZoom(12); }
}
const tour = new Tour($('tour'), {
  generator(partial, kind, view) { showSource('tab-generator'); generator.load({ ...BUILTIN[0], name: 'tour', request: { ...BUILTIN[0].request, ...partial }, fixture: { kind, scale: 1 } }); return stageView(view); },
  fixture(id, view) { loadFixture(id); return stageView(view); },
  async transfer(view) { if (await openTransfer('corner-defect')) await stageView(view); },
}, { onEnd: () => $('tour-open').focus() });
$('tour-open').addEventListener('click', () => tour.show(0));

// Meshes written by transfer/generate-transfer.mjs, read as plain files like any outside mesh.
const TRANSFER = [
  ['corner-closed', 'Curved corner, closed'], ['corner-defect', 'Curved corner, narrow defect'], ['corner-hairline', 'Curved corner, hairline'],
  ['corner-crossing', 'Curved corner, crossing'], ['corner-defect-x100', 'Curved corner, defect, 100\u00d7 scale'],
];
async function openTransfer(id) {
  const file = `${id}.json`;
  try {
    const answer = await fetch(new URL(`../examples/transfer/${file}`, import.meta.url));
    if (!answer.ok) throw new Error(`the server answered ${answer.status}`);
    showMesh(loadSnapshot(await answer.text()), TRANSFER.find(([k]) => k === id)[1]);
    $('file-note').replaceChildren(el('span', { class: 'badge good' }, 'Loaded'), file);
    return true;
  } catch (error) { banner('error', 'File refused', `examples/transfer/${file}: ${error.message}. The last valid mesh stays on screen.`); return false; }
}
$('examples').replaceChildren(el('h2', {}, 'Supplied outside meshes'), el('p', { class: 'muted small' }, 'Written by a separate script that shares only the file format.'), el('ul', { class: 'fixtures' }, TRANSFER.map(([id, title]) => el('li', {}, el('button', { type: 'button', onclick: () => openTransfer(id) }, el('b', {}, title), el('small', {}, `examples/transfer/${id}.json`))))));

// --- idle tracking and test hook -------------------------------------------------------

const busy = () => lane.busy || batch.busy || interval.lane.busy || state.item?.status === 'pending' || !!viewer.pending || !!map.pending;
function settle() { if (waiting.size) requestAnimationFrame(check); }
function check() { if (!waiting.size) return; if (busy()) { setTimeout(check, 15); return; } for (const done of waiting) done(); waiting.clear(); }
function whenIdle() { return new Promise((resolve) => { waiting.add(resolve); setTimeout(check, 0); }); }

$('legend').replaceChildren(...['allowed-contact', 'separated', 'crossing', 'invalid-coincidence', 'unresolved'].map((c) => el('li', { class: 'key' }, swatch(c), CLASSES[c].label)), el('li', { class: 'key' }, el('i', { class: 'route-key', 'aria-hidden': 'true' }), 'Leak route'));
document.querySelector('.route-key').parentElement.title = 'Drawn straight where that stays clear of contact. The exported report holds the route cell by cell.';
buildLibrary();
onAttempt(generator.session.lastAttempt, generator.session);

/** For automated tests only. Not an API: it may change with the studio. */
window.__studio = {
  getState() {
    const i = state.item, a = i?.snapshot.arrays;
    return {
      source: state.source, name: i?.name ?? null, fixture: i?.fixture?.id ?? null, preview: !!i?.preview, mode: mode(),
      request: generator.session.request, fixtureKind: generator.session.fixture.kind,
      attempt: (({ ok, status, code, message }) => ({ ok, status, code, message }))(generator.session.lastAttempt),
      banner: $('banner').hidden ? null : $('banner').textContent,
      verdict: i?.report?.verdict ?? null, inspection: i?.status ?? null, coverage: i?.report?.coverage?.fraction ?? null, path: i?.report?.path?.status ?? null,
      interval: interval.result ? { verdict: interval.result.verdict, segments: interval.result.segments.map(({ t0, t1, state: s }) => ({ t0, t1, state: s })) } : null,
      meshHash: viewer.meshHash(), vertices: a ? a.positions.data.length / 3 : 0, triangles: a ? a.indices.data.length / 3 : 0,
      camera: viewer.cameraState(), view: { ...structuredClone(viewer.options), focus: { ...map.focus }, lensZoom: map.lensZoom, reading: map.reading },
      selection: state.selection ? { triangles: [...state.selection.triangles], event: state.selection.event?.id ?? null } : null,
      timings: { buildMs: state.build?.ms ?? null, inspectMs: i?.elapsed ?? null, drawMs: viewer.timing.draw, presentMs: viewer.timing.present },
      frames: viewer.frames, staleDropped: state.dropped, busy: busy(),
      outcomes: Object.fromEntries([...outcomes].map(([k, v]) => [k, { verdict: v.verdict, mismatches: v.wrong.length }])),
    };
  },
  async setRequest(partial, fixtureKind) { showSource('tab-generator'); const a = generator.set(partial, fixtureKind); await whenIdle(); return { ok: a.ok, status: a.status, message: a.message }; },
  async loadFixture(id) { loadFixture(id); await whenIdle(); return this.getState(); },
  async loadSnapshot(json) { showMesh(loadSnapshot(json), 'test mesh'); await whenIdle(); return this.getState(); },
  report: () => state.item?.report ?? null,
  whenIdle,
};
