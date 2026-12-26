import { h, icon, segmented, slider, toggle, fmt } from './dom.js';
import { cssGradient, diverging, sequential, materialTints } from '../ramp.js';

export const BRUSH = {
  radius: { label: 'Radius', unit: 'du', min: 0.02, max: 0.6, step: 0.001, log: true, digits: 3 },
  strength: { label: 'Strength', unit: 'du', min: 0, max: 0.2, step: 0.001, digits: 3 },
  falloff: { label: 'Falloff', unit: '\u00d7 radius', min: 0.05, max: 1, step: 0.01, digits: 2 },
  spacing: { label: 'Spacing', unit: 'du', min: 0.01, max: 1, step: 0.001, log: true, digits: 3 },
};
const names = {
  'triangle-budget': 'Work triangles', 'intervals-per-wavelength': 'Intervals per wavelength', 'intervals-per-turn': 'Intervals per turn', topology: 'Topology failures', 'topology-class': 'Topology class',
  'geometric-error': 'Geometric error', 'normal-variation': 'Normal variation', contact: 'Contact class', 'contact-class': 'Contact class', silhouette: 'Silhouette change', 'branch-order': 'Branch order', 'display-triangles': 'Triangles',
};
export const checkLabel = (n) => names[n] ?? String(n).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.:]/g, ' ').replace(/^./, (c) => c.toUpperCase());
export const show = (v) => v === null || v === undefined ? 'n/a' : typeof v === 'number' ? fmt.num(v) : typeof v === 'string' ? v : typeof v === 'boolean' ? (v ? 'yes' : 'no') : Array.isArray(v) ? v.map(show).join(', ') : Object.entries(v).map(([k, x]) => `${k} ${show(x)}`).join(', ');
const STATUS = { ok: 'OK', infeasible: 'Infeasible', 'numerical-failure': 'Numerical failure', unverified: 'Unverified', 'invalid-input': 'Invalid input' };
export const statusName = (s) => STATUS[s] ?? s;

