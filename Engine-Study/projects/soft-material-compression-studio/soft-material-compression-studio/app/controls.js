// Left panel: the shared press motion and the options of sample A or B.
import { h, segmented } from './dom.js';
import { PRESS_TYPES } from './state.js';
import { lineKey } from './plots.js';

const TERMS = {
  compression: 'Press travel as a share of the initial height of sample A, measured at the press centre. Sample B gets the same travel in mm.',
  tilt: 'Angle about the width axis. Positive lowers the right (+X) side.',
  x: 'Press centre along the length of the sample.',
  y: 'Press centre along the width of the sample.',
  width: 'Size of the contact face along the length; for the pad, its diameter.',
  softness: 'Radius of the rounded press edge.',
  spread: 'Where displaced material prefers to go: towards the length (−1) or the width (+1).',
  base: 'Pinned: the bottom keeps its place. Slide: the bottom may move across the support.',
  volume: 'Keep: the volume stays as at rest. Change: the volume moves towards the target you set.',
  target: 'Volume at full load divided by the volume at rest.',
  recovery: 'Full: the sample returns to its rest shape. Partial: part of the change stays after release.',
  set: 'Share of the press stroke that remains in the shape after release.',
  thickness: 'Least material that must stay between the press and the support. A deeper press is refused with the limit.',
  refinement: 'Finer meshes sample the same shape with twice as many points per step.',
  model: 'Local: material moves around the press. Uniform: the whole block is lowered evenly and widens by one factor, to check the measurements.',
  stop: 'A vertical wall beside the sample. The gap is measured from the rest shape.',
};

const label = (text, term, props = {}) => h('span', { class: 'label', title: term && TERMS[term], ...props }, text);

