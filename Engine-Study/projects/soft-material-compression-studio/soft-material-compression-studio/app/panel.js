// Right panel: requested and achieved values, solver status and diagnostics.
import { h, formatNumber } from './dom.js';
import { SIDES } from './engine.js';
import { lineKey } from './plots.js';
import { CHECKS, STATUS, statusOf } from './wording.js';

export function statusChip(id) {
  const { label, title } = STATUS[id];
  return h('span', { class: `chip ${id}`, title }, h('i', { 'aria-hidden': 'true' }), label);
}

// [name, unit, digits, requested value from the latest request, achieved value from the drawn pose, explanation]
const ROWS = [
  ['Press travel', 'mm', 2, (r) => r.pose?.travelMm, (r) => r.pose.travelMm, 'How far the press moved down. It is the same for both samples.'],
  ['Press tilt', '°', 1, (r) => r.requested?.tiltDeg, (r) => r.achieved.tiltDeg, 'The press turns while it travels, so the full tilt is reached at full load.'],
  ['Height at press', 'mm', 2, (r) => r.requested?.heightMm, (r) => r.achieved.heightMm, 'Height of the sample at the press centre.'],
  ['Volume', 'mm³', 0, (r) => r.requested?.volumeMm3, (r) => r.achieved.volumeMm3, 'Signed volume of the triangle mesh.'],
  ['Volume ratio', '×', 4, (r) => r.requested?.volumeRatio, (r) => r.achieved.volumeRatio, 'Volume now divided by volume at rest.'],
  ['Length factor X', '×', 3, null, (r) => r.achieved.expansionX, 'Overall length now divided by length at rest.'],
  ['Width factor Y', '×', 3, null, (r) => r.achieved.expansionY, 'Overall width now divided by width at rest.'],
  ['Max displacement', 'mm', 2, null, (r) => r.achieved.maxDisplacementMm, 'Largest distance any surface point moved from rest.'],
  ['Min thickness', 'mm', 2, (r) => r.request.minThickness, (r) => r.achieved.minThicknessMm, 'Thinnest place. The requested value is the least allowed.'],
  ...[['left', 'left −X'], ['right', 'right +X'], ['front', 'front −Y'], ['back', 'back +Y']].map(([side, text]) => [
    `Bulge ${text}`, 'mm', 2, null, (r) => r.bulge[side].max,
    'Largest outward movement of the surface that faces this side at rest. It can exceed a stop gap slightly, because part of that surface starts a little further from the stop.',
  ]),
];

export function renderMeasurements(host, slots) {
  const cell = (value, digits) => h('td', {}, formatNumber(value, digits));
  const table = h('table', { class: 'measures' },
    h('colgroup', {}, ...Array.from({ length: 5 }, () => h('col'))),
    h('thead', {},
      h('tr', {}, h('th', { rowspan: 2, scope: 'col' }, 'Quantity'), ...SIDES.map((name) => h('th', { colspan: 2, scope: 'colgroup', class: 'group' }, h('span', { class: 'group-name' }, name, lineKey(name))))),
      h('tr', {}, ...SIDES.flatMap(() => [h('th', { scope: 'col', title: 'What was asked for' }, 'Requested'), h('th', { scope: 'col', title: 'What the drawn mesh measures' }, 'Achieved')]))),
    h('tbody', {}, ...ROWS.map(([text, unit, digits, requested, achieved, title]) =>
      h('tr', {},
        h('th', { scope: 'row', title }, text, ' ', h('span', { class: 'unit' }, unit)),
        ...SIDES.flatMap((name) => {
          const { attempt, pose } = slots[name];
          return [cell(requested && attempt ? requested(attempt) : undefined, digits), cell(pose ? achieved(pose.result) : undefined, digits)];
        })))));
  const states = SIDES.map((name) => h('div', { class: 'state' },
    h('strong', {}, `Sample ${name}`),
    statusChip(statusOf(slots[name])),
    slots[name].pose?.stale && h('p', {}, 'Achieved values are from the last valid pose.')));
  host.replaceChildren(h('div', { class: 'states' }, ...states), table);
}

const time = (ms) => (ms === null ? 'not measured' : `${formatNumber(ms, 1)} ms`);
const CHECK_TEXT = { pass: 'Pass', fail: 'Fail', skipped: 'Skipped' };

export function renderDiagnostics(host, slots, { drawMs, verifiedOn }) {
  const open = new Set([...host.querySelectorAll('details[open]')].map((d) => d.dataset.name));
  host.replaceChildren(...SIDES.map((name) => {
    const slot = slots[name];
    const checks = slot.attempt?.checks ?? [];
    const failed = checks.filter((c) => c.status === 'fail').length;
    const mesh = slot.pose?.result.mesh;
    const passed = checks.filter((c) => c.status === 'pass').length;
    return h('details', { 'data-name': name, open: open.has(name) || failed > 0 },
      h('summary', {}, h('strong', {}, `Sample ${name}`), h('span', {}, checks.length ? `${passed} of ${checks.length} checks passed${failed ? `, ${failed} failed` : ''}` : 'ruled out before a shape was built')),
      h('dl', {},
        h('dt', {}, 'Mesh'), h('dd', {}, mesh ? `${formatNumber(mesh.positions.length / 3, 0)} points, ${formatNumber(mesh.indices.length / 3, 0)} triangles` : '–'),
        h('dt', {}, 'Build, quick checks'), h('dd', {}, time(slot.buildMs)),
        h('dt', {}, `Build, full checks (${verifiedOn})`), h('dd', {}, time(slot.verifyMs))),
      checks.length > 0 && h('table', { class: 'checks' }, h('thead', {}, h('tr', {}, ...['Check', 'Result', 'Observed', 'Limit'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, ...checks.map((check) => h('tr', { class: check.status },
          h('th', { scope: 'row', title: CHECKS[check.id]?.[1] }, CHECKS[check.id]?.[0] ?? check.id),
          h('td', {}, CHECK_TEXT[check.status]),
          h('td', {}, compact(check.observed, check.unit)),
          h('td', {}, compact(check.limit, check.unit)))))));
  }), h('dl', { class: 'draw-times' },
    h('dt', {}, 'Draw, processor time'), h('dd', {}, time(drawMs)),
    h('dt', {}, 'Time to screen'), h('dd', {}, 'not available')));
}

function compact(value, unit = '') {
  if (typeof value !== 'number') return value === null || value === undefined ? '–' : String(value);
  const text = value !== 0 && (Math.abs(value) < 1e-3 || Math.abs(value) >= 1e6) ? value.toExponential(1) : String(Number(value.toPrecision(4)));
  return `${text} ${unit === 'volume ratio' ? '×' : unit}`.trim();
}
