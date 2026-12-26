// Area, perimeter and smallest opposing clearance along the duct: three lanes over one s axis, because
// the quantities have different units.
import { fmt, h, redraw, segmented, stationText, sv } from './dom.js';
import { pathOf } from './drawing.js';

const LANES = [
  { key: 'area', name: 'Area', unit: 'du²', zero: true },
  { key: 'perimeter', name: 'Perimeter', unit: 'du', target: 'specifiedPerimeter' },
  { key: 'opposing', name: 'Opposing', unit: 'du', zero: true },
];
const LEFT = 104, RIGHT = 17, AXIS = 24, TOP = 6, GAP = 9;

export function createStationPlot(app, host) {
  let mode = 'plot', hover = null, dragCut = false;
  const svg = sv('svg', { class: 'plot', role: 'group', 'aria-label': 'Area, perimeter and smallest opposing clearance along the duct. The table view lists the station values.' });
  const table = h('div', { class: 'plot-table', hidden: true }), readout = h('p', { class: 'readout' });
  const modes = segmented({ label: 'Plot or table', get: () => mode, set: (v) => { mode = v; modes.update(); svg.toggleAttribute('hidden', v !== 'plot'); table.hidden = v !== 'table'; draw(); }, options: [['plot', 'Plot'], ['table', 'Table']] });
  host.append(h('div', { class: 'panel-head' }, h('h2', { title: 'Opposing: the shortest inward span from one wall to the wall it faces' }, 'Along the duct'), modes.el, readout), h('div', { class: 'panel-body' }, svg, table));
  modes.update();

  const width = () => Math.max(svg.clientWidth, 120), X = (s) => LEFT + s * (width() - LEFT - RIGHT), toS = (px) => (px - LEFT) / (width() - LEFT - RIGHT);
  const series = () => app.valid.result.achieved.series;

  /** Lane limits. The perimeter lane is a window around the target, never narrower than 10% of it. */
  function limits(lane) {
    const values = lane.target ? [...series()[lane.key], ...series()[lane.target]] : series()[lane.key], hi = Math.max(...values), lo = Math.min(...values);
    if (lane.zero) return [0, hi * 1.12];
    const middle = (hi + lo) / 2, half = Math.max((hi - lo) * 0.65, middle * 0.05);
    return [middle - half, middle + half];
  }

  function draw() {
    if (mode === 'table') return drawTable();
    const w = width(), hgt = Math.max(svg.clientHeight, 80), lane = (hgt - AXIS - TOP - 2 * GAP) / 3, S = series(), base = hgt - AXIS, stations = app.valid.result.requested.stations, at = readAt();
    const nodes = [];
    LANES.forEach((L, k) => {
      const y0 = TOP + k * (lane + GAP), [lo, hi] = limits(L), Y = (v) => y0 + lane - ((v - lo) / (hi - lo)) * lane, digits = L.zero ? 1 : 2;
      const line = (key) => pathOf(S.s.map((s, i) => [X(s), Y(S[key][i])]));
      nodes.push(
        sv('line', { class: 'grid', x1: LEFT, x2: w - RIGHT, y1: y0 + lane, y2: y0 + lane }),
        sv('text', { class: 'lane', x: 0, y: y0 + lane / 2 }, L.name), sv('text', { class: 'value', x: 0, y: y0 + lane / 2 + 14 }, fmt(S[L.key][at]), sv('tspan', { class: 'tick' }, ` ${L.unit}`)),
        sv('text', { class: 'tick', x: LEFT - 6, y: y0 + 9, 'text-anchor': 'end' }, fmt(hi, digits)), sv('text', { class: 'tick', x: LEFT - 6, y: y0 + lane, 'text-anchor': 'end' }, fmt(lo, digits)),
        sv('path', { class: 'series', d: line(L.key) }), L.target && sv('path', { class: 'target', d: line(L.target) }),
        L.target && sv('text', { class: 'target-label', x: w - RIGHT, y: Y(S[L.target].at(-1)) - 6, 'text-anchor': 'end' }, 'dashed: requested'),
      );
    });
    stations.forEach((st, k) => {
      const x = X(st.s), chosen = k === app.selected;
      nodes.push(sv('line', { class: `station${chosen ? ' chosen' : ''}`, x1: x, x2: x, y1: TOP, y2: base }),
        sv('g', { class: `station-pick${chosen ? ' chosen' : ''}`, 'data-grip': `s${k}`, 'data-station': k, tabindex: 0, role: 'button', 'aria-pressed': String(chosen), 'aria-label': `Station ${stationText(st.s)}` },
          sv('rect', { x: x - 15, y: base + 3, width: 30, height: 18 }), sv('text', { x, y: base + 16, 'text-anchor': 'middle' }, stationText(st.s))));
    });
    if (app.cut.on) { const x = X(app.cut.s); nodes.push(sv('line', { class: 'cut', x1: x, x2: x, y1: 0, y2: base }), sv('path', { class: 'cut-head', d: `M${x - 6} 0H${x + 6}L${x} 8Z` })); }
    if (hover !== null) nodes.push(sv('line', { class: 'crosshair', x1: X(S.s[hover]), x2: X(S.s[hover]), y1: TOP, y2: base }));
    redraw(svg, nodes);
  }

  /** Series index the lane values are read at: the pointer, or the selected station. */
  function readAt() {
    const { s } = series(), i = hover ?? Math.round(app.valid.result.requested.stations[app.selected].s * (s.length - 1));
    readout.replaceChildren(hover === null ? 'Values at station ' : 'Values at s ', h('b', {}, fmt(s[i])));
    return i;
  }

  function drawTable() {
    readout.replaceChildren(app.stale ? 'Last valid result' : 'Measured on the smooth sections');
    const { stations } = app.valid.result.achieved, units = h('tr', {}, ['Station', 'Area du²', 'Perimeter du', 'Requested du', 'Error', 'Opposing du', 'Aspect'].map((t) => h('th', { scope: 'col' }, t)));
    table.replaceChildren(h('table', {}, h('thead', {}, units), h('tbody', {}, stations.map((s) => h('tr', {}, h('th', { scope: 'row' }, stationText(s.s)),
      [fmt(s.smooth.area), fmt(s.smooth.perimeter), fmt(s.requested.perimeter), `${fmt(100 * s.perimeterError, 2)}%`, fmt(s.smooth.opposing), fmt(s.smooth.aspect)].map((t) => h('td', {}, t)))))));
  }

  const local = (e) => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  svg.addEventListener('pointermove', (e) => {
    const s = toS(local(e)[0]);
    if (dragCut) { app.setCut({ s: Math.min(0.995, Math.max(0.005, s)) }); return; }
    const n = series().s.length - 1, next = s < -0.02 || s > 1.02 ? null : Math.min(n, Math.max(0, Math.round(s * n)));
    if (next !== hover) { hover = next; draw(); }
  });
  svg.addEventListener('pointerleave', () => { if (!dragCut) { hover = null; draw(); } });
  svg.addEventListener('pointerdown', (e) => {
    const pick = e.target.closest('[data-station]'), [x] = local(e);
    if (pick) { app.select(Number(pick.dataset.station)); return; }
    if (app.cut.on && Math.abs(x - X(app.cut.s)) < 12) { dragCut = true; hover = null; svg.setPointerCapture(e.pointerId); return; }
    const near = app.valid.result.requested.stations.findIndex((st) => Math.abs(X(st.s) - x) < 14);
    if (near >= 0) app.select(near);
  });
  for (const name of ['pointerup', 'pointercancel']) svg.addEventListener(name, () => { dragCut = false; });
  svg.addEventListener('keydown', (e) => {
    const pick = e.target.closest('[data-station]');
    if (pick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); app.select(Number(pick.dataset.station)); }
  });

  app.subscribe((change) => { if (['design', 'select', 'cut'].includes(change.kind)) draw(); });
  new ResizeObserver(draw).observe(svg);
  draw();
}
