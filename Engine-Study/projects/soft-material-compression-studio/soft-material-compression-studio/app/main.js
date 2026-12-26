// Wires the design, the engine, the viewports and the panels together.
import { sectionLoops } from '../core/index.js';
import { cssGradient, niceCeil } from './colour.js';
import { buildMotionControls, buildSampleControls } from './controls.js';
import { download, formatNumber, h, menu, pickFile, s, segmented } from './dom.js';
import { Engine, SIDES } from './engine.js';
import { listReviewCases, loadReviewCase } from './examples.js';
import {
  comparisonJSON, fixtureJSON, measurementsCSV, readComparison, readFixture, readSnapshot, replayComparison, sectionCSV, snapshotJSON,
} from './files.js';
import { renderDiagnostics, renderMeasurements, statusChip } from './panel.js';
import { BulgePlot, SectionPlot, bulgeRange, lineKey } from './plots.js';
import { builtInPresets } from './presets.js';
import { DesignStore, defaultDesign, readDesign, savedPresets } from './state.js';
import { Viewport } from './viewport.js';
import { witnessSegments } from './witness.js';
import { failureText, statusOf } from './wording.js';

const $ = (id) => document.getElementById(id);
const CYCLE_SECONDS = 5;

const store = new DesignStore(defaultDesign());
const view = {
  layout: 'both',
  surface: 'matte',
  show: { outline: true, restOutline: true, dots: true, rings: true, contact: true, press: true, stops: true, section: true, trails: false },
  section: { axis: 'x', offset: 0 },
  cutaway: false,
  holdScale: false,
  range: [0, 1],
};
let diagnostics = false;
let playing = null;
let drawMs = null;
let framesDrawn = 0;
let sections = {};
let presetSetup = null;
let reviewCases = [];

const engine = new Engine(() => refresh());
const viewport = openViewport();

function openViewport() {
  try {
    return new Viewport($('stage'), {
      onSectionDrag: (offset) => setSection({ offset }),
      onCamera: drawTriad,
      onDrawn: (ms) => { drawMs = ms; framesDrawn++; },
    });
  } catch (error) {
    $('stage').append(h('p', {}, 'The 3D view could not start. This browser needs WebGL 2 with graphics acceleration turned on.'));
    throw error;
  }
}

// ---- Header ----

const presetSelect = h('select', { 'aria-label': 'Preset' });
const undoButton = h('button', { type: 'button', title: 'Undo (Ctrl+Z)', onclick: () => store.undo() }, 'Undo');
const redoButton = h('button', { type: 'button', title: 'Redo (Ctrl+Shift+Z)', onclick: () => store.redo() }, 'Redo');
const diagnosticsButton = h('button', { type: 'button', 'aria-pressed': 'false', title: 'Checks, failure markers, mesh size and timings', onclick: () => setDiagnostics(!diagnostics) }, 'Diagnostics');
const measuresButton = h('button', { type: 'button', class: 'narrow-only', 'aria-pressed': 'false' }, 'Measurements');
measuresButton.addEventListener('click', () => {
  const on = document.body.classList.toggle('show-measures');
  measuresButton.setAttribute('aria-pressed', on);
});
const item = (text, action) => h('button', { type: 'button', onclick: () => attempt(action) }, text);
const presetName = h('input', { type: 'text', 'aria-label': 'Name for the current setup', placeholder: 'Name this setup', maxlength: 60 });
const deleteItem = item('Delete selected preset', deletePreset);

