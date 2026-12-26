// "Measurements" tab: state of the leaf, messages, and requested against achieved values.
import { el, format, icon, select } from './controls.js';
import { explain, formWord, humanise, quantity, STATUS } from './words.js';

/** Plain steps of mesh detail; the core keeps the numbers. */
const DETAIL = [['standard', 'Standard', { scale: 1, maxVertices: 120000 }], ['fine', 'Fine', { scale: 1.4, maxVertices: 250000 }], ['veryfine', 'Very fine', { scale: 2, maxVertices: 500000 }]];
const samplingOf = (app) => ({ ...DETAIL[0][2], ...app.fixture.sampling, ...app.request.sampling });
const detailOf = (app) => { const s = samplingOf(app); return DETAIL.find(([, , d]) => d.scale === s.scale && d.maxVertices === s.maxVertices)?.[0] ?? 'own'; };
const setDetail = (app, key) => app.commit('Mesh detail', (r) => { r.sampling = { ...r.sampling, ...DETAIL.find(([k]) => k === key)[2] }; });
const finer = (app) => { const s = samplingOf(app); return DETAIL.find(([, , d]) => d.scale > s.scale && d.maxVertices > s.maxVertices) ?? null; };

export function measurePanel(app, { showProblem }) {
  const state = el('section.group.state');
  const messages = el('section.group', {});
  const table = el('section.group', {});
  const facts = el('dl.facts-list', {});
  const detail = select({ label: 'Mesh detail', name: 'mesh.detail', value: 'standard', options: DETAIL.map(([k, t]) => [k, t]), onChange: (k) => setDetail(app, k), hint: 'A finer mesh carries smaller relief. It takes longer to build and makes larger files.' });
  const mesh = el('section.group', {}, el('h3', { text: 'Mesh' }), detail, facts);
  const syncDetail = () => {
    const now = detailOf(app);
    detail.input.querySelector('[value=own]')?.remove();
    if (now === 'own') detail.input.append(el('option', { value: 'own', text: 'As set in the file', disabled: true }));
    detail.set(now);
  };
  const node = el('div.panel-body', { id: 'tab-measure', role: 'tabpanel', 'aria-labelledby': 'tab-measure-button' }, state, messages, table, mesh);

  const draw = () => {
    const a = app.attempt;
    if (!a || node.hidden) return;
    const s = STATUS[a.status] ?? STATUS['numerical-failure'];
    state.replaceChildren(el('h3', { text: 'State' }), el(`p.status-line.${a.status}`, {}, icon(s.icon), el('strong', { text: s.label })),
      el('p.hint', { text: a.live ? 'Shaping. The full checks run when you let go.' : `${s.text}${a.ok ? '' : ' The leaf shown is the last good one.'}` }));

    const shown = (a.diagnostics ?? []).filter((d) => d.severity !== 'info');
    const infos = (a.diagnostics ?? []).filter((d) => d.severity === 'info');
    messages.replaceChildren(el('h3', { text: 'Messages' }), ...(shown.length ? shown.slice(0, 12).map((d) => {
      const t = explain(d, app.layerName);
      const facts = d.observed != null || d.expected != null, next = ['UNDERSAMPLED', 'VERTEX_BUDGET'].includes(d.code) ? finer(app) : null;
      return el(`div.message.${d.severity}`, {}, el('strong', { text: t.title }), el('p', { text: t.body }),
        facts ? el('p.facts', { text: finding(d) }) : null,
        el('div.button-row', {},
          (a.ok || app.showsOwnLeaf) && (d.witness?.triangles?.length || d.witness?.vertices?.length) ? el('button.small', { type: 'button', text: 'Show on the leaf', onclick: () => showProblem(d) }) : null,
          next ? el('button.small', { type: 'button', 'data-action': 'finer', text: `Use a ${next[1].toLowerCase()} mesh`, onclick: () => setDetail(app, next[0]) }) : null));
    }) : [el('p.hint', { text: 'Nothing to report.' })]),
    infos.length ? el('details.fold', {}, el('summary', { text: `Notes (${infos.length})` }), ...infos.map((d) => el('p.hint', { text: explain(d, app.layerName).body }))) : '');

    const rows = Object.entries(a.metrics ?? {}).filter(([name]) => name !== 'vertices' && name !== 'triangles');
    const asked = rows.filter(([name]) => !LIMITS[last(name)]), limits = rows.filter(([name]) => LIMITS[last(name)]);
    table.replaceChildren(el('h3', { text: 'Asked for and measured' }), ...(rows.length
      ? [metricTable(['Quantity', 'Asked', 'Measured'], asked, app), limits.length ? el('h3.second', { text: 'Limits' }) : '', limits.length ? metricTable(['Check', 'Limit', 'Measured'], limits, app) : '']
      : [el('p.hint', { text: 'No measurements: nothing was built.' })]));

    const m = app.result?.mesh;
    if (m) {
      const moved = app.rebind?.from ? app.rebind.vertices : null, n = (x) => x.toLocaleString('en-GB');
      facts.replaceChildren(...[
        ['Points', n(m.positions.length / 3)],
        ['Triangles', n(m.indices.length / 3)],
        ...(moved ? [['Points kept by the last change', n(moved.kept)], ['Points added', n(moved.added)], ['Points removed', n(moved.removed)]] : []),
        ['Build time', `${format(app.result.timings?.generate ?? NaN, 0)} ms`],
        ['Check time', `${format(app.result.timings?.validate ?? NaN, 0)} ms`],
      ].flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })]));
    }
  };
  app.on('result', draw);
  app.on('request', syncDetail);
  node.redraw = draw;
  return node;
}