export function createInspector(app) {
  const c = app.commands;
  const group = (title, ...body) => { const head = h('h2', { text: title }); const el = h('section', { class: 'group-block', 'aria-label': title }, head, ...body); el.head = head; return el; };

  // ---- brush or selected stroke
  const sliders = Object.fromEntries(Object.entries(BRUSH).map(([key, o]) => [key, slider({ ...o, onInput: (v) => c.brushInput(key, v), onCommit: (v) => c.brushCommit(key, v) })]));
  const stamp = segmented('Stamp shape', [['dimple', 'Dimple'], ['ring', 'Ring']], c.setStamp);
  const stampRow = h('div', { class: 'row' }, h('span', { text: 'Shape' }), stamp);
  const strokeList = h('div', { class: 'strokes', role: 'group', 'aria-label': 'Strokes' });
  const brushNote = h('p', { class: 'note' });
  const brush = group('Brush', stampRow, ...Object.values(sliders), brushNote, strokeList);

  // ---- density and displays
  const budget = slider({ label: 'Budget', unit: 'tris', min: 1000, max: 600000, step: 500, log: true, digits: 0, onCommit: c.setBudget, title: 'Most triangles the working mesh may use' });
  const grow = toggle('Raise for new strokes', c.setGrow, 'When a painted stroke needs more triangles than the budget allows, raise the budget instead of refusing the stroke');
  const density = group('Density', budget, grow);
  const displays = Object.fromEntries(['A', 'B'].map((w) => [w, createDisplay(w)]));
  const displayGroup = group('Displays', displays.A.el, displays.B.el);

  function createDisplay(w) {
    const mode = segmented(`Display ${w} source`, [['work', 'Work', 'The working mesh at full budget'], ['proxy', 'Proxy', 'A lighter conforming subset of the working mesh'], ['uniform', 'Uniform', 'Uniform subdivision, for reference']], (v) => c.setDisplayMode(w, v));
    const triangles = slider({ label: 'Triangles', unit: 'tris', min: 200, max: 600000, step: 100, log: true, digits: 0, onCommit: (v) => c.setDisplaySpec(w, { mode: 'proxy', triangles: Math.round(v) }) });
    const level = slider({ label: 'Level', unit: 'splits', min: 0, max: 6, step: 1, digits: 0, onCommit: (v) => c.setDisplaySpec(w, { mode: 'uniform', level: Math.round(v) }) });
    const text = h('p', { class: 'verdict' });
    const inspect = h('button', { type: 'button', class: 'btn small', onclick: () => c.setPolicy(w, inspect.dataset.next) });
    const enough = h('button', { type: 'button', class: 'btn small', onclick: () => c.useMinimum(w) });
    const el = h('div', { class: `display ${w.toLowerCase()}` }, h('div', { class: 'row' }, h('b', { class: 'key', text: w }), mode), triangles, level, h('div', { class: 'verdict-row' }, text, enough, inspect));
    return {
      el,
      update(s) {
        const spec = s.request?.display?.[w], d = s.report?.displays?.[w];
        if (!spec) return;
        mode.setValue(spec.mode);
        triangles.hidden = spec.mode !== 'proxy'; level.hidden = spec.mode !== 'uniform';
        if (spec.mode === 'proxy') triangles.setValue(spec.triangles); if (spec.mode === 'uniform') level.setValue(spec.level);
        const bad = d && (d.rejected || d.rolledBack), forced = spec.policy === 'inspect';
        text.className = `verdict ${bad ? 'bad' : ''}`;
        const got = d?.achieved ? `${fmt.int(d.achieved.triangles)} triangles` : 'not built';
        if (s.stale) text.textContent = `${bad ? `Not accepted: ${shortReason(d)}. ` : ''}Showing the last valid mesh, ${fmt.int(s.counts?.[w]?.triangles)} triangles.`;
        else if (!d) text.textContent = 'Not built';
        else if (d.rolledBack) text.textContent = `Rejected: ${shortReason(d)}. Rolled back to ${d.achieved?.mode === 'work' ? 'the working mesh' : 'the last valid level'}, ${got}.${d.minTriangles ? ` At least ${fmt.int(d.minTriangles)} are needed.` : ''}`;
        else if (d.rejected) text.textContent = `${forced ? 'Rejected level shown for inspection' : 'Not accepted'}, ${got}: ${shortReason(d)}.`;
        else text.textContent = `Showing ${got}`;
        const least = bad && !s.stale && spec.mode === 'proxy' ? minimumFor(d) : 0;
        enough.hidden = !(least > spec.triangles && least <= (s.request.budget?.triangles ?? 0)); enough.textContent = `Use ${fmt.int(least)}`;
        inspect.hidden = !((bad && !s.stale) || spec.policy === 'inspect');
        inspect.dataset.next = spec.policy === 'inspect' ? 'enforce' : 'inspect';
        inspect.textContent = spec.policy === 'inspect' ? 'Enforce checks' : 'Inspect anyway';
      },
    };
  }

  // ---- requested and achieved
  const table = h('table', { class: 'checks' }), cols = h('colgroup', {}, h('col', { style: 'width:41%' }), h('col', { style: 'width:28%' }), h('col', { style: 'width:24%' }), h('col', { style: 'width:7%' }));
  const verdict = h('p', { class: 'overall' });
  const checksGroup = group('Requested and achieved', verdict, table);
  const showAll = h('button', { type: 'button', class: 'link', onclick: () => { expanded = !expanded; updateChecks(app.state); } });
  checksGroup.append(showAll);
  let expanded = false;

  function updateChecks(s) {
    const r = s.report;
    if (!r) return;
    verdict.className = `overall ${r.status}`;
    verdict.replaceChildren(h('b', { text: statusName(r.status) }), r.status === 'ok' ? '' : ` ${sentence(r.message)}.${s.stale ? ' The view keeps the last valid mesh.' : ''}`);
    const rows = [h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Check' }), h('th', { scope: 'col', text: 'Requested' }), h('th', { scope: 'col', text: 'Achieved' }), h('th', { scope: 'col' }, h('span', { class: 'sr', text: 'Result' }))))];
    let hidden = 0;
    const add = (title, list) => {
      if (!list?.length) return;
      const body = h('tbody', {}, title ? h('tr', { class: 'sub' }, h('th', { colspan: 4, scope: 'rowgroup', text: title })) : null);
      const seen = new Set();
      for (const k of list) {
        const key = checkLabel(k.name), repeat = k.pass === true && (seen.has(key) || k.name === 'topology-class');
        seen.add(key);
        if (repeat && !expanded) { hidden++; continue; }
        const state = k.pass === true ? 'ok' : k.pass === false ? (k.severity === 'target' ? 'missed' : 'bad') : 'unknown';
        const detail = [k.severity === 'target' && 'a target, not a requirement', k.pair, k.guarantee && `${k.guarantee}${k.samples ? `, ${fmt.int(k.samples)} samples` : ''}`, k.stroke && `stroke ${k.stroke}`, k.reference && `against ${k.reference}`, k.note, k.witness && `witness ${JSON.stringify(k.witness)}`].filter(Boolean).join('; ');
        body.append(h('tr', { class: state, title: detail },
          h('th', { scope: 'row' }, key, state === 'missed' ? h('span', { class: 'unit', text: ' target,' }) : null, k.unit && !/^(class|count|triangles|failures|intervals|changed rays|vertices|)$/.test(k.unit) ? h('span', { class: 'unit', text: ` ${k.unit}` }) : null),
          h('td', { text: show(k.requested) }), h('td', { text: show(k.achieved) }),
          h('td', { class: 'res' }, icon(state === 'missed' ? 'bad' : state, 13), h('span', { class: 'sr', text: { ok: 'met', bad: 'not met', missed: 'target not met', unknown: 'unverified' }[state] }))));
      }
      if (body.children.length > (title ? 1 : 0)) rows.push(body);
    };
    add('', r.checks);
    add('Display A', r.displays?.A?.checks);
    add('Display B', r.displays?.B?.checks);
    table.replaceChildren(cols, ...rows);
    showAll.hidden = !hidden && !expanded;
    showAll.textContent = expanded ? 'Show one row per check' : `Show ${hidden} more met`;
  }

  // ---- diagnostics
  const master = toggle('Diagnostics', c.setDiagnostics, 'Colour maps, borders and the hover readout (D)');
  const color = h('div', { class: 'choices', role: 'radiogroup', 'aria-label': 'Surface colour' }, [
    ['clay', 'Clay'], ['density', 'Density'], ['error', 'Error'], ['limit', 'True surface'], ['material', 'Material'],
  ].map(([v, t]) => h('button', { type: 'button', role: 'radio', 'data-value': v, 'aria-checked': 'false', onclick: () => c.setColor(v) }, t)));
  const legend = h('div', { class: 'legend' });
  const facts = h('dl', { class: 'facts' });
  const readout = h('dl', { class: 'facts readout' });
  const diagBody = h('div', { class: 'diag' }, color, legend, h('h3', { text: 'Under the cursor' }), readout, h('h3', { text: 'Last build' }), facts);
  const diagnostics = group('Diagnostics', diagBody);
  diagnostics.head.replaceWith(master);

  const el = h('aside', { class: 'inspector', id: 'inspector', 'aria-label': 'Inspector' },
    h('button', { type: 'button', class: 'sheet-close btn square', 'aria-label': 'Close the inspector', onclick: c.toggleInspector }, icon('close')),
    brush, density, displayGroup, checksGroup, diagnostics);

  return {
    el, sliders, budget, displays,
    update(s) {
      const sel = s.strokes?.find((k) => k.id === s.selected);
      brush.head.textContent = sel ? `Stroke ${sel.id}` : 'Brush';
      const values = sel ?? s.brush, kind = sel?.kind ?? s.tool;
      for (const k of Object.keys(BRUSH)) sliders[k].setValue(values[k]);
      stampRow.hidden = kind !== 'stamp';
      stamp.setValue(values.stamp ?? s.brush.stamp);
      brushNote.textContent = sel ? 'Sliders edit this stroke. Topology stays fixed until release.' : '';
      brushNote.hidden = !sel;
      strokeList.replaceChildren(...(s.strokes ?? []).map((k) => h('div', { class: 'stroke-row', 'data-on': k.id === s.selected ? '' : null },
        h('button', { type: 'button', class: 'pick', 'aria-pressed': String(k.id === s.selected), onclick: () => c.select(k.id === s.selected ? null : k.id) }, icon(k.kind, 14), h('span', { text: k.id }), h('span', { class: 'dim', text: `${k.kind === 'stamp' ? k.stamp ?? 'dimple' : k.kind}, r ${fmt.num(k.radius)}` })),
        h('button', { type: 'button', class: 'btn square small', 'aria-label': `Delete stroke ${k.id}`, title: 'Delete', onclick: () => c.removeStroke(k.id) }, icon('trash', 14)))));
      if (s.request) budget.setValue(s.request.budget?.triangles);
      grow.setValue(s.grow);
      displays.A.update(s); displays.B.update(s);
      updateChecks(s);
      master.setValue(s.diagnostics);
      diagBody.hidden = !s.diagnostics;
      for (const b of color.children) b.setAttribute('aria-checked', String(b.dataset.value === s.color));
      el.classList.toggle('open', s.inspector);
      el.inert = !s.inspector;
    },
    setLegend(l) {
      if (!l) { legend.replaceChildren(); return; }
      if (l.swatches) { legend.replaceChildren(h('div', { class: 'swatches' }, l.swatches.map(([i, name]) => h('span', {}, h('i', { style: `background:${materialTints[i % materialTints.length]}` }), name)))); return; }
      legend.replaceChildren(h('div', { class: 'legend-title', text: l.title }), h('div', { class: 'bar', style: `background:${cssGradient(l.diverging ? diverging : sequential)}` }),
        h('div', { class: 'ticks' }, l.ticks.map((t) => h('span', { text: t }))), ...(l.note ? [h('p', { class: 'note', text: l.note })] : []));
    },
    setFacts(list) { facts.replaceChildren(...list.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])); },
    setReadout(list) { readout.replaceChildren(...(list ?? [['Face', 'Point at the clay']]).flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])); },
  };
}
export const sentence = (t) => String(t ?? 'no reason given').trim().replace(/[.\s]+$/, '');

// One phrase per failed kind of check, with the worst figure; the table below lists every one.
export function shortReason(d) {
  const worst = new Map();
  for (const k of d.checks ?? []) {
    if (k.pass === true) continue;
    const old = worst.get(k.name), ratio = typeof k.achieved === 'number' && typeof k.requested === 'number' ? Math.abs(Math.log((k.achieved + 1e-9) / (k.requested + 1e-9))) : 0;
    if (!old || ratio > old.ratio) worst.set(k.name, { k, ratio });
  }
  if (!worst.size) return sentence(d.reason);
  return [...worst.values()].map(({ k }) => `${checkLabel(k.name).toLowerCase()} ${k.pass === null ? 'could not be checked' : `${show(k.achieved)}, requested ${show(k.requested)}${k.unit === 'px' ? ' px' : ''}`}`).join('; ');
}

// Feature sampling needs this many; silhouette and contact limits may need more, so there is a little headroom.
export const minimumFor = (d) => d?.minTriangles ? Math.ceil(d.minTriangles * 1.05 / 100) * 100 : 0;