$('tools').append(
  presetSelect,
  menu('Presets', [
    h('div', { class: 'menu-form' }, presetName, item('Save', savePreset)),
    deleteItem,
    h('hr'),
    item('Export preset file', () => download('smcs-preset.json', JSON.stringify(currentPreset('Exported preset')))),
    item('Load preset file…', () => fromFile((text) => applyPreset(JSON.parse(text)))),
  ]),
  h('span', { class: 'gap' }),
  undoButton,
  redoButton,
  h('button', { type: 'button', title: 'Back to the starting setup. Undo brings your setup back.', onclick: () => { stop(); replaceDesign(defaultDesign()); } }, 'Reset'),
  h('span', { class: 'gap' }),
  menu('File', [
    item('Export measurements, 21 poses (CSV)', async () => download('smcs-measurements.csv', await withProgress('Measuring', (p) => measurementsCSV(engine, p)), 'text/csv')),
    item('Export section outlines (CSV)', () => download('smcs-section.csv', sectionCSV(view.section.axis, view.section.offset, shownSections()), 'text/csv')),
    h('hr'),
    ...SIDES.map((name) => item(`Export snapshot of sample ${name}`, () => exportSnapshotOf(name))),
    item('Load snapshot…', () => fromFile(applySnapshot)),
    h('hr'),
    item('Export replayable comparison', async () => download('smcs-comparison.json', await withProgress('Building poses', (p) => comparisonJSON(engine, p)))),
    item('Load and replay comparison…', () => fromFile(applyComparison)),
    h('hr'),
    ...SIDES.map((name) => item(`Export sample ${name} mesh`, () => download(`smcs-sample-${name}.json`, fixtureJSON(engine.fixtureFor(store.design.samples[name]))))),
  ]),
  diagnosticsButton,
  measuresButton,
);

presetSelect.addEventListener('change', () => attempt(async () => {
  const chosen = allPresets().find((p) => p.id === presetSelect.value);
  if (chosen) await applyPreset(chosen.file ? { id: chosen.id, design: await loadReviewCase(chosen, engine) } : chosen);
}));

const allPresets = () => [...builtInPresets, ...reviewCases, ...savedPresets.read()];

function listPresets(selected = '') {
  const options = (list) => list.map((p) => h('option', { value: p.id }, p.name));
  const saved = savedPresets.read();
  presetSelect.replaceChildren(
    h('option', { value: '' }, 'Choose a preset'),
    h('optgroup', { label: 'Comparisons' }, options(builtInPresets)),
    reviewCases.length ? h('optgroup', { label: 'Review cases in A, plain block in B' }, options(reviewCases)) : '',
    saved.length ? h('optgroup', { label: 'Saved here' }, options(saved)) : '',
  );
  presetSelect.value = selected;
  deleteItem.disabled = !saved.some((p) => p.id === selected);
}

/** The design as a preset. Imported meshes travel with it, because the design only names them. */
function currentPreset(name) {
  const used = new Set(SIDES.map((side) => store.design.samples[side].shape));
  const fixtures = engine.importedFixtures().filter(([shape]) => used.has(shape)).map(([, fixture]) => JSON.parse(fixtureJSON(fixture)));
  return { schema: 'smcs.preset/1', id: `saved-${Date.now()}`, name, design: store.design, fixtures };
}

function savePreset() {
  const saved = savedPresets.read();
  const preset = currentPreset(presetName.value.trim() || `My preset ${saved.length + 1}`);
  if (!savedPresets.write([...saved, preset])) throw new Error('This browser does not allow saving here. Export a preset file instead.');
  presetName.value = '';
  markPreset(preset.id);
  say(`Saved as "${preset.name}".`);
}

function deletePreset() {
  savedPresets.write(savedPresets.read().filter((p) => p.id !== presetSelect.value));
  listPresets();
}

/** Setup without the scrubber position, to tell whether a chosen preset is still what is on screen. */
const setupKey = ({ motion, samples }) => JSON.stringify([motion.press, motion.compression, samples]);

function markPreset(id) {
  presetSetup = setupKey(store.design);
  listPresets(id);
}

function applyPreset(preset) {
  const design = readDesign(preset.design);
  for (const fixture of preset.fixtures ?? []) engine.importFixture(readFixture(fixture));
  stop();
  replaceDesign(design);
  markPreset(allPresets().some((p) => p.id === preset.id) ? preset.id : '');
}

function replaceDesign(design) {
  for (const name of SIDES) {
    if (!engine.fixtureFor(design.samples[name])) throw new Error(`The mesh "${design.samples[name].shape}" is not loaded.`);
  }
  store.commit((d) => Object.assign(d, structuredClone(design)));
}

function exportSnapshotOf(name) {
  if (engine.slots[name].pose?.stale) throw new Error(`Sample ${name} shows an earlier pose. Fix the request before exporting a snapshot.`);
  download(`smcs-snapshot-${name}.json`, snapshotJSON(engine.slots[name]));
}