/** Slider with a number field. The field accepts any number; out-of-range input is reported, not adjusted. */
function slider({ text, term, min, max, step, unit, get, set, store }) {
  const id = `c-${text.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  const change = (value) => store.drag((d) => set(d, value));
  const range = h('input', { type: 'range', min, max, step, id, title: TERMS[term] });
  const field = h('input', { type: 'number', step, class: 'number', 'aria-label': `${text}, ${unit}` });
  range.addEventListener('input', () => change(Number(range.value)));
  range.addEventListener('change', () => store.endDrag());
  field.addEventListener('change', () => {
    if (field.value !== '' && Number.isFinite(field.valueAsNumber)) {
      change(field.valueAsNumber);
      store.endDrag();
    }
    root.sync(store.design);
  });
  const root = h('div', { class: 'row' }, h('label', { class: 'label', for: id, title: TERMS[term] }, text), range, h('span', { class: 'value' }, field, h('span', { class: 'unit' }, unit)));
  root.sync = (design, limits = { min, max }) => {
    const value = get(design);
    range.min = limits.min;
    range.max = limits.max;
    range.value = value;
    range.style.setProperty('--fill', `${(100 * (Math.min(limits.max, Math.max(limits.min, value)) - limits.min)) / (limits.max - limits.min)}%`);
    range.setAttribute('aria-valuetext', `${value} ${unit}`);
    if (document.activeElement !== field || Number(field.value) !== value) field.value = Number(value.toFixed(3));
    field.classList.toggle('out', value < limits.min || value > limits.max);
  };
  root.enable = (on) => {
    range.disabled = field.disabled = !on;
    root.classList.toggle('off', !on);
  };
  return root;
}

function choice({ text, term, options, get, set, store }) {
  const control = segmented({ label: text, options, onChange: (value) => store.commit((d) => set(d, value)) });
  const root = h('div', { class: 'row' }, label(text, term), control.root);
  root.sync = (design) => control.set(get(design));
  root.enable = (on) => {
    for (const button of control.buttons) button.disabled = !on;
    root.classList.toggle('off', !on);
  };
  return root;
}

export function buildMotionControls(host, store) {
  const press = (key) => ({ get: (d) => d.motion.press[key], set: (d, v) => { d.motion.press[key] = v; }, store });
  const type = choice({
    text: 'Press',
    options: [
      { value: 'broad', label: 'Plate', title: 'Broad flat plate' },
      { value: 'bar', label: 'Bar', title: 'Narrow rounded bar across the width' },
      { value: 'pad', label: 'Pad', title: 'Circular pad, placed off centre' },
    ],
    get: (d) => d.motion.press.type,
    set: (d, value) => {
      const { width, softness, x = 0, y = 0 } = PRESS_TYPES[value];
      Object.assign(d.motion.press, { type: value, width: width.initial, softness, x, y });
    },
    store,
  });
  const compression = slider({
    text: 'Compression', term: 'compression', min: 0, max: 50, step: 0.5, unit: '%',
    get: (d) => Number((d.motion.compression * 100).toFixed(6)), set: (d, v) => { d.motion.compression = Number((v / 100).toFixed(8)); }, store,
  });
  const width = slider({ text: 'Contact width', term: 'width', min: 60, max: 140, step: 1, unit: 'mm', ...press('width') });
  const rows = [
    type,
    compression,
    slider({ text: 'Tilt', term: 'tilt', min: -15, max: 15, step: 0.5, unit: '°', ...press('tiltDeg') }),
    slider({ text: 'Position X', term: 'x', min: -40, max: 40, step: 0.5, unit: 'mm', ...press('x') }),
    slider({ text: 'Position Y', term: 'y', min: -25, max: 25, step: 0.5, unit: 'mm', ...press('y') }),
    width,
    slider({ text: 'Edge softness', term: 'softness', min: 1, max: 12, step: 0.5, unit: 'mm', ...press('softness') }),
  ];
  host.append(...rows);
  return (design) => {
    for (const row of rows) row.sync(design, row === width ? PRESS_TYPES[design.motion.press.type].width : undefined);
  };
}

/** Options for one sample. onImport is asked to load a fixture file; importedFixtures() lists loaded ones. */
export function buildSampleControls(host, store, { onImport, importedFixtures }) {
  let active = 'A';
  const own = (d) => d.samples[active];
  const field = (key) => ({ get: (d) => own(d)[key], set: (d, v) => { own(d)[key] = v; }, store });

  const tabs = segmented({
    label: 'Sample to edit',
    options: ['A', 'B'].map((name) => ({ value: name, label: h('span', { class: 'tab-name' }, `Sample ${name}`, lineKey(name)) })),
    onChange: (name) => {
      active = name;
      sync(store.design);
    },
  });
  tabs.root.classList.add('wide');

  const shape = h('select', { id: 'c-shape' });
  shape.addEventListener('change', () => {
    if (shape.value === 'import') {
      shape.value = own(store.design).shape;
      onImport(active);
    } else store.commit((d) => Object.assign(own(d), { shape: shape.value, level: shape.value.startsWith('import:') ? 0 : own(d).level }));
  });
  const shapeRow = h('div', { class: 'row' }, h('label', { class: 'label', for: 'c-shape' }, 'Shape'), shape);

  const refinement = choice({
    text: 'Mesh', term: 'refinement', options: [
      { value: '0', label: 'Base', title: TERMS.refinement },
      { value: '1', label: '2× finer', title: TERMS.refinement },
    ],
    get: (d) => String(own(d).level), set: (d, v) => { own(d).level = Number(v); }, store,
  });
  const model = choice({
    text: 'Response', term: 'model', options: [
      { value: 'localized', label: 'Local', title: TERMS.model },
      { value: 'calibration', label: 'Uniform', title: TERMS.model },
    ],
    ...field('model'),
    // The uniform check only exists on a free, sliding block, so switching to it sets those options too.
    set: (d, v) => {
      const sample = own(d);
      sample.model = v;
      if (v !== 'calibration') return;
      sample.base = 'slide';
      sample.spread = 0;
      for (const stop of Object.values(sample.stops)) stop.enabled = false;
    },
  });
  const base = choice({
    text: 'Base', term: 'base', options: [{ value: 'pinned', label: 'Pinned' }, { value: 'slide', label: 'Slide' }], ...field('base'),
  });
  const spread = slider({ text: 'Spread X–Y', term: 'spread', min: -1, max: 1, step: 0.05, unit: '', ...field('spread') });
  const volume = choice({
    text: 'Volume', term: 'volume', options: [{ value: 'preserve', label: 'Keep' }, { value: 'compressible', label: 'Change' }],
    get: (d) => own(d).volume.mode,
    set: (d, mode) => { own(d).volume = { mode, targetRatio: mode === 'preserve' ? 1 : 0.9 }; },
    store,
  });
  const target = slider({
    text: 'Target ratio', term: 'target', min: 0.5, max: 1.2, step: 0.01, unit: '×',
    get: (d) => own(d).volume.targetRatio, set: (d, v) => { own(d).volume.targetRatio = v; }, store,
  });
  const recovery = choice({
    text: 'Recovery', term: 'recovery', options: [{ value: 'reversible', label: 'Full' }, { value: 'residual', label: 'Partial' }],
    get: (d) => own(d).recovery.mode,
    set: (d, mode) => { own(d).recovery = { mode, set: mode === 'reversible' ? 0 : 0.15 }; },
    store,
  });
  const set = slider({
    text: 'Remaining', term: 'set', min: 0, max: 0.3, step: 0.01, unit: '×',
    get: (d) => own(d).recovery.set, set: (d, v) => { own(d).recovery.set = v; }, store,
  });

  const thickness = slider({ text: 'Min thickness', term: 'thickness', min: 0.5, max: 20, step: 0.5, unit: 'mm', ...field('minThickness') });

  const stops = [['left', 'Left −X'], ['right', 'Right +X'], ['front', 'Front −Y'], ['back', 'Back +Y']].map(([side, text]) => {
    const row = slider({
      text: `${text} stop gap`, term: 'stop', min: 0, max: 40, step: 0.5, unit: 'mm',
      get: (d) => own(d).stops[side].gap, set: (d, v) => { own(d).stops[side].gap = v; }, store,
    });
    const box = h('input', { type: 'checkbox', id: `c-stop-${side}` });
    box.addEventListener('change', () => store.commit((d) => { own(d).stops[side].enabled = box.checked; }));
    row.firstChild.replaceWith(h('label', { class: 'label check', for: box.id, title: TERMS.stop }, box, text));
    row.querySelector('input[type=range]').setAttribute('aria-label', `${text} stop gap`);
    const syncGap = row.sync;
    row.sync = (design) => {
      syncGap(design);
      box.checked = own(design).stops[side].enabled;
      box.disabled = own(design).model === 'calibration';
      row.enable(box.checked);
    };
    return row;
  });

  const match = h('button', {
    type: 'button',
    class: 'quiet',
    onclick: () => store.commit((d) => { d.samples[active] = structuredClone(d.samples[active === 'A' ? 'B' : 'A']); }),
  });
  const rows = [refinement, model, base, spread, ...stops, volume, target, recovery, set, thickness];
  const stopTitle = h('h3', {}, label('Side stops', 'stop'), h('span', { class: 'unit' }, 'gap at rest'));
  host.append(tabs.root, shapeRow, refinement, model, base, spread, stopTitle, ...stops, h('h3', {}, 'Volume, recovery, thickness'), volume, target, recovery, set, thickness, match);

  function sync(design) {
    const sample = own(design);
    tabs.set(active);
    shape.replaceChildren(
      h('option', { value: 'rounded-block' }, 'Rounded block'),
      h('option', { value: 'pear' }, 'Pear'),
      h('option', { value: 'rectangular-block' }, 'Calibration block'),
      ...importedFixtures().map(([value, fixture]) => h('option', { value }, `Imported: ${fixture.name}`)),
      h('option', { value: 'import' }, 'Import sample file…'),
    );
    shape.value = sample.shape;
    for (const row of rows) row.sync(design);
    const uniform = sample.model === 'calibration';
    refinement.enable(!sample.shape.startsWith('import:'));
    base.enable(!uniform);
    spread.enable(!uniform);
    target.hidden = sample.volume.mode === 'preserve';
    set.hidden = sample.recovery.mode === 'reversible';
    match.textContent = `Copy all options from sample ${active === 'A' ? 'B' : 'A'}`;
  }
  return { sync, show: (name) => { active = name; sync(store.design); } };
}
