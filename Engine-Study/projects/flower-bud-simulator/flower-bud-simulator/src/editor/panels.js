// The right-hand panel: Petal, Ring, Flower, Order, Inspect, Report.
import { el, icon, num, clear, download } from './util.js';
import { field, choice, toggle, select, group, button, iconButton, parseNumber } from './controls.js';
import { locate, petalValue, setPetalValue, allPetalIds, getPath, setPath } from './store.js';
import { planMap } from './planmap.js';
import { openingCharts } from './chart.js';
import { inspectionColours, inspectionNames, petalColour, stateColours } from './palette.js';

const gapOf = (s, id) => (s.gaps?.hash === s.shown?.hash ? s.gaps?.list.find((g) => g.id === id) : null);
const TABS = [['petal', 'Petal'], ['ring', 'Ring'], ['flower', 'Flower'], ['order', 'Order'], ['inspect', 'Inspect'], ['report', 'Report']];

export function panels(app) {
  const { store } = app, S = () => store.state;
  const tabs = el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Settings' }, TABS.map(([id, text]) => el('button', { type: 'button', role: 'tab', id: `tab-${id}`, 'aria-controls': 'panel-body', text, 'data-tab': id, on: { click: () => app.set({ tab: id }) } })));
  tabs.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const i = TABS.findIndex(([t]) => t === S().tab), next = TABS[(i + d + TABS.length) % TABS.length][0];
    app.set({ tab: next }); tabs.querySelector(`[data-tab="${next}"]`).focus();
  });
  const body = el('div', { class: 'panel-body', id: 'panel-body', role: 'tabpanel', tabIndex: -1 });
  const node = el('aside', { class: 'panel', 'aria-label': 'Settings' }, tabs, body);
  let key = '', parts = [];

  const docField = (label, path, spec, { name = label, key: k = path, ring = null } = {}) => field({
    label, name: path, ...spec,
    get: () => { const v = getPath(ring === null ? S().doc : S().doc.rings[ring], path); return v === undefined ? NaN : v * (spec.scale ?? 1); },
    set: (v, final) => { app.edit(name, (d) => setPath(ring === null ? d : d.rings[ring], path, Number((v / (spec.scale ?? 1)).toPrecision(12))), { key: `${ring}:${k}` }); if (final) store.endGesture(); },
    reset: () => { const base = ring === null ? S().saved : S().saved?.rings[ring]; const v = getPath(base, path); return v === undefined ? undefined : v * (spec.scale ?? 1); },
  });

  const builders = {
    petal() {
      const id = S().selected, where = locate(S().doc, id);
      const picker = select({ label: 'Petal', hideLabel: true, options: () => [['', 'No petal selected'], ...allPetalIds(S().doc).map((p) => [p, p])], get: () => S().selected ?? '', set: (v) => app.select(v || null) });
      const step = (d) => { const all = allPetalIds(S().doc), i = all.indexOf(S().selected); app.select(all[(i + d + all.length) % all.length]); };
      const head = el('div', { class: 'panel-head' }, where && el('span', { class: 'swatch large', style: { background: petalColour(where.ringIndex, where.index) } }), picker.node, iconButton('chevron', 'Previous petal', () => step(-1), { class: 'icon-button flip' }), iconButton('chevron', 'Next petal', () => step(1)));
      if (!where) return [head, el('p', { class: 'hint', text: 'Click a petal in the view or on the map to shape it. The other petals make room for it.' }), mapNode(), mapPart, { update: picker.update }];
      const P = app.schema.petal;
      const pf = (name, label, hint) => {
        const spec = P[name], scale = spec.scale ?? 1;
        return field({
          label, name, hint, ...spec, get: () => petalValue(S().doc, S().selected, name) * scale,
          set: (v, final) => { app.edit(`${S().selected} ${label.toLowerCase()}`, (d) => setPetalValue(d, S().selected, name, Number((v / scale).toPrecision(12))), { key: `petal:${S().selected}:${name}` }); if (final) store.endGesture(); },
          reset: () => (name === 'thickness' ? locate(S().doc, S().selected)?.ring.petal.thickness : name.endsWith('Scale') ? 1 : 0) * scale,
        });
      };
      const table = achievedTable();
      const isolate = toggle({ label: 'Show only this petal', get: () => S().isolate, set: (v) => app.set({ isolate: v }) });
      const reset = button('Reset petal', () => app.edit(`Reset ${S().selected}`, (d) => { delete d.petals?.[S().selected]; }), { 'data-action': 'reset-petal' });
      return [
        head, { update: picker.update },
        group('Size', [pf('lengthScale', 'Length'), pf('widthScale', 'Width'), pf('thickness', 'Thickness')]),
        group('Shape', [pf('tipCurl', 'Tip curl', 'Positive curls the tip towards the centre'), pf('cup', 'Cup', 'Curves the blade across its width'), pf('edgeRoll', 'Edge roll', 'Rolls both margins'), pf('sideBias', 'Side bias', 'Moves width from one margin to the other'), pf('azimuthShift', 'Azimuth shift', 'Moves the attachment along the ring')]),
        el('div', { class: 'button-row' }, reset, button('Frame petal', () => app.frame(S().selected))), isolate,
        table,
      ];
    },

    ring() {
      const i = Math.min(S().ring, S().doc.rings.length - 1), ring = S().doc.rings[i], R = app.schema.ring;
      const which = choice({ label: 'Ring', hideLabel: true, options: S().doc.rings.map((r, k) => [String(k), k === 0 && S().doc.rings.length > 1 ? `${r.id} outer` : k === S().doc.rings.length - 1 && k > 0 ? `${r.id} inner` : r.id]), get: () => String(Math.min(S().ring, S().doc.rings.length - 1)), set: (v) => app.setRing(Number(v)) });
      const name = ring.id, rf = (label, path, spec) => docField(label, path, spec, { ring: i, name: `${name} ${label.toLowerCase()}`, key: path });
      const direction = choice({ label: 'Overlap direction', wide: true, options: [['1', 'Anticlockwise', 'Each petal lies over its anticlockwise neighbour'], ['-1', 'Clockwise', 'Each petal lies over its clockwise neighbour'], ['0', 'None', 'Petals have no order and may only meet edge to edge']], get: () => String(S().doc.rings[i]?.overlapDirection), set: (v) => app.edit(`${name} overlap direction`, (d) => { d.rings[i].overlapDirection = Number(v); }) });
      const scale = field({ label: 'Ring scale', name: 'ringScale', unit: '%', min: 70, max: 160, step: 1, digits: 0, hint: 'Scales length and width of every petal in the ring',
        get: () => app.ringScale(i) * 100, set: (v, final) => { app.setRingScale(i, v / 100); if (final) store.endGesture(); }, reset: () => 100 });
      const count = el('input', { type: 'number', min: app.schema.count.min, max: app.schema.count.max, step: 1, id: 'ring-count', on: { input: () => app.stageCount(name, Number(count.value)) } });
      const rebuild = button('Rebuild', () => app.rebuild(), { class: 'button primary', 'data-action': 'rebuild' }), discard = button('Discard', () => app.set({ staged: {} }), { class: 'button quiet' });
      const note = el('p', { class: 'hint' });
      const shape = (title, from) => { const specs = app.schema[from] ?? []; const have = specs.filter((s) => getPath(ring, `${from}.${s.key}`) !== undefined); return have.length ? group(title, have.map((s) => rf(s.label, `${from}.${s.key}`, s)), { open: false, key: `ring-${from}` }) : null; };
      return [
        el('div', { class: 'panel-head' }, which.node), { update: which.update },
        group('Placement', [rf('Radius', 'radius', R.radius), rf('Angular offset', 'angularOffset', R.angularOffset), rf('Attachment angle', 'attachAngle', R.attachAngle), direction, scale], { key: 'ring-place' }),
        group('Petals in this ring', [el('div', { class: 'row' }, el('label', { class: 'row-label', for: 'ring-count', text: 'Petal count' }), count, rebuild, discard), note], { key: 'ring-count' }),
        group('Petal size', [rf('Length', 'petal.length', R.length), rf('Width', 'petal.width', R.width), rf('Thickness', 'petal.thickness', R.thickness), rf('Width at base', 'petal.baseWidth', R.baseWidth), rf('Attachment strip', 'petal.attachLength', R.attachLength), rf('Tip taper', 'petal.taper', R.taper)], { open: false, key: 'ring-size' }),
        shape('Closed shape', 'closed'), shape('Open shape', 'open'),
        { update(s) {
          const staged = s.staged[name], current = s.doc.rings[i]?.count;
          if (document.activeElement !== count) count.value = staged ?? current;
          const pending = Object.entries(s.staged).filter(([id, n]) => s.doc.rings.find((r) => r.id === id)?.count !== n);
          rebuild.disabled = !pending.length; discard.hidden = !pending.length;
          note.textContent = pending.length ? `Waiting for rebuild: ${pending.map(([id, n]) => `${id} from ${s.doc.rings.find((r) => r.id === id)?.count} to ${n}`).join(', ')}. The flower does not change until you press Rebuild.` : 'Changing the count makes a new mesh, so it needs a rebuild.';
        } },
      ].filter(Boolean);
    },

    flower() {
      const F = app.schema.flower;
      const fit = toggle({ label: 'Let petals move to make room', get: () => S().doc.fit?.enabled, set: (v) => app.edit('Contact fit', (d) => { d.fit.enabled = v; }) });
      return [
        group('Base', [docField('Radius, x', 'base.radiusX', F.radiusX), docField('Radius, y', 'base.radiusY', F.radiusY), docField('Height', 'base.height', F.height)]),
        group('Spacing', [docField('Clearance', 'clearance', F.clearance)]),
        group('Apex lean', [docField('Amount', 'apexLean.amount', F.leanAmount, { name: 'Apex lean' }), docField('Direction', 'apexLean.direction', F.leanDirection, { name: 'Lean direction' }), el('p', { class: 'hint', text: 'Shifts the tips sideways so that the small holes of the rings do not line up over the centre.' })]),
        group('Playback', [field({ label: 'Full travel', name: 'duration', unit: 's', min: 1, max: 30, step: 0.5, digits: 1, get: () => S().duration, set: (v) => app.set({ duration: Math.max(0.2, v) }) })]),
        group('Contact fit', [fit, docField('Largest shift', 'fit.maxOffset', F.maxOffset), docField('Iterations', 'fit.iterations', F.iterations)], { open: false }),
        el('div', { class: 'button-row' }, button('Reset everything', () => app.resetAll(), { 'data-action': 'reset-all' })),
      ];
    },

    order() {
      const map = planMap({ onSelect: (id) => app.select(id), onToggleOrder: (a, b, isException) => app.swapOrder(a, b, isException) });
      const list = el('div', { class: 'exceptions' }), conflicts = el('div', { class: 'conflicts', role: 'status' });
      let above, below;
      const ids = () => [['', 'Choose'], ...allPetalIds(S().doc).map((p) => [p, p])];
      const a = select({ label: 'Upper petal', hideLabel: true, options: ids, get: () => above ?? '', set: (v) => { above = v; } }), b = select({ label: 'Lower petal', hideLabel: true, options: ids, get: () => below ?? '', set: (v) => { below = v; } });
      const add = button('Add', () => { if (above && below && above !== below) { app.addException(above, below); above = below = ''; a.update(); b.update(); } });
      let last = '';
      return [
        el('div', { class: 'map-wrap' }, map.node), el('p', { class: 'hint', text: 'Seen from above. The end drawn further out lies on top. Press a dot to swap two neighbours.' }), conflicts,
        group('Local exceptions', [list, el('div', { class: 'row exception-add' }, a.node, el('span', { text: 'over' }), b.node, add)]),
        { update(s) {
          map.update({ doc: s.doc, order: s.order, selected: s.selected, hovered: s.hovered, blockers: s.blockers });
          a.update(); b.update();
          const k = JSON.stringify([s.doc.orderExceptions, s.order?.conflicts]); if (k === last) return; last = k;
          const ex = s.doc.orderExceptions ?? [];
          clear(list, ex.length ? ex.map((e, i) => {
            const lim = (which) => { const input = el('input', { type: 'text', inputMode: 'decimal', class: 'tiny', value: num((e[which] ?? (which === 'sMin' ? 0 : 1)) * 100, 0), 'aria-label': `${e.above} over ${e.below}, ${which === 'sMin' ? 'from' : 'to'}`, on: { change: () => { const v = parseNumber(input.value); if (Number.isFinite(v)) app.edit('Order exception area', (d) => { d.orderExceptions[i][which] = v / 100; }); } } }); return input; };
            return el('div', { class: 'exception' }, el('span', { class: 'pair', text: `${e.above} over ${e.below}` }), el('span', { class: 'area' }, lim('sMin'), 'to', lim('sMax'), '% of length'), iconButton('close', `Remove ${e.above} over ${e.below}`, () => app.edit('Remove order exception', (d) => { d.orderExceptions.splice(i, 1); })));
          }) : el('p', { class: 'hint', text: 'None. All petals follow the overlap direction of their ring.' }));
          const c = s.order?.conflicts ?? [];
          clear(conflicts, c.map((x) => el('p', { class: 'warning', text: x.text })));
        } },
      ];
    },

    inspect() {
      const cut = (patch) => app.set({ section: { ...S().section, ...patch } }), diag = (k) => ({ get: () => S().diagnostics[k], set: (v) => app.set({ diagnostics: { ...S().diagnostics, [k]: v } }) });
      const on = () => S().section.on, vertical = () => S().section.kind === 'vertical';
      const cf = (label, k, spec) => field({ label, name: `section.${k}`, ...spec, get: () => S().section[k], set: (v) => cut({ [k]: v }), disabled: () => !on() || (k === 'height' ? vertical() : !vertical()) });
      const exact = el('p', { class: 'exact-note', role: 'status' });
      const coverage = el('div', { class: 'coverage' });
      return [
        group('Cut', [toggle({ label: 'Cut the flower', get: on, set: (v) => cut({ on: v }) }), choice({ label: 'Plane', options: [['vertical', 'Vertical'], ['horizontal', 'Horizontal']], get: () => S().section.kind, set: (v) => cut({ kind: v }) }),
          cf('Azimuth', 'azimuth', { unit: '°', min: 0, max: 180, step: 1 }), cf('Offset', 'offset', { unit: 'mm', min: -40, max: 40, step: 0.25, digits: 2 }), cf('Height', 'height', { unit: 'mm', min: -5, max: 50, step: 0.25, digits: 2 }),
          el('div', { class: 'button-row' }, button('Face the cut', () => app.faceSection()), button('Other half', () => cut({ flip: !S().section.flip })))]),
        group('Exploded view', [toggle({ label: 'Pull petals apart', get: () => S().explode.on, set: (v) => app.set({ explode: { ...S().explode, on: v } }) }), field({ label: 'Distance', name: 'explode.amount', unit: '%', min: 0, max: 100, step: 1, get: () => S().explode.amount * 100, set: (v) => app.set({ explode: { ...S().explode, amount: v / 100 } }), disabled: () => !S().explode.on }), toggle({ label: 'Show only the selected petal', get: () => S().isolate, set: (v) => app.set({ isolate: v }), disabled: () => !S().selected })]),
        el('div', { class: 'button-row' }, button('Leave inspection', () => app.leaveInspection(), { 'data-action': 'leave-inspection' })), exact,
        group('Show', [toggle({ label: 'Tightest gaps', ...diag('gaps'), swatch: stateColours.gap }), toggle({ label: 'Tips', ...diag('tips') }), toggle({ label: 'Margins, left and right', ...diag('margins'), swatch: `linear-gradient(90deg, ${stateColours.left} 50%, ${stateColours.right} 50%)` }), toggle({ label: 'Petal names', ...diag('ids') }), toggle({ label: 'Failed attempt as a ghost', get: () => S().showGhost, set: (v) => app.set({ showGhost: v }), swatch: stateColours.ghost })]),
        group('Coverage of the centre', [toggle({ label: 'Show the target', ...diag('target'), swatch: stateColours.target }), field({ label: 'Target radius', name: 'targetRadius', unit: 'mm', min: 0.2, max: 6, step: 0.1, digits: 1, get: () => S().targetRadius, set: (v) => app.set({ targetRadius: v, coverage: null }) }), el('div', { class: 'button-row' }, button('Measure coverage', () => app.measureCoverage(), { 'data-action': 'coverage' })), coverage]),
        S().look === 'inspection' ? group('Colours', [el('ul', { class: 'legend' }, Object.entries(inspectionNames).map(([k, t]) => el('li', {}, el('span', { class: 'swatch', style: { background: inspectionColours[k] } }), t)))]) : null,
        { update(s) {
          exact.textContent = s.exactNote ?? ''; exact.dataset.kind = s.exactKind ?? '';
          const c = s.coverage;
          clear(coverage, !c ? el('p', { class: 'hint', text: 'Share of the target hidden by petals, from above and from six oblique directions. This is separate from contact.' }) : c.pending ? el('p', { class: 'hint', text: 'Measuring…' }) : c.error ? el('p', { class: 'warning', text: c.error }) : el('table', { class: 'data' }, el('tbody', {}, c.views.map((v, i) => el('tr', {}, el('th', { scope: 'row', text: i ? `Oblique, ${v.name.split('-')[1]}°` : 'From above' }), el('td', { text: `${num(v.coveredFraction * 100, 1)}% hidden` })))), el('caption', { text: `At ${num(c.opening * 100, 2)}% open, target radius ${num(c.radius, 1)} mm` })));
        } },
      ].filter(Boolean);
    },

    report() {
      const table = el('div', { class: 'table-scroll', tabIndex: 0, role: 'region', 'aria-label': 'Petal measurements' });
      const charts = openingCharts({ onScrub: (o) => app.setOpening(o) });
      const chartHead = el('div', { class: 'chart-head-row' }), run = button('Measure over the opening', () => app.measureCurves(), { 'data-action': 'curves' });
      const startNote = el('p', { class: 'hint', role: 'status' });
      let last = '';
      return [
        group('Measurements of the pose on screen', [table, el('div', { class: 'button-row' }, button('Export CSV', () => app.exportReport('csv')), button('Export JSON', () => app.exportReport('json'), { 'data-action': 'report-json' }))]),
        group('Over the opening', [chartHead, charts.node, el('div', { class: 'button-row' }, run)]),
        group('Starting pose', [startNote, el('div', { class: 'button-row' }, button('Save this pose', () => app.saveStart()), button('Return to it', () => app.returnToStart()))]),
        { update(s) {
          const m = s.shown?.measure, k = `${s.shown?.hash}|${s.selected}|${s.gaps?.stamp}`;
          if (k !== last && m) {
            last = k;
            clear(table, el('table', { class: 'data sticky' }, el('thead', {}, el('tr', {}, ['Petal', 'Length asked', 'Length made', 'Drift', 'Width made', 'Area', 'Thinnest', 'Tightest gap', 'Nearest'].map((t, i) => el('th', { scope: 'col' }, t, el('small', { text: ['', 'mm', 'mm', '%', 'mm', 'mm²', 'mm', 'mm', ''][i] }))))),
              el('tbody', {}, m.map((p) => el('tr', { class: p.id === s.selected ? 'on' : '', on: { click: () => app.select(p.id) } }, el('th', { scope: 'row' }, el('button', { type: 'button', class: 'link', text: p.id })), [num(p.requested.spineLength, 2), num(p.achieved.spineLength, 2), num(p.spineDriftPercent, 3), num(p.achieved.width, 2), num(p.achieved.surfaceArea, 0), num(p.achieved.thicknessMin, 3), num(gapOf(s, p.id)?.distance, 3), gapOf(s, p.id)?.neighbour ?? '–'].map((t) => el('td', { text: t })))))));
          }
          const c = s.curves, id = s.selected ?? s.doc.rings[0].id + 'P0';
          run.disabled = c?.state === 'running'; run.textContent = c?.state === 'running' ? `Measuring ${num((c.progress ?? 0) * 100, 0)}%` : c?.data && !c.stale ? 'Measure again' : 'Measure over the opening';
          clear(chartHead, c?.data ? el('p', { class: 'hint', text: `${id}, ${c.data.samples.length} sampled poses${c.stale ? '. The flower has changed since.' : ''}` }) : el('p', { class: 'hint', text: 'Length, area and thickness of the selected petal from closed to open.' }));
          charts.update(c?.data ?? null, id, s.opening);
          startNote.textContent = s.startNote?.text || (s.start ? `Saved at ${num(s.start.opening * 100, 2)}% open, ${s.start.positions.length / 3} vertices.` : 'None saved.');
          startNote.dataset.kind = s.startNote?.kind ?? '';
        } },
      ];
    },
  };

  const mapPart = { map: null, node: null, update(s) { this.map?.update({ doc: s.doc, order: s.order, selected: s.selected, hovered: s.hovered, blockers: s.blockers }); } };
  function mapNode() { mapPart.map = planMap({ onSelect: (id) => app.select(id), onToggleOrder: (a, b, x) => app.swapOrder(a, b, x) }); return el('div', { class: 'map-wrap' }, mapPart.map.node); }

  function achievedTable() {
    const holder = el('div', {});
    const g = group('Asked for and achieved', [holder]);
    let last = '';
    return { node: g.node, update(s) {
      const p = s.shown?.measure?.find((m) => m.id === s.selected), stale = s.shown && s.attempt && s.attempt.status !== 'ok';
      const gap = gapOf(s, s.selected), k = `${s.shown?.hash}|${s.selected}|${stale}|${s.gaps?.stamp}`; if (k === last) return; last = k;
      if (!p) { clear(holder, el('p', { class: 'hint', text: 'No solved pose yet.' })); return; }
      const row = (name, unit, digits, asked, made) => el('tr', {}, el('th', { scope: 'row' }, name, el('small', { text: unit })), el('td', { text: num(asked, digits) }), el('td', { text: num(made, digits) }));
      clear(holder, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, el('th', {}), el('th', { scope: 'col', text: 'Asked' }), el('th', { scope: 'col', text: 'Achieved' }))), el('tbody', {},
        row('Spine length', 'mm', 2, p.requested.spineLength, p.achieved.spineLength), row('Width', 'mm', 2, p.requested.width, p.achieved.width), row('Thickness, thinnest', 'mm', 3, p.requested.thickness, p.achieved.thicknessMin), row('Blade area', 'mm²', 1, p.rest.midArea, p.achieved.midArea), row('Tip curl', '°', 1, petalValue(s.shown.request, p.id, 'tipCurl'), s.shown.shape?.[p.id]?.tipCurl), row('Moved by neighbours', 'mm', 2, NaN, s.shown.shape?.[p.id]?.neighbourPush))),
      el('p', { class: 'hint', text: `Length drift ${num(p.spineDriftPercent, 3)}%. ${gap ? `Tightest gap ${num(gap.distance, 3)} mm, to ${gap.neighbour}.` : ''}${stale ? ' Measured on the last valid pose.' : ''}` }));
    } };
  }

  function update(s) {
    const k = [s.tab, s.tab === 'petal' ? s.selected : '', s.tab === 'ring' ? s.ring : '', s.docShape, s.tab === 'inspect' ? s.look : ''].join('|');
    if (k !== key) {
      const sameTab = key.split('|')[0] === s.tab, top = body.scrollTop;
      key = k; parts = builders[s.tab]();
      clear(body, parts.map((p) => (p instanceof Node ? p : p.node ?? null)));
      if (!sameTab) body.scrollTop = 0; else body.scrollTop = top;
      body.setAttribute('aria-labelledby', `tab-${s.tab}`);
    }
    for (const b of tabs.children) { const on = b.dataset.tab === s.tab; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
    for (const p of parts) p.update?.(s);
  }
  return { node, update };
}
