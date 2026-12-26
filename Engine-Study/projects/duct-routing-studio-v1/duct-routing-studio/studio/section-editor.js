// Editor for the selected station: its outline looking downstream, shape grips and the radial comparison.
import { build, compareConstructions, defaultFixture, SECTORS, DOMAIN } from '../core/index.js';
import { button, fmt, h, pair, redraw, segmented, stationText, sv, toggle } from './dom.js';
import { pathOf } from './drawing.js';
import { makeDraggable } from './drag.js';

const WALL = 288, OUT = { crown: [0, -1], right: [1, 0], floor: [0, 1], left: [-1, 0] };
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** The section a station asks for, evaluated alone on a straight duct, or null when it is out of range. */
function sectionOf(spec) {
  const { obstacle, ...rest } = defaultFixture(), adapters = { inlet: { station: 'recut-loop' }, outlet: { station: 'recut-loop' } };
  const stations = [0, 0.35, 0.6, 0.85, 1].map((s) => ({ ...spec, s }));
  const { evaluator } = build({ stations, adapters, sampling: { stations: 20, around: 32 } }, { ...rest, obstacle: null });
  return evaluator?.section(0.6) ?? null;
}

export function createSectionEditor(app) {
  const station = () => app.doc.request.stations[app.selected], put = (key) => (doc, v) => { doc.request.stations[app.selected][key] = v; };
  const svg = sv('svg', { class: 'section', role: 'group', 'aria-label': 'Section outline looking downstream' });
  const tabs = segmented({ label: 'Station', get: () => app.selected, set: (k) => app.select(k), options: app.doc.request.stations.map((st, k) => [k, stationText(st.s), `Station ${stationText(st.s)}`]) });
  const radialToggle = toggle({ label: 'Radial comparison', title: 'Compare the two opposed splines with one radius per angle', get: () => app.radial, set: (v) => { app.radial = v; app.changed({ kind: 'select' }); } });
  const explain = h('p', { class: 'note radial-note', hidden: true }), fixedNote = h('p', { class: 'note' }), size = h('p', { class: 'note size' });
  const example = button('Load one that folds', () => {
    app.radial = true; app.selected = 2;
    app.edit((doc) => Object.assign(doc.request.stations[2], { aspect: 8, offsets: [-0.3, 0, 0.3, 0] }));
  }, { title: 'Aspect 8, crown -0.3, floor +0.3 at station .60' });

  const row = (label, key, lock, options) => pair({ app, label, lock: `section ${lock}`, get: () => station()[key], set: put(key), ...options });
  const rows = [
    row('Perimeter', 'perimeter', 'perimeter', { min: 2, max: 6 }),
    row('Aspect', 'aspect', 'aspect', { min: 0.2, max: 12, unit: 'w/h' }),
    row('Roundness', 'roundness', 'roundness', { min: DOMAIN.roundness[0], max: 1, unit: '' }),
    ...SECTORS.map((name, j) => pair({ app, label: `${cap(name)} offset`, lock: 'section offsets', min: -0.6, max: 0.6, get: () => station().offsets[j], set: (doc, v) => { doc.request.stations[app.selected].offsets[j] = v; } })),
  ];
  const el = h('div', {}, tabs.el, svg, size, fixedNote, h('div', { class: 'inline' }, radialToggle.el, example), explain, rows.map((r) => r.el));

  let scale = 100, centre = [0, 0], shape = null;
  const px = ([p, q]) => [centre[0] + q * scale, centre[1] - p * scale];

  function grips() {
    const st = station();
    const list = SECTORS.map((name, j) => ({
      key: `offset${j}`, label: `${cap(name)} offset`, value: st.offsets[j], at: shape.at(j / 4), kind: 'solid',
      begin: () => { const o = st.offsets[j], [ux, uy] = OUT[name], k = scale; return (dx, dy) => (doc) => { doc.request.stations[app.selected].offsets[j] = o + (dx * ux + dy * uy) / k; }; },
      nudge: (dx, dy) => (doc) => { doc.request.stations[app.selected].offsets[j] = Number((st.offsets[j] + (dx + dy) * 0.01).toFixed(6)); },
    }));
    const corner = shape.at(0.125);
    list.push({
      key: 'aspect', label: 'Aspect', value: st.aspect, at: corner, kind: 'square',
      begin: () => {
        const a = st.aspect, across = corner[1] * scale, up = corner[0] * scale;
        // Pulled onto an axis the ratio has no value, so the grip stops half a pixel short of it.
        return (dx, dy) => (doc) => { doc.request.stations[app.selected].aspect = (a * (Math.max(across + dx, 0.5) / across)) / (Math.max(up - dy, 0.5) / up); };
      },
      nudge: (dx, dy) => (doc) => { doc.request.stations[app.selected].aspect = Number((st.aspect + (dx - dy) * 0.05).toFixed(6)); },
    });
    return list;
  }
  const drag = makeDraggable(app, svg, () => (shape ? grips() : []));

  function draw() {
    const w = Math.max(svg.clientWidth, 100), hgt = Math.max(svg.clientHeight, 100), st = station(), { stale } = app, { result } = app.valid;
    const shown = result.evaluator.section(st.s), same = JSON.stringify(result.requested.stations[app.selected]) === JSON.stringify(st);
    const asked = stale && !same ? sectionOf(st) : null, outline = (sec, n = WALL) => Array.from({ length: n }, (_, j) => sec.at(j / n));
    const a = outline(shown), b = asked && outline(asked);
    shape = asked ?? shown;
    if (!drag.dragging) {
      const all = b ? [...a, ...b] : a, reach = (i) => Math.max(...all.map((p) => Math.abs(p[i])));
      scale = Math.min((w / 2 - 44) / reach(1), (hgt / 2 - 30) / reach(0)); centre = [w / 2, hgt / 2];
    }
    const wall = (name, x, y, anchor) => sv('text', { class: 'tick', x, y, 'text-anchor': anchor }, name);
    redraw(svg, [
      sv('line', { class: 'grid', x1: 0, x2: w, y1: centre[1], y2: centre[1] }), sv('line', { class: 'grid', x1: centre[0], x2: centre[0], y1: 0, y2: hgt }),
      sv('path', { class: 'duct-fill', d: pathOf(a.map(px), true) }), sv('path', { class: 'duct-edge', d: pathOf(a.map(px), true) }),
      b && sv('path', { class: 'refused', d: pathOf(b.map(px), true) }),
      app.radial && radialOverlay(st),
      wall('crown', centre[0] + 6, 11, 'start'), wall('floor', centre[0] + 6, hgt - 4, 'start'), wall('left', 2, centre[1] - 5, 'start'), wall('right', w - 2, centre[1] - 5, 'end'),
      grips().map((g) => {
        const [x, y] = px(g.at);
        return sv('g', { class: 'grip', 'data-grip': g.key, tabindex: 0, role: 'slider', 'aria-label': g.label, 'aria-valuenow': g.value, 'aria-valuetext': fmt(g.value) }, sv('circle', { class: 'hit', cx: x, cy: y, r: 12 }),
          g.kind === 'solid' ? sv('circle', { class: 'mark solid', cx: x, cy: y, r: 4.5 }) : sv('rect', { class: 'mark square', x: x - 4.5, y: y - 4.5, width: 9, height: 9 }));
      }),
    ]);
    size.textContent = `${asked ? 'Last valid: ' : ''}${fmt(shown.width)} wide \u00d7 ${fmt(shown.height)} high, area ${fmt(shown.area)} du². Looking downstream.`;
  }

  /** Radial outline, the wall runs it loses, and one ray that shows why. */
  function radialOverlay(spec) {
    const section = sectionOf(spec);
    explain.hidden = false;
    if (!section) { explain.textContent = 'This section is outside the supported range, so there is nothing to compare.'; return null; }
    const { opposed, radial } = compareConstructions(spec), folded = new Set(radial.foldedMaterial.map((m) => Math.floor(m * WALL))), limit = 0.01 * (spec.perimeter / Math.PI);
    const { outline } = radial, n = outline.length / 2, lost = Array.from({ length: WALL }, (_, j) => {
      if (folded.has(j)) return true;
      const [p, q] = section.at(j / WALL);
      let best = Infinity;
      for (let i = 0; i < n; i++) best = Math.min(best, (outline[2 * i] - p) ** 2 + (outline[2 * i + 1] - q) ** 2);
      return best > limit * limit;
    });
    const nodes = [sv('path', { class: 'radial', d: pathOf(Array.from({ length: n }, (_, i) => px([outline[2 * i], outline[2 * i + 1]])), true) })];
    let runs = 0;
    for (let j = 0; j < WALL; j++) if (lost[j]) {
      if (!lost[(j + WALL - 1) % WALL]) runs++;
      nodes.push(sv('path', { class: 'lost', d: pathOf([px(section.at(j / WALL)), px(section.at((j + 1) / WALL))]) }));
    }
    const ray = radial.failures.reduce((a, f) => (!a || f.hits > a.hits ? f : a), null), from = radial.centroid;
    if (ray && ray.hits > 1) {
      const at = (r) => px([from[0] + r * Math.cos(ray.angle), from[1] + r * Math.sin(ray.angle)]);
      nodes.push(sv('path', { class: 'ray', d: pathOf([px(from), at(ray.radii.at(-1))]) }), ray.radii.map((r) => sv('circle', { class: 'ray-hit', cx: at(r)[0], cy: at(r)[1], r: 2.5 })));
    }
    const turns = opposed.turns.map((t) => fmt(t.radius)).join(' and '), share = Math.round((100 * lost.filter(Boolean).length) / WALL);
    const why = ray?.hits > 1 ? `: the marked ray meets it ${ray.hits} times` : radial.exists ? '' : ': the centroid lies outside the wall';
    explain.textContent = `${runs ? `Radial folds or misses on ${share}% of the wall (red)${why}. Its perimeter is off by ${fmt(100 * radial.perimeterError, 1)}%.` : `Radial works here, within ${fmt(radial.maxDeviation, 4)} du of the wall.`} Opposed splines turn at ${turns} du radius.`;
    return nodes;
  }

  function update() {
    const k = app.selected, side = k === 0 ? 'inlet' : k === 4 ? 'outlet' : null, mode = side && app.doc.request.adapters[side].station;
    tabs.update(); radialToggle.update(); explain.hidden = !app.radial;
    fixedNote.hidden = !side;
    fixedNote.replaceChildren(!side ? '' : mode === 'recut-loop' ? `The ${side} loop is recut to match this station. ` : mode === 'from-loop' ? `This station takes its section from the ${side} loop, so these values are ignored. ` : `The ${side} flange loop is fixed. A different section here is refused unless you recut the loop. `,
      mode ? button('Go back to the fixed loop', () => app.edit((doc) => { doc.request.adapters[side].station = null; }))
        : side ? button('Recut flange loop to match', () => app.edit((doc) => { doc.request.adapters[side].station = 'recut-loop'; })) : '');
    for (const r of rows) r.update();
    draw();
  }
  new ResizeObserver(draw).observe(svg);
  return { el, update, tabs: tabs.el };
}