async function applySnapshot(text) {
  const { motion, sample, result } = readSnapshot(text, engine);
  stop();
  store.commit((d) => {
    d.motion = motion;
    d.samples.A = sample;
  });
  await engine.whenIdle();
  const now = engine.slots.A.pose?.result.mesh.positions;
  const stored = result.mesh?.positions;
  // Browsers and Node round some functions differently in the last digit, so compare with a tolerance.
  const apart = now && now.length === stored?.length ? now.reduce((m, v, i) => Math.max(m, Math.abs(v - stored[i])), 0) : Infinity;
  const verdict = apart < 1e-9 ? 'The rebuilt shape matches the stored one.' : `The rebuilt shape differs from the stored one${Number.isFinite(apart) ? ` by up to ${apart.toExponential(1)} mm` : ''}.`;
  say(`Snapshot loaded into sample A with its press motion. ${verdict}`, 6000);
}

async function applyComparison(text) {
  const comparison = readComparison(text, engine);
  stop();
  replaceDesign(comparison.design);
  const { count, changed, largest } = await withProgress('Rebuilding poses', (p) => replayComparison(comparison, engine, p));
  const same = changed === 0 && largest < 1e-9;
  say(same ? `All ${count} stored poses were rebuilt with the same measurements.` : `${count} poses rebuilt. ${changed} changed status; largest relative difference ${largest.toExponential(1)}.`);
  play();
}

async function importSample(name) {
  await fromFile((text) => {
    const shape = engine.importFixture(readFixture(text));
    store.commit((d) => Object.assign(d.samples[name], { shape, level: 0 }));
  });
}

async function fromFile(apply) {
  const file = await pickFile();
  if (file) await apply(file.text);
}

/** Run an action and show why it could not be done, in place of a silent failure. */
async function attempt(action) {
  try {
    await action();
  } catch (error) {
    say(error.message, 6000);
  }
}

let messageTimer = 0;
function say(text, ms = 4000) {
  $('message').textContent = text;
  $('message').classList.add('on');
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => $('message').classList.remove('on'), ms);
}

const withProgress = (label, job) => job((part) => say(`${label}: ${Math.round(part * 100)}%`));

function setDiagnostics(on) {
  diagnostics = on;
  diagnosticsButton.setAttribute('aria-pressed', on);
  $('diagnostics').hidden = !on;
  refresh();
}

// ---- View toolbar ----

const layoutControl = segmented({
  label: 'Samples shown', value: view.layout,
  options: [{ value: 'both', label: 'A + B' }, { value: 'A', label: 'A' }, { value: 'B', label: 'B' }],
  onChange: (layout) => { view.layout = layout; layoutControl.set(layout); viewport.setLayout(layout); refresh(); },
});
const cameraControl = segmented({
  label: 'Camera', value: 'perspective',
  options: [
    { value: 'perspective', label: '3D', title: 'Perspective view' },
    { value: 'top', label: 'Top', title: 'Orthographic view from above' },
    { value: 'front', label: 'Front', title: 'Orthographic view from the front (−Y)' },
    { value: 'side', label: 'Side', title: 'Orthographic view from the right (+X)' },
  ],
  onChange: (name) => { viewport.setView(name); cameraControl.set(name); },
});
const surfaceControl = segmented({
  label: 'Surface', value: view.surface,
  options: [
    { value: 'matte', label: 'Matte', title: 'Plain blue surface' },
    { value: 'displacement', label: 'Displacement', title: 'How far each point moved from rest, in mm' },
    { value: 'strain', label: 'Strain', title: 'Geometric strain estimate: local change of surface area, in %' },
    { value: 'wire', label: 'Wire', title: 'Mesh edges' },
  ],
  onChange: (surface) => { view.surface = surface; surfaceControl.set(surface); refresh(); },
});

const swatch = (colour, { width = 2, casing } = {}) => s('svg', { width: 22, height: 10, 'aria-hidden': 'true' },
  casing && s('line', { x1: 1, x2: 21, y1: 5, y2: 5, stroke: casing, 'stroke-width': width + 2.4 }),
  s('line', { x1: 1, x2: 21, y1: 5, y2: 5, stroke: colour, 'stroke-width': width }));