/** Metrics whose requested value is a limit rather than a wish. */
const LIMITS = {
  junctionOvershoot: { word: 'height where veins meet, in tallest veins', limit: 'at most' },
  sampling: { word: 'mesh edges across the finest detail', limit: 'at least' },
  offsetReach: { word: 'Relief divided by bend radius', limit: 'below' },
  selfIntersections: { word: 'Triangles passing through each other', limit: 'none' },
};
const WORDS = { maxRelief: 'Highest relief, all layers', relief: 'highest relief', count: 'side veins', angle: 'branch angle', spacing: 'spacing between veins', stemLength: 'Stem length' };
const last = (name) => name.split('.').at(-1);

function metricTable(heads, rows, app) {
  return el('table.metrics', {}, el('thead', {}, el('tr', {}, heads.map((text) => el('th', { scope: 'col', text })))),
    el('tbody', {}, rows.map(([name, m]) => {
      const limit = LIMITS[last(name)], units = limit ? '' : m.units;
      const want = limit?.limit === 'none' ? 'none' : m.requested == null ? '–' : `${limit ? `${limit.limit} ` : ''}${quantity(m.requested, units)}`;
      return el('tr', { title: m.note ?? null }, el('th', { scope: 'row', text: metricWord(name, app) }), el('td', { text: want }),
        el('td', { text: m.achieved == null ? 'not available' : limit?.limit === 'none' && m.achieved === 0 ? 'none' : quantity(m.achieved, units) }));
    })));
}

function metricWord(name, app) {
  const parts = name.split(/[.:/]/);
  const layer = app.request.layers.find((l) => parts.includes(l.id));
  const rest = parts.filter((p) => p !== layer?.id && p !== 'form' && p !== 'layers');
  const word = rest.length === 1 ? LIMITS[rest[0]]?.word ?? WORDS[rest[0]] ?? formWord(rest[0]) : rest.map(humanise).join(' ');
  return layer ? `${layer.name}: ${word.toLowerCase()}` : word;
}

/** "Found 0.4 mm, needed 5 mm", with long units given once. */
function finding({ observed, expected, units }) {
  const short = ['mm', 'deg', '%', '', undefined].includes(units), u = short ? units : '';
  return `Found ${quantity(observed, u, 2)}, needed ${quantity(expected, u, 2)}${short ? '' : ` (${units})`}.`;
}
