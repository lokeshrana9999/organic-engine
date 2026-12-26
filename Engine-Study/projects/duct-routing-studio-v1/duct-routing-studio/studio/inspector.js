// Right-hand inspector: every design parameter, grouped, with the conflicting lock marked in place.
import { REGIONS, moveFlange } from '../core/index.js';
import { button, fmt, h, pair, segmented, stationText, toggle } from './dom.js';
import { createSectionEditor } from './section-editor.js';
import { lockTarget, lockedBy } from './locks.js';

const AXES = ['x', 'y', 'z'];
const DIRECTIONS = [['0,0,-1', 'Down', '-z'], ['0,0,1', 'Up', '+z'], ['0,1,0', '+y'], ['0,-1,0', '\u2212y']];
const SAMPLINGS = [20, 40, 80, 160], AROUND = [32, 64, 128];

export function createInspector(app, host) {
  const request = () => app.doc.request, fixture = () => app.doc.fixture, parts = [], sections = [];
  const use = (part) => { parts.push(part); return part.el; };
  const note = (text) => { const el = h('p', { class: 'note' }); parts.push({ update() { const t = text(); el.hidden = !t; el.replaceChildren(t ?? ''); } }); return el; };
  const row = (label, options) => use(pair({ app, label, ...options }));
  const group = (title, lock, ...children) => h('div', { class: 'group', role: 'group', 'aria-label': title, 'data-lock': lock }, h('h3', {}, title), children);
  const choice = (label, options, get, set) => h('div', { class: 'row wide' }, h('span', { class: 'label' }, label), use(segmented({ label, options, get, set })));
  const section = (id, title, short, ...children) => { const el = h('section', { id: `in-${id}`, 'aria-labelledby': `in-${id}-h` }, h('h2', { id: `in-${id}-h`, tabindex: -1 }, title), children); sections.push({ short, el }); return el; };

  const lock = () => request().route.lengthLock, sectionEditor = createSectionEditor(app);
  parts.push(sectionEditor);

  const vector = (name, min, max, get, set) => AXES.map((a, k) => row(`${name} ${a}`, { min: min[k], max: max[k], get: () => get()[k], set: (doc, v) => set(doc, k, v) }));

  const route = section('route', 'Route', 'Route',
    group('Handles', 'handles',
      [0, 1].map((i) => vector(`H${i + 1}`, [-2, -4, -4], [12, 4, 4], () => request().route.handles[i], (doc, k, v) => { doc.request.route.handles[i][k] = v; })),
      note(() => {
        const { shift, achieved } = app.valid.result.achieved.handles;
        return Math.abs(shift) < 1e-9 || app.stale ? null : `The length lock slides both handles ${fmt(shift)} du. Achieved H1 ${achieved[0].map((v) => fmt(v, 2)).join(', ')} and H2 ${achieved[1].map((v) => fmt(v, 2)).join(', ')}.`;
      })),
    group('Tangent lengths', 'tangent lengths',
      ['Inlet', 'Outlet'].map((name, i) => row(`${name} length`, { min: 0.05, max: 6, get: () => request().route.tangentLengths[i], set: (doc, v) => { doc.request.route.tangentLengths[i] = v; } }))),
    group('Length lock', 'length',
      h('div', { class: 'row wide' }, use(toggle({ label: 'Hold the route length', get: () => lock().enabled, set: (v) => app.edit((doc) => { doc.request.route.lengthLock.enabled = v; }) }))),
      row('Target', { min: 8, max: 16, get: () => lock().target, set: (doc, v) => { doc.request.route.lengthLock.target = v; } }),
      choice('Slack goes', DIRECTIONS, () => lock().direction.join(), (v) => app.edit((doc) => { doc.request.route.lengthLock.direction = v.split(',').map(Number); })),
      note(() => { const a = app.valid.result.achieved; return `${app.stale ? 'Last valid' : 'Achieved'} ${fmt(a.length.smooth)} du. Chord ${fmt(a.chord)} du. Handles alone would give ${fmt(a.length.unlocked)} du.`; })));

  const sectionPart = section('section', 'Section', 'Section', sectionEditor.el);

  const twist = section('twist', 'Twist', 'Twist', group('Twist from the rotation-minimizing frame', 'twist',
    [1, 2, 3, 4].map((k) => row(k === 4 ? 'Outlet twist' : `Station ${stationText(request().stations[k].s)}`, { unit: '°', min: -180, max: 180, step: 1, get: () => request().twist.stationsDeg[k], set: (doc, v) => { doc.request.twist.stationsDeg[k] = v; } })),
    note(() => { const c = app.valid.result.achieved.twist.outletCorrectionDeg; return Math.abs(c) < 1e-6 ? 'The inlet mark is zero twist.' : `The outlet mark adds ${fmt(c, 2)}° of twist along the duct.`; })));

  const cover = () => request().outlet.cover, coverRow = (label, lockName, get, set, options) => row(label, { lock: lockName, get: () => get(cover()), set: (doc, v) => set(doc.request.outlet.cover, v), ...options });
  const coverRows = h('div', {},
    coverRow('Offset', 'cover offset', (c) => c.offset, (c, v) => { c.offset = v; }, { min: 0.02, max: 2 }),
    coverRow('Tilt about crown', 'cover tilt', (c) => c.tiltDeg[0], (c, v) => { c.tiltDeg[0] = v; }, { min: -60, max: 60, step: 1, unit: '°' }),
    coverRow('Tilt about right', 'cover tilt', (c) => c.tiltDeg[1], (c, v) => { c.tiltDeg[1] = v; }, { min: -60, max: 60, step: 1, unit: '°' }),
    coverRow('Shift to crown', 'cover lateral', (c) => c.lateral[0], (c, v) => { c.lateral[0] = v; }, { min: -0.6, max: 0.6 }),
    coverRow('Shift to right', 'cover lateral', (c) => c.lateral[1], (c, v) => { c.lateral[1] = v; }, { min: -0.6, max: 0.6 }),
    coverRow('Shoulder scale', 'shoulder scale', (c) => c.shoulderScale, (c, v) => { c.shoulderScale = v; }, { min: 0.3, max: 1.2, unit: '×' }),
    coverRow('Closure height', 'closure height', (c) => c.closureHeight, (c, v) => { c.closureHeight = v; }, { min: 0.02, max: 1.5 }));
  parts.push({ update() { coverRows.hidden = request().outlet.mode !== 'cover'; } });
  const outlet = section('outlet', 'Outlet', 'Outlet', group('Outlet end', 'cover',
    choice('Outlet is', [['open', 'Open'], ['cover', 'Covered']], () => request().outlet.mode, (v) => app.edit((doc) => { doc.request.outlet.mode = v; }, { rebind: true })), coverRows,
    note(() => { const d = app.valid.result.achieved.declaredTopology; return `Declared: ${d.boundaryLoops} boundary loops, ${d.openApertures} open aperture${d.openApertures === 1 ? '' : 's'}, ${d.components} component${d.components === 1 ? '' : 's'}.${d.contacts.length ? ' The cover rim touches the outlet and is not welded to it.' : ''}`; })));

  const beam = () => fixture().obstacle, beamRows = h('div', {},
    group('Beam position', 'obstacle', vectorOr('Centre', [0, -4, -4], [10, 4, 4], 'center')),
    group('Beam size', 'beam size', vectorOr('Size', [0.1, 0.1, 0.1], [4, 10, 4], 'size'), row('Yaw', { unit: '°', min: -90, max: 90, step: 1, get: () => beam()?.yawDeg ?? 0, set: (doc, v) => { doc.fixture.obstacle.yawDeg = v; } })),
    button('Remove the beam', () => app.edit((doc) => { doc.fixture.obstacle = null; })));
  function vectorOr(name, min, max, key) { return vector(name, min, max, () => beam()?.[key] ?? [0, 0, 0], (doc, k, v) => { doc.fixture.obstacle[key][k] = v; }); }
  const noBeam = h('div', {}, h('p', { class: 'note' }, 'This design has no beam.'), button('Add a beam', () => app.edit((doc) => { doc.fixture.obstacle = { name: 'beam', center: [5, 0, 0.5], size: [0.8, 5, 0.9], yawDeg: 0 }; })));
  parts.push({ update() { beamRows.hidden = !beam(); noBeam.hidden = Boolean(beam()); } });
  const beamPart = section('beam', 'Beam', 'Beam', beamRows, noBeam,
    row('Clearance', { lock: 'clearance goal', min: 0, max: 1, get: () => request().requirements.clearance, set: (doc, v) => { doc.request.requirements.clearance = v; } }),
    h('p', { class: 'note' }, 'Required gap between wall and beam. It is a goal, not a wall thickness.'));

  const outletOrigin = () => fixture().flanges.outlet.origin;
  const fixed = [[null, 'Fixed loop'], ['recut-loop', 'Recut'], ['from-loop', 'From loop']];
  const adapter = (label, side, key, options) => h('div', { 'data-lock': `${side} loop` }, choice(label, options, () => request().adapters[side][key], (v) => app.edit((doc) => { doc.request.adapters[side][key] = v; })));
  const flanges = section('flanges', 'Flanges', 'Flanges',
    group('Outlet flange position', 'outlet flange', vector('Outlet', [4, -4, -4], [16, 4, 4], outletOrigin, (doc, k, v) => { const { flanges: f } = doc.fixture, to = f.outlet.origin.slice(); to[k] = v; f.outlet = moveFlange(f.outlet, to); })),
    group('Adapters', 'adapters', adapter('Inlet', 'inlet', 'station', fixed), adapter('Outlet', 'outlet', 'station', fixed),
      adapter('Outlet mark', 'outlet', 'phase', [[null, 'Must match'], ['twist', 'Turn duct'], ['relabel', 'Move seam']]),
      note(() => { const used = app.valid.result.adaptersApplied; return used.length ? `In use: ${used.map((a) => `${a.flange} ${a.adapter} ${a.value}`).join(', ')}.` : 'None in use. A mismatch with a flange is refused until you choose one.'; })));

  const minArea = () => request().requirements.minArea;
  const areaRow = h('div', {}, row('Minimum area', { lock: 'minimum area', unit: 'du²', min: 0.1, max: 2, get: () => minArea() ?? 1, set: (doc, v) => { doc.request.requirements.minArea = v; } }));
  parts.push({ update() { areaRow.hidden = minArea() === null; } });
  const pick = (label, list, key) => {
    const select = h('select', { 'aria-label': label, onchange: () => { const v = Number(select.value); app.edit((doc) => { doc.request.sampling[key] = v; }, { rebind: true }); } }, list.map((v) => h('option', { value: v }, String(v))));
    parts.push({ update() { const v = String(request().sampling[key]); if (![...select.options].some((o) => o.value === v)) select.append(h('option', { value: v }, v)); select.value = v; } });
    return h('div', { class: 'row wide' }, h('span', { class: 'label' }, label), select);
  };
  const hold = section('hold', 'Hold and mesh', 'Hold',
    h('div', { 'data-lock': 'hold' }, choice('Hold', [['perimeter', 'Perimeter'], ['area', 'Area']], () => request().hold, (v) => app.edit((doc) => { doc.request.hold = v; }))),
    h('div', { class: 'row wide' }, use(toggle({ label: 'Set a minimum area goal', get: () => minArea() !== null, set: (v) => app.edit((doc) => { doc.request.requirements.minArea = v ? 1 : null; }) }))), areaRow,
    group('Mesh sampling', 'connectivity', pick('Along the duct', SAMPLINGS, 'stations'), pick('Around the wall', AROUND, 'around'),
      note(() => {
        const { mesh, rebind } = app.valid.result, t = mesh.topology;
        return `${t.vertexCount.toLocaleString('en')} vertices, ${(mesh.indices.length / 3).toLocaleString('en')} triangles in ${t.patches.length} of ${Object.keys(REGIONS).length} region types.${rebind ? ` Last rebind kept ${rebind.kept.toLocaleString('en')} vertex IDs, added ${rebind.added.toLocaleString('en')}, dropped ${rebind.removed.toLocaleString('en')}.` : ' Connectivity stays fixed during edits.'}`;
      })));

  const index = h('nav', { class: 'index', 'aria-label': 'Inspector sections' }, sections.map((s) => { s.link = button(s.short, () => reveal(s.el)); return s.link; }));
  const body = h('div', { class: 'inspector-body' }, route, sectionPart, twist, outlet, beamPart, flanges, hold);
  host.append(index, body);
  const reveal = (el) => { body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - 8; };

  /** Mark the controls of the conflicting lock, its section in the index and its station tab. */
  function markLocks() {
    const targets = lockedBy(app).map(lockTarget), keys = new Set(targets.flatMap((t) => t.keys)), stations = new Set(targets.flatMap((t) => t.stations));
    for (const el of body.querySelectorAll('[data-lock]')) el.classList.toggle('in-the-way', keys.has(el.dataset.lock));
    [...sectionEditor.tabs.children].forEach((b, k) => b.classList.toggle('in-the-way', stations.has(k)));
    for (const s of sections) s.link.classList.toggle('in-the-way', Boolean(s.el.querySelector('.in-the-way')));
  }
  function showLock() {
    const target = lockedBy(app).map(lockTarget).find((t) => t.stations.length);
    if (target && !target.stations.includes(app.selected)) app.select(target.stations[0]);
    const el = body.querySelector('.in-the-way');
    if (el) { reveal(el); el.querySelector('input[type="text"], button')?.focus({ preventScroll: true }); }
  }
  function update(change) {
    if (['design', 'select'].includes(change.kind)) for (const p of parts) p.update();
    if (change.kind !== 'cut') markLocks();
    if (change.kind === 'step') { const el = body.querySelector('.in-the-way'); if (el) reveal(el); else reveal(app.selected === 2 && app.origin.step === 2 ? sectionPart : app.origin.step === 3 ? outlet : route); }
  }
  app.subscribe(update);
  update({ kind: 'design' });
  return { showLock };
}