const dotSwatch = () => s('svg', { width: 22, height: 10, 'aria-hidden': 'true' }, s('circle', { cx: 11, cy: 5, r: 3, fill: '#14202e' }));
const trailSwatch = () => s('svg', { width: 22, height: 10, 'aria-hidden': 'true' }, s('line', { x1: 1, x2: 18, y1: 5, y2: 5, stroke: '#14202e', 'stroke-width': 1.6 }), s('circle', { cx: 18, cy: 5, r: 3, fill: '#14202e' }));
const toggles = [
  ['outline', 'Current outline', swatch('#14202e', { width: 1.4 })],
  ['restOutline', 'Rest outline', swatch('#8b96a2', { width: 1.6 })],
  ['dots', 'Permanent dots', dotSwatch()],
  ['rings', 'Marked sections ¼ ½ ¾', swatch('#14202e', { width: 1.8 })],
  ['contact', 'Contact patches', swatch('#ffffff', { casing: '#14202e' })],
  ['section', 'Section plane', swatch('#0f6b66', { width: 3 })],
  ['press', 'Press', swatch('#343b44', { width: 6 })],
  ['stops', 'Side stops', swatch('#a5803a', { width: 6 })],
  ['trails', 'Path of each dot from rest', trailSwatch()],
].map(([key, text, mark]) => h('label', {}, h('input', { type: 'checkbox', checked: view.show[key], onchange: (e) => { view.show[key] = e.target.checked; refresh(); } }), text, mark));

$('viewbar').append(
  layoutControl.root,
  cameraControl.root,
  h('button', { type: 'button', title: 'Frame both samples (F in the 3D view)', onclick: () => viewport.fit() }, 'Fit'),
  surfaceControl.root,
  menu('Show', toggles, { stayOpen: true }),
);

// ---- Load and release ----

const playButton = h('button', { type: 'button', onclick: () => (playing ? stop() : play()) }, 'Play');
const scrubber = h('input', { type: 'range', min: 0, max: 2, step: 0.01, 'aria-label': 'Load and release' });
const phaseText = h('output');
scrubber.addEventListener('input', () => { stop(); store.drag((d) => { d.motion.phase = Number(scrubber.value); }); });
scrubber.addEventListener('change', () => store.endDrag());
$('scrub').append(playButton, h('div', { class: 'track' }, scrubber, h('div', { class: 'track-marks', 'aria-hidden': 'true' }, h('span', {}, 'Rest'), h('span', {}, 'Full load'), h('span', {}, 'Released'))), phaseText);

function describePhase(phase) {
  if (phase === 0) return 'At rest';
  if (phase === 2) return 'Released';
  return phase <= 1 ? `Pressing, ${formatNumber(phase * 100, 0)}%` : `Lifting, ${formatNumber((2 - phase) * 100, 0)}%`;
}

