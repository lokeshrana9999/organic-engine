// Right panel: result, checks, section and correspondence tabs. Pure rendering from state.
import { h, num, show, withUnit, statusIcon, STATUS } from './format.js';
import { mapPlot } from './plots.js';

const yes = (ok, text) => h('span', { class: `verdict ${ok === null || ok === undefined ? 'skip' : ok ? 'pass' : 'fail'}` }, ok === null || ok === undefined ? 'not run' : text ?? (ok ? 'pass' : 'fail'));
const line = (label, value, verdict) => h('div', { class: 'kv' }, h('dt', {}, label), h('dd', {}, value, verdict));
const list = (...rows) => h('dl', { class: 'kvs' }, rows);
const section = (title, ...body) => h('section', { class: 'block' }, h('h3', {}, title), body);

const REPAIR_FOR = { WINDING_FLIPPED: ['winding', 'Repair winding'], UNITS_MISMATCH: ['units', 'Convert units'], HIDDEN_LID: ['lid', 'Remove hidden lid'] };

/** Repairs the user can choose for this failure: the case's own patch, or the matching opt-in. */
/** Rounding noise around zero reads as zero in the comparison table; drifts of fixed regions elsewhere stay exact. */
const tidy = (x) => (Math.abs(x) < 1e-9 ? 0 : x);

export function repairsFor(bench) {
  if (!bench.failed || !bench.defaults) return [];
  if (bench.caseInfo?.repair) {
    const { label, patch, ...rest } = bench.caseInfo.repair;
    const body = patch ?? rest;
    const known = Object.values(REPAIR_FOR).find(([key]) => body.repair?.[key]);
    return [{ label: label ?? (known ? known[1] : 'Apply suggested repair'), patch: body }];
  }
  const out = new Map();
  for (const { code } of bench.attempt.reasons) if (REPAIR_FOR[code]) out.set(code, { label: REPAIR_FOR[code][1], patch: { repair: { ...bench.request.repair, [REPAIR_FOR[code][0]]: true } } });
  return [...out.values()];
}

export function witnessChips(ids, { exists, locate, limit = 8 }) {
  if (!ids?.length) return null;
  const found = ids.filter(exists);
  return h('div', { class: 'chips' },
    h('span', {}, ids.length === 1 ? 'Witness' : `${ids.length} witnesses`),
    ids.slice(0, limit).map((id) => h('button', { type: 'button', class: 'chip', disabled: !exists(id), title: exists(id) ? 'Show in the view' : 'This ID is not in the mesh on screen', onclick: () => locate([id]) }, String(id))),
    ids.length > limit && h('span', {}, `+${ids.length - limit}`),
    found.length > 1 && h('button', { type: 'button', class: 'mini', onclick: () => locate(found) }, 'Show all'),
    !found.length && h('span', { class: 'muted' }, 'not in the mesh on screen'));
}

const reasonCard = (r, tools) => h('li', { class: 'reason' },
  h('div', { class: 'reason-code' }, r.code), h('p', {}, r.message),
  (r.expected !== undefined || r.observed !== undefined) && h('dl', { class: 'versus' },
    h('div', {}, h('dt', {}, 'Expected'), h('dd', {}, show(r.expected, r.unit))),
    h('div', {}, h('dt', {}, 'Observed'), h('dd', {}, show(r.observed, r.unit)))),
  witnessChips(r.witnessIds, tools));

