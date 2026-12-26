// Three routes at one length and perimeter, drawn at one scale, with the lock that blocks a failing one.
import { boxCorners, compareOptions } from '../core/index.js';
import { OPTIONS } from './steps.js';
import { button, fmt, h, sv } from './dom.js';
import { PLANES, beamPath, boundsOf, drawDuct, fitProjection, joinBounds, nearestOnBox } from './drawing.js';
import { plainLock } from './locks.js';

const VIEW = [330, 190];

export function createCompare(app, dialog) {
  const body = h('div', { class: 'compare-body' });
  dialog.append(h('header', {}, h('h2', { id: 'compare-title' }, 'Compare three options'), button('Close', () => dialog.close())), body);
  let comparison = null;

  function open() {
    if (dialog.open) return;
    dialog.showModal();
    if (comparison) return;
    body.replaceChildren(h('p', { class: 'note' }, 'Building the three options and checking their locks.'));
    // Let the message paint before the core runs.
    requestAnimationFrame(() => setTimeout(() => { comparison = compareOptions(OPTIONS.base, OPTIONS.fixture, OPTIONS.options); render(); }, 0));
  }

  function render() {
    const { rows, sameLength, samePerimeter } = comparison, beam = OPTIONS.fixture.obstacle, ax = PLANES.side;
    const bounds = rows.map(({ result }) => { const x = result.mesh.positions, p = boxCorners(beam); for (let i = 0; i < x.length; i += 9) p.push([x[i], x[i + 1], x[i + 2]]); return boundsOf(p, ax); }).reduce(joinBounds);
    const projection = fitProjection(bounds, ...VIEW, { left: 10, right: 10, top: 8, bottom: 8 });
    const drawing = (row) => {
      const w = row.result.checks.obstacle.witness.position, to = nearestOnBox(beam, w), { X, Y } = projection;
      return sv('svg', { viewBox: `0 0 ${VIEW.join(' ')}`, role: 'img', 'aria-label': `Side elevation of ${row.name}` }, sv('path', { class: 'beam', d: beamPath(beam, ax, projection) }), drawDuct(row.result.mesh, ax, projection, 'duct'),
        sv('line', { class: `dim${row.goalsMet ? '' : ' missed'}`, x1: X(w[0]), y1: Y(w[2]), x2: X(to[0]), y2: Y(to[2]) }), sv('circle', { class: `witness${row.goalsMet ? '' : ' missed'}`, cx: X(w[0]), cy: Y(w[2]), r: 3.5 }));
    };
    const use = (row) => { dialog.close(); app.load({ request: row.request, fixture: OPTIONS.fixture }, { name: row.name }); app.say(`Loaded option "${row.name}".`); };
    const figures = [
      ['Length', 'du', (r) => fmt(r.length)], ['Largest perimeter error', '%', (r) => fmt(100 * r.perimeterError, 4)], ['Beam clearance', 'du', (r) => fmt(r.clearance), (r) => !r.goalsMet],
      ['Min area', 'du²', (r) => fmt(r.minArea)], ['Smallest opposing clearance', 'du', (r) => fmt(r.minOpposing)], ['Min bend radius', 'du', (r) => fmt(r.minBendRadius)],
    ];
    const verdict = (r) => {
      if (r.goalsMet) return h('p', {}, h('b', {}, 'Meets every goal'));
      const { cause, trials } = r.explanation, open = trials.filter((t) => t.resolves);
      return h('div', { class: 'blocked' }, h('p', {}, h('b', {}, cause ? `Blocked by: ${plainLock(cause)}` : 'Blocked, with no single lock to release')), h('p', {}, open.length ? `To clear the beam, ${open.map((t) => t.change).join(', or ')}.` : ''));
    };
    body.replaceChildren(
      h('p', { class: 'note' }, `${sameLength ? `All three are ${fmt(rows[0].length)} du long` : 'The lengths differ'}${samePerimeter ? ' and hold a perimeter of 4 du at every station.' : ', and the perimeters are not all held.'} Side elevations, one scale.`),
      h('table', {}, h('thead', {},
        h('tr', {}, h('td'), rows.map((r) => h('th', { scope: 'col' }, r.name))),
        h('tr', {}, h('td'), rows.map((r) => h('td', { class: 'pic' }, drawing(r))))),
      h('tbody', {},
        figures.map(([label, unit, get, bad]) => h('tr', {}, h('th', { scope: 'row' }, label), rows.map((r) => h('td', { class: bad?.(r) ? 'missed' : '' }, get(r), h('span', { class: 'unit' }, unit === '%' ? '%' : ` ${unit}`))))),
        h('tr', { class: 'verdict' }, h('th', { scope: 'row' }, 'Result'), rows.map((r) => h('td', {}, verdict(r)))),
        h('tr', {}, h('td'), rows.map((r) => h('td', {}, button('Use this option', () => use(r), { class: 'primary' })))))),
    );
  }
  app.subscribe((change) => { if (change.kind === 'step' && change.compare) open(); });
  return { open, get rows() { return comparison?.rows ?? null; } };
}