function play() {
  const start = store.design.motion.phase >= 2 ? 0 : store.design.motion.phase;
  playing = { start, since: performance.now() };
  playButton.textContent = 'Pause';
  const step = () => {
    if (!playing) return;
    const phase = Math.min(2, playing.start + ((performance.now() - playing.since) / 1000) * (2 / CYCLE_SECONDS));
    store.drag((d) => { d.motion.phase = Number(phase.toFixed(4)); });
    if (phase >= 2) stop();
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function stop() {
  if (!playing) return;
  playing = null;
  playButton.textContent = 'Play';
  store.endDrag();
}

// ---- Section and plots ----

const sectionAxis = segmented({
  label: 'Section direction', value: view.section.axis,
  options: [{ value: 'x', label: 'At X', title: 'Cut across the sample at a fixed length position' }, { value: 'y', label: 'At Y', title: 'Cut along the sample at a fixed width position' }],
  onChange: (axis) => setSection({ axis, offset: 0 }),
});
const sectionSlider = h('input', { type: 'range', step: 0.5, 'aria-label': 'Section position, mm' });
const sectionValue = h('output');
sectionSlider.addEventListener('input', () => setSection({ offset: Number(sectionSlider.value) }));
const cutawayBox = h('input', { type: 'checkbox', onchange: (event) => { view.cutaway = event.target.checked; refresh(); } });
$('section-head').className = 'plot-head';
$('section-head').append(h('strong', {}, 'Section'), sectionAxis.root, sectionSlider, sectionValue, h('label', { title: 'Hide the material in front of the section plane and show the cut face' }, cutawayBox, 'Cutaway'));

const keys = h('div', { class: 'keys' });
$('bulge-head').className = 'plot-head';
$('bulge-head').append(h('strong', { title: 'How far each side has moved outward from its rest position, in mm' }, 'Side bulge, mm'), keys);
const sectionPlot = new SectionPlot($('section-plot'));
const bulges = [['left', 'Left −X', 'Y'], ['right', 'Right +X', 'Y'], ['front', 'Front −Y', 'X'], ['back', 'Back +Y', 'X']].map(([side, title, along]) => {
  const plot = h('div', { class: 'plot' });
  $('bulge-plots').append(h('div', { class: 'bulge' }, h('p', {}, title, h('span', { class: 'unit' }, ` along ${along}`)), plot));
  return { side, plot: new BulgePlot(plot, title, along) };
});

function sectionLimits() {
  const axis = view.section.axis === 'x' ? 0 : 1;
  const reach = Math.max(...SIDES.map((name) => viewport.views[name].restBounds?.max[axis] ?? 40)) + 10;
  return [-reach, reach];
}

function setSection(change) {
  Object.assign(view.section, change);
  const [low, high] = sectionLimits();
  view.section.offset = Math.min(high, Math.max(low, Math.round(view.section.offset * 2) / 2));
  sectionAxis.set(view.section.axis);
  refresh();
}

const visible = () => viewport.visibleSamples.filter((name) => engine.slots[name].pose);
const shownSections = () => visible().map((name) => ({ name, ...sections[name] }));

// ---- Everything that follows a new pose or view option ----

function refresh() {
  updateRange();
  sections = {};
  for (const name of SIDES) {
    const { pose } = engine.slots[name];
    viewport.views[name].scene.visible = Boolean(pose);
    if (!pose) continue;
    const { mesh } = pose.result;
    const cut = (positions) => sectionLoops(positions, mesh.indices, view.section.axis, view.section.offset).map((loop) => loop.points);
    sections[name] = { rest: cut(mesh.restPositions), current: cut(mesh.positions) };
    viewport.views[name].update({ ...pose, witnesses: diagnostics ? witnessSegments(engine.slots[name]) : null }, view, sections[name].current);
  }
  if (!viewport.fitted && SIDES.some((name) => engine.slots[name].pose)) viewport.fit();
  viewport.invalidate();

  const [low, high] = sectionLimits();
  Object.assign(sectionSlider, { min: low, max: high, value: view.section.offset });
  sectionSlider.style.setProperty('--fill', '0%');
  sectionValue.textContent = `${formatNumber(view.section.offset, 1)} mm`;
  sectionPlot.update(view.section.axis, shownSections());
  const profile = (name, side) => engine.slots[name].pose.result.bulge[side].profile;
  const range = bulgeRange(visible().flatMap((name) => bulges.map(({ side }) => profile(name, side))));
  for (const { side, plot } of bulges) plot.update(visible().map((name) => ({ name, ...profile(name, side) })), range);
  keys.replaceChildren(
    ...viewport.visibleSamples.map((name) => h('span', { title: `Sample ${name}` }, lineKey(name), name)),
    h('span', {}, swatch('#7c8996', { width: 1.2 }), 'Rest'),
  );

  renderCells();
  renderLegend();
  renderMeasurements($('measures'), engine.slots);
  if (diagnostics) renderDiagnostics($('diagnostics-body'), engine.slots, { drawMs, verifiedOn: engine.verifier.place });
  const travel = engine.slots.A.attempt?.pose?.travelMm;
  $('travel').textContent = travel === undefined ? '' : `travel ${formatNumber(travel, 2)} mm`;
}

function updateRange() {
  if (view.holdScale || (view.surface !== 'displacement' && view.surface !== 'strain')) return;
  const poses = SIDES.map((name) => engine.slots[name].pose).filter(Boolean);
  const largest = (read) => poses.reduce((top, { result }) => read(result.fields).reduce((m, v) => Math.max(m, Math.abs(v)), top), 0);
  if (view.surface === 'displacement') view.range = [0, niceCeil(largest((f) => f.displacementMagnitude))];
  else {
    const top = niceCeil(largest((f) => f.arealStrain));
    view.range = [-top, top];
  }
}

function renderCells() {
  $('labels').replaceChildren(...viewport.visibleSamples.map((name) => {
    const slot = engine.slots[name];
    const status = statusOf(slot);
    const failed = !['verified', 'unverified'].includes(status);
    return h('div', { class: `cell${slot.pose?.stale ? ' stale' : ''}` },
      h('div', { class: 'cell-head' }, h('b', {}, name), h('span', {}, slot.pose?.fixture.name ?? ''), statusChip(status)),
      failed && h('div', { class: 'notice' },
        h('strong', {}, slot.pose ? 'Showing the last valid pose' : 'No valid pose yet'),
        ...failureText(slot).map((line) => h('p', {}, line))));
  }));
}

const holdBox = h('input', { type: 'checkbox', onchange: (event) => { view.holdScale = event.target.checked; refresh(); } });

function renderLegend() {
  const strain = view.surface === 'strain';
  const on = strain || view.surface === 'displacement';
  $('legend').hidden = !on;
  if (!on) return;
  const [low, high] = view.range;
  const factor = strain ? 100 : 1;
  const values = strain ? [low, low / 2, 0, high / 2, high] : [0, high / 4, high / 2, (3 * high) / 4, high];
  const digits = [0, 1, 2, 3].find((n) => values.every((v) => Math.abs(v * factor - Number((v * factor).toFixed(n))) < 1e-9)) ?? 3;
  $('legend').replaceChildren(
    h('div', { class: 'legend-title' }, h('strong', {}, strain ? 'Geometric strain estimate, %' : 'Displacement from rest, mm'), h('label', { title: 'Keep these colours while you change settings' }, holdBox, 'Hold')),
    h('div', { class: 'ramp', style: `background:${cssGradient(view.surface)}` }, strain && h('i')),
    h('div', { class: 'ramp-ticks' }, values.map((v) => h('span', {}, `${strain && v > 0 ? '+' : ''}${formatNumber(v * factor, digits)}`))),
    strain ? h('div', { class: 'unit' }, 'Surface area: smaller below 0, larger above') : '',
  );
}

function drawTriad(camera) {
  const inverse = camera.quaternion.clone().invert();
  $('triad').replaceChildren(...['X', 'Y', 'Z'].flatMap((name, i) => {
    const axis = camera.position.clone().set(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(inverse);
    const [x, y] = [axis.x, -axis.y];
    return [s('line', { x1: 32, y1: 32, x2: 32 + 19 * x, y2: 32 + 19 * y }), s('text', { x: 32 + 26 * x, y: 32 + 26 * y }, Math.hypot(x, y) < 0.15 ? '' : name)];
  }));
}

// ---- Start ----

const syncMotion = buildMotionControls($('motion'), store);
const sampleControls = buildSampleControls($('sample'), store, { onImport: (name) => attempt(() => importSample(name)), importedFixtures: () => engine.importedFixtures() });

function onDesign(design) {
  syncMotion(design);
  sampleControls.sync(design);
  scrubber.value = design.motion.phase;
  scrubber.style.setProperty('--fill', `${design.motion.phase * 50}%`);
  scrubber.setAttribute('aria-valuetext', describePhase(design.motion.phase));
  phaseText.textContent = describePhase(design.motion.phase);
  if (presetSelect.value && setupKey(design) !== presetSetup) listPresets();
  undoButton.disabled = !store.canUndo;
  redoButton.disabled = !store.canRedo;
  engine.setDesign(design);
}

document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z' || event.target.matches('input[type="number"]')) return;
  event.preventDefault();
  stop();
  if (event.shiftKey) store.redo();
  else store.undo();
});

store.subscribe(onDesign);
markPreset(builtInPresets[0].id);
onDesign(store.design);
attempt(async () => {
  reviewCases = await listReviewCases();
  listPresets(presetSelect.value);
});

/** Hook for automated checks. It goes through the same paths as the interface. */
window.__studio = {
  design: () => structuredClone(store.design),
  change: (edit) => store.commit(edit),
  slot: (name) => engine.slots[name],
  status: (name) => statusOf(engine.slots[name]),
  positions: (name) => viewport.views[name].displayedPositions(),
  camera: () => viewport.cameraState(),
  scene: (name) => viewport.views[name],
  handleOnScreen: (name) => viewport.sectionHandleOnScreen(name),
  framesDrawn: () => framesDrawn,
  view: () => structuredClone(view),
  setSection,
  idle: () => engine.whenIdle(),
  render: () => viewport.render(),
  timings: () => ({ drawMs, ...Object.fromEntries(SIDES.map((n) => [n, { buildMs: engine.slots[n].buildMs, verifyMs: engine.slots[n].verifyMs }])) }),
};