export function resultTab(bench, tools) {
  const out = [], { attempt, visible: shown, failed, preview, mode } = bench;
  if (mode === 'snapshot') {
    out.push(h('div', { class: `status ${STATUS[shown.status]?.tone}` }, statusIcon(shown.status),
      h('div', {}, h('strong', {}, `Snapshot: ${STATUS[shown.status]?.label ?? shown.status}`), h('p', {}, 'Status as recorded in the file. Nothing was recomputed here.'))));
  } else if (attempt) {
    const meta = STATUS[attempt.status] ?? STATUS.unverified;
    const note = preview && attempt.status === 'unverified' ? 'Fast checks only while dragging. Self-intersection and solid wall are not checked until release.' : meta.note;
    out.push(h('div', { class: `status ${meta.tone}` }, statusIcon(attempt.status), h('div', {}, h('strong', {}, meta.label), h('p', {}, note))));
    const reasons = attempt.reasons ?? [];
    if (reasons.length && !(preview && attempt.status === 'unverified')) out.push(h('ul', { class: 'reasons' }, reasons.map((r) => reasonCard(r, tools))));
    const repairs = repairsFor(bench);
    if (repairs.length) out.push(h('div', { class: 'repair' }, repairs.map((r) => h('button', { type: 'button', class: 'primary', dataset: { action: 'repair' }, onclick: () => bench.repair(r.patch) }, r.label)), h('p', {}, 'Repairs run only when you choose them, and are listed below.')));
    if (attempt.repairs?.length) out.push(section('Repairs applied', h('ul', { class: 'plain' }, attempt.repairs.map((r) => h('li', {}, h('b', {}, r.code), ` ${r.message}`)))));
  }
  if (!shown) {
    out.push(h('p', { class: 'empty' }, 'There is no valid mesh for this input yet. The view shows the supplied parts, unmodified.'));
    return out;
  }
  const d = shown.diagnostics;
  if (d?.values) out.push(section(failed ? 'Requested and achieved, last valid mesh' : 'Requested and achieved',
    h('table', { class: 'values' },
      h('thead', {}, h('tr', {}, ['Quantity', 'Requested', 'Achieved', 'Drift'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, d.values.map((v) => h('tr', { class: v.ok === false ? 'off' : '' },
        h('th', { scope: 'row' }, v.label, v.unit && v.unit !== '–' && v.unit !== '-' ? h('small', {}, v.unit === 'deg' ? '°' : v.unit) : null),
        h('td', {}, num(tidy(v.requested))), h('td', {}, num(tidy(v.achieved))),
        h('td', {}, v.drift === null || v.drift === undefined ? '–' : v.drift < 5e-4 ? (v.drift === 0 ? '0%' : '<0.001%') : `${num(v.drift, 3)}%`, v.ok === false && h('span', { class: 'verdict fail' }, 'off')))))),
    h('p', { class: 'muted' }, 'Achieved values are measured again from the output triangles.')));
  const t = d?.topology;
  out.push(section('Lining surface', list(
    line('Vertices', num(t?.vertices ?? shown.mesh.vertexIds.length)), line('Triangles', num(t?.triangles ?? shown.mesh.triangles.length / 3)),
    line('Status', STATUS[shown.status]?.label ?? shown.status))));
  const solid = shown.solid, s = solid?.report;
  out.push(section('Solid wall', solid ? list(
    line('Status', s?.status ?? '–'), line('Closed shell', '', yes(s?.closed)),
    line('Volume', withUnit(s?.volume, 'mm³', 1)), line('Thinnest measured', withUnit(s?.minThicknessObserved, 'mm')),
    line('Inverted triangles', show(s?.inverted)),
    ...(s?.reasons ?? []).map((r) => line(r.code, r.message)),
  ) : h('p', { class: 'muted' }, shown.request?.wall?.mode === 'solid' ? 'Not built: the solid is skipped in fast validation.' : 'Not requested. Choose Solid wall to build it.')));
  return out;
}

export function checksTab(bench, tools) {
  const shown = bench.visible, d = shown?.diagnostics;
  if (!d) return [h('p', { class: 'empty' }, 'No diagnostics: there is no valid mesh.')];
  const { topology: t, geometry: g, probe: p, envelope: e } = d, out = [];
  const fast = shown.status === 'unverified' && bench.preview;
  if (fast) out.push(h('p', { class: 'muted' }, 'Fast checks only while dragging.'));
  const overlay = (key, text) => h('label', { class: 'check inline' }, h('input', { type: 'checkbox', checked: tools.overlays[key], onchange: (ev) => tools.setOverlay(key, ev.target.checked) }), text);
  const locate = (text, onclick) => h('button', { type: 'button', class: 'mini', onclick }, text);
  if (t) out.push(section('Boundary loops', list(
    line('Open loops', `${t.boundaryLoops}`, yes((t.boundaryLoopNames ?? []).length === t.boundaryLoops && !(t.boundaryLoopNames ?? []).includes('unknown'), (t.boundaryLoopNames ?? []).join(', '))))));
  if (t) out.push(section('Topology', list(
    line('Two faces per interior edge', '', yes(t.interiorEdgesOk)), line('Most faces on one edge', num(t.maxFacesPerEdge)),
    line('One fan per vertex', '', yes(t.oneFanPerVertex)), line('Consistent orientation', '', yes(t.orientationConsistent)),
    line('Duplicate faces', num(t.duplicateFaces)), line('Coincident vertices', num(t.coincidentVertices)),
    line('Components', num(t.components)), line('Euler number', num(t.euler)))));
  if (g) {
    out.push(section('Joins and tangents', list(
      line('Join angle, aperture', withUnit(g.joinAngleApertureDeg, 'deg', 2)), line('Join angle, mount', withUnit(g.joinAngleMountDeg, 'deg', 2)),
      line('Tangent error, aperture', withUnit(g.tangentErrorApertureDeg, 'deg', 2)), line('Tangent error, mount', withUnit(g.tangentErrorMountDeg, 'deg', 2)),
      line('Sharpest unintended turn', withUnit(g.sharpestUnintendedTurnDeg, 'deg', 2), g.sharpestEdgeIds?.length ? locate('Locate', () => tools.locate(g.sharpestEdgeIds, 'Sharpest turn')) : null)), overlay('tangents', 'Draw tangent arrows')));
    out.push(section('Loops and triangles', list(
      line('Signed area, aperture', withUnit(g.signedArea?.aperture, 'mm²', 2)), line('Signed area, mount', withUnit(g.signedArea?.mount, 'mm²', 2)),
      line('Smallest triangle quality', num(g.minQuality), g.minQualityTriangle >= 0 && g.minQualityTriangle !== null ? locate('Locate', () => tools.locateTriangle(g.minQualityTriangle)) : null),
      line('Self-intersections', g.selfIntersections === null || g.selfIntersections === undefined ? '' : num(g.selfIntersections), yes(g.selfIntersections === null || g.selfIntersections === undefined ? null : !g.selfIntersections)))));
    out.push(section('Fixed regions', list(
      line('Held-ring drift', withUnit(g.heldDrift, 'mm')), line('Pinned perimeter drift', withUnit(g.pinnedDrift, 'mm')),
      line('Dimple depth', withUnit(g.dimple?.depth, 'mm')), line('Dimple depth at rest', withUnit(g.dimple?.restDepth, 'mm')), line('Dimple stays blind', '', yes(g.dimple?.blind))),
    overlay('anchors', 'Draw pinned and held rings')));
  }
  if (p) out.push(section('Connectivity probe', list(
    line('Route', '', yes(p.open, p.open ? 'open' : 'blocked')), line('Triangles hit', num(p.hits?.length ?? 0)),
    line('Smallest clearance', withUnit(p.minClearance, 'mm')), line('Clearance needed', withUnit(p.requiredClearance, 'mm')),
    line('Sections checked', num(p.stations?.length ?? 0))), overlay('probe', 'Draw route and sections'),
  p.stations?.length ? h('details', {}, h('summary', {}, 'Section table'), h('table', { class: 'values' },
    h('thead', {}, h('tr', {}, ['#', 'Area mm²', 'Closed loops', 'Encloses route'].map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', {}, p.stations.map((s, i) => h('tr', {}, h('th', { scope: 'row' }, String(i + 1)), h('td', {}, num(s.area, 1)), h('td', {}, show(s.closedLoops)), h('td', {}, s.encloses ? 'yes' : 'no')))))) : null));
  if (e) out.push(section('Installation envelope', list(line('Inside the box', '', yes(e.ok)), line('Smallest margin', withUnit(e.margin, 'mm'), e.worstId !== undefined && e.worstId !== null ? locate('Locate', () => tools.locate([e.worstId], 'Closest to envelope')) : null)), overlay('envelope', 'Draw envelope')));
  return out;
}

export function mapTab(bench) {
  const model = bench.visible?.model, c = model?.correspondence;
  if (!c) return [h('p', { class: 'empty' }, 'No correspondence: there is no valid mesh.')];
  const series = [], pairs = (x) => (Array.isArray(x?.pairs) && x.pairs.length ? x.pairs : null);
  const identity = [[0, 0], [1, 1]];
  const arc = pairs(c.arc) ?? (c.selected === 'arc' ? c.pairs : identity), mono = pairs(c.monotone) ?? (c.selected === 'monotone' ? c.pairs : null);
  series.push({ name: 'Arc length', slot: 1, points: arc });
  if (mono) series.push({ name: 'Monotone', slot: 2, points: mono });
  const label = { arc: 'Arc length', monotone: 'Monotone' }[c.selected] ?? c.selected;
  const at = (points, x) => { let i = points.findIndex((q) => q[0] >= x); if (i < 1) return points[Math.max(i, 0)][1]; const [a, b] = [points[i - 1], points[i]]; return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0] || 1); };
  const out = [section('Correspondence map', h('p', { class: 'muted' }, 'Position along each loop, from its seam, as a share of loop length.'),
    mapPlot(series, { xLabel: 'aperture position', yLabel: 'tube position', yRange: [0, 1], aria: 'Correspondence from aperture position to tube position' }))];
  if (mono) out.push(section('Monotone minus arc length', mapPlot([{ name: 'Difference', slot: 2, points: mono.map(([x, y]) => [x, y - at(arc, x)]) }], { height: 150, xLabel: 'aperture position', yLabel: 'share of tube loop', aria: 'Difference between the monotone match and arc length' })));
  const cost = (x) => (x?.cost === undefined ? '–' : num(x.cost, 4));
  out.push(section('Selected map', list(line('Method', label), line('Distortion, arc length', cost(c.arc)), line('Distortion, monotone', cost(c.monotone)),
    line('Monotonic', '', yes(c.monotonic)), line('Monotonic in reverse', '', yes(c.reverse?.monotonic)), line('Forward and reverse disagree by', num(c.reverse?.maxDisagreement, 6)),
    line('Matched pairs', num(c.pairs?.length)), line('Bind revision', num(model.bindRevision)))));
  const tr = model.transition;
  if (tr) out.push(section('Transition', list(line('Vertex counts', (tr.counts ?? []).join(' → ')), line('Extraordinary vertices', num(model.extraordinary?.length ?? 0)),
    line('Curvature at transition', withUnit(tr.maxCurvatureAt, '1/mm', 4)), line('Tightest curvature', withUnit(tr.tightestCurvature, '1/mm', 4)))));
  return out;
}
