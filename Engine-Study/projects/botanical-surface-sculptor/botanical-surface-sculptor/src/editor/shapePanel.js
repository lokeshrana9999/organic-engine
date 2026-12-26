// "Leaf shape" tab: form sliders. Left and right halves are separate controls.
import { PARAMETER_RANGES } from '../core/index.js';
import { el, slider } from './controls.js';
import { formWord } from './words.js';

const PERCENT = 100;
// Comfortable slider spans; the number fields accept the core's full range.
const BLADE = [
  ['Size', [
    ['length', 'mm', 40, 160, 1, 1, 'Base to tip, along the midrib'],
    ['widthLeft', 'mm', 5, 60, 0.5, 1, null],
    ['widthRight', 'mm', 5, 60, 0.5, 1, null],
  ]],
  ['Outline', [
    ['fullnessLeft', '%', -100, 100, 1, PERCENT, null],
    ['fullnessRight', '%', -100, 100, 1, PERCENT, 'Fuller fills out the shoulders. The widest point keeps its width.'],
  ]],
  ['Form', [
    ['cupping', '°', -60, 60, 1, 1, 'Positive lifts the margins'],
    ['tipCurl', '°', -180, 180, 1, 1, 'Positive turns the tip up'],
    ['waviness', 'mm', 0, 6, 0.1, 1, null],
    ['wavinessCount', '', 0, 8, 0.5, 1, null],
    ['arch', '°', -60, 60, 1, 1, null],
    ['bend', '°', -45, 45, 1, 1, null],
  ]],
];
const PATCH = [['Test patch', [
  ['length', 'mm', 10, 100, 1, 1, null],
  ['widthLeft', 'mm', 2, 40, 0.5, 1, null],
  ['widthRight', 'mm', 2, 40, 0.5, 1, null],
  ['bendAngle', '°', -180, 180, 1, 1, 'Bends the patch into a cylinder without stretching it'],
  ['bendDirection', '°', -90, 90, 1, 1, null],
]]];

export function shapePanel(app) {
  const node = el('div.panel-body', { id: 'tab-shape', role: 'tabpanel', 'aria-labelledby': 'tab-shape-button' });
  let rows = {};
  const valueOf = (key) => app.request.form?.[key] ?? app.fixture.form[key];
  const build = () => {
    rows = {};
    node.replaceChildren();
    for (const [title, items] of app.fixture.kind === 'patch' ? PATCH : BLADE) {
      const group = el('section.group', {}, el('h3', { text: title }));
      for (const [key, unit, min, max, step, scale, hint] of items) {
        const range = PARAMETER_RANGES[app.fixture.kind === 'patch' ? 'patch' : 'form'][key];
        const row = slider({
          label: formWord(key), name: key, unit, step, scale, hint, value: valueOf(key) ?? 0, measured: true,
          min: Math.max(min, range.min * scale), max: Math.min(max, range.max * scale),
          onLive: (v) => app.live((r) => { r.form = { ...r.form, [key]: v }; }),
          onCommit: (v) => app.commit(formWord(key), (r) => { r.form = { ...r.form, [key]: v }; }),
        });
        rows[key] = row;
        group.append(row);
      }
      node.append(group);
    }
  };
  const sync = () => { for (const [k, row] of Object.entries(rows)) row.set(valueOf(k)); };
  const measure = () => { const m = app.attempt?.metrics ?? {}; for (const [k, row] of Object.entries(rows)) row.setMeasured(app.attempt?.ok ? scaled(k, m[k]) : null); };
  const scaled = (k, metric) => (metric && k.startsWith('fullness') ? { ...metric, achieved: metric.achieved * PERCENT } : metric);
  build();
  app.on('fixture', () => { build(); });
  app.on('request', sync);
  app.on('result', measure);
  return node;
}
