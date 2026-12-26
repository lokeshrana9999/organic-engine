// Verdict, event list and witness details. Renders a report, decides nothing.
import { CLASSES, CLASS_ORDER, severity } from './palette.js';
import { PATH_WORDS, VERDICTS, classLabel, codeWords, du, el, largestBreak, ms, num, percent, plural, verdictWord } from './format.js';

const $ = (id) => document.getElementById(id);
const PAGE = 120;
export const swatch = (cls) => el('i', { class: `swatch ${cls}`, 'aria-hidden': 'true' });

export class ReportPanel {
  /** Callbacks: onSelect(event), onFocusSeam(s, width), onZoom(), onClear(). */
  constructor(callbacks) {
    this.on = callbacks;
    this.shown = new Set(CLASS_ORDER);
    this.limit = PAGE;
    this.historyOpen = false;
  }

  /** state: { report, status: 'pending'|'done'|'failed', error, comparison, elapsed } */
  render(state) {
    this.state = state;
    this.limit = PAGE;
    this.#verdict();
    this.#filter();
    this.#events();
    this.select(null);
  }

  #verdict() {
    const { report: r, status, error, comparison, elapsed } = this.state, host = $('verdict-panel');
    const busy = el('div', { class: `busy ${status === 'pending' ? '' : 'idle'}` });
    host.setAttribute('aria-busy', String(status === 'pending'));
    if (status !== 'done' || !r) {
      const pending = status === 'pending';
      host.replaceChildren(el('div', { class: 'head' }, el('i', { class: 'sign' }), el('strong', { class: 'word', id: 'verdict-word' }, pending ? 'Inspecting' : 'Not verified')), busy,
        el('p', { class: 'say' }, pending ? 'No verdict yet for the mesh on screen.' : `The inspection did not finish: ${error}`), ...this.#match(comparison));
      return;
    }
    const v = VERDICTS[r.verdict] ?? { word: r.verdict, tone: 'invalid', text: '' };
    const c = r.coverage, p = r.path, n = r.counts ?? {}, t = r.topology ?? {};
    const seam = (text, s, width) => el('button', { type: 'button', class: 'quiet', title: 'Show in the magnifier', onclick: () => this.on.onFocusSeam(s, width) }, text);
    const row = (label, ...value) => el('tr', {}, el('th', { scope: 'row' }, label), el('td', { class: 'num' }, ...value));
    const yes = (ok, a, b) => el('span', { class: ok ? '' : 'no' }, ok ? a : b);
    const rows = [];
    if (c) {
      const g = largestBreak(c), f = typeof c.firstFailingStation === 'number' ? c.firstFailingStation : c.firstFailingStation?.s ?? null, end = c.endpoints ?? {};
      rows.push(row('Coverage', yes(c.fraction === 1, percent(c.fraction), percent(c.fraction)), ` of ${du(c.length)}`),
        row('Seam ends', ...(end.start && end.end ? ['both in contact'] : [yes(end.start, 'start in contact', 'start open'), ', ', yes(end.end, 'end in contact', 'end open')])),
        row('Largest break', g ? seam(`${du(g.length)}, s ${num(g.s0)} to ${num(g.s1)}${g.length > 0.999 * c.length ? ', the whole span' : g.nearEnd ? `, near the ${g.nearEnd}` : ''}`, (g.s0 + g.s1) / 2, g.length * 4) : 'none'),
        row('First failure', f === null ? 'none' : seam(`station s ${num(f)}`, f, g ? g.length * 4 : null)),
        row('Middle half', yes(c.middleHalf?.covered, 'in contact', 'not in contact throughout'), c.middleHalf?.covered ? `, narrowest ${du(c.middleHalf.minWidth)}` : ''),
        row('Contact area', `${num(c.totalArea)} du\u00b2`),
        row('Worst normal', c.worstNormalDot === null || c.worstNormalDot === undefined ? 'no contact' : yes(c.worstNormalDot <= -0.95, `dot ${num(c.worstNormalDot)}, limit \u22120.95`, `dot ${num(c.worstNormalDot)}, limit \u22120.95`)));
    }
    if (p) {
      const word = (x) => (typeof x === 'string' ? x : x?.status) ?? 'not run';
      rows.push(row('Path test', yes(p.status === 'sealed', PATH_WORDS.sealed, PATH_WORDS[p.status] ?? p.status), p.minClearance !== null && p.minClearance !== undefined && p.status === 'leak' ? `, narrowest clearance ${du(p.minClearance)}` : '',
        el('details', { class: 'more', open: this.historyOpen, ontoggle: (e) => { this.historyOpen = e.target.open; } }, el('summary', {}, `Refinement to depth ${p.depth ?? 0}`),
          el('ol', {}, (p.history ?? []).map((h) => el('li', {}, `Depth ${h.depth}: ${h.open} open, ${h.blocked} blocked, ${h.mixed} mixed, ${PATH_WORDS[h.status] ? { sealed: 'blocked', leak: 'route found', unresolved: 'undecided', 'not-run': 'not run' }[h.status] : h.status}`)),
            p.sides ? el('li', {}, `Side A: ${word(p.sides.A)}. Side B: ${word(p.sides.B)}.`) : null,
            p.unresolvedCells ? el('li', {}, `${plural(p.unresolvedCells, 'cell')} left undecided`) : null))));
    }
    rows.push(row('Pairs tested', plural(n.narrowPairs ?? 0, 'close pair')));
    const failures = r.numerical?.failures ?? [];
    rows.push(row('Numerics', failures.length ? el('span', { class: 'no' }, plural(failures.length, 'numerical failure')) : 'no numerical failure',
      failures.length ? el('ol', {}, failures.slice(0, 5).map((f) => el('li', {}, `${codeWords(f.code)}: ${f.message}${f.triangles?.length ? ` (triangles ${f.triangles.join(', ')})` : ''}`))) : ''));
    const odd = [['boundary edge', t.boundaryEdges], ['non-manifold edge', t.nonManifoldEdges], ['inconsistent edge', t.inconsistentEdges], ['degenerate triangle', t.degenerateTriangles], ['duplicate triangle', t.duplicateTriangles]].filter(([, k]) => k > 0).map(([w, k]) => plural(k, w));
    rows.push(row('Mesh', [plural(t.triangles ?? 0, 'triangle'), plural(t.components ?? 0, 'part'), ...odd].join(', ')));
    if (elapsed !== undefined && elapsed !== null) rows.push(row('Time', ms(elapsed)));
    const reasons = (r.reasons ?? []).slice(0, 4);
    host.replaceChildren(
      el('div', { class: 'head' }, el('i', { class: `sign ${v.tone}`, 'aria-hidden': 'true' }), el('strong', { class: 'word', id: 'verdict-word' }, v.word)), busy,
      el('p', { class: 'say' }, v.text), ...this.#match(comparison),
      ...(reasons.length ? [el('ul', { class: 'reasons', 'aria-label': 'Reasons' }, reasons.map((q) => el('li', {}, upper(q.message ?? codeWords(q.code)), q.count > 1 ? ` (${q.count.toLocaleString('en-US')})` : '')))] : []),
      el('table', { class: 'facts' }, el('tbody', {}, rows)));
  }

  #match(c) {
    if (!c) return [];
    const state = c.state === 'match' ? ['badge good', 'Matches'] : c.state === 'mismatch' ? ['badge bad', 'Differs'] : ['badge pend', 'Not compared'];
    return [el('div', { class: 'match' }, `Expected ${verdictWord(c.expected).toLowerCase()}${c.observed ? `, observed ${verdictWord(c.observed).toLowerCase()}` : ''} `, el('span', { class: state[0] }, state[1]),
      c.note ? el('div', { class: 'small muted' }, c.note) : null)];
  }

  #filter() {
    const events = this.state.report?.events ?? [], count = {};
    for (const e of events) count[e.class] = (count[e.class] ?? 0) + 1;
    // Totals from the report where it has them: separated events are listed only up to a limit.
    const total = this.state.report?.counts ?? {}, names = { crossing: 'crossing', 'invalid-coincidence': 'invalidCoincidence', unresolved: 'unresolved', 'allowed-contact': 'allowedContact', separated: 'separated' };
    for (const cls of CLASS_ORDER) count[cls] = total[names[cls]] ?? count[cls];
    $('event-filter').replaceChildren(...CLASS_ORDER.map((cls) => el('button', { type: 'button', 'aria-pressed': String(this.shown.has(cls)), onclick: (e) => {
      if (this.shown.has(cls)) this.shown.delete(cls); else this.shown.add(cls);
      e.currentTarget.setAttribute('aria-pressed', String(this.shown.has(cls)));
      this.limit = PAGE; this.#events();
    } }, swatch(cls), `${CLASSES[cls].label} ${(count[cls] ?? 0).toLocaleString('en-US')}`)));
  }

  #events() {
    const all = this.state.report?.events ?? [];
    const length = this.state.report?.coverage?.length ?? Infinity;
    const place = (e) => { const s = e.s ? (e.s[0] + e.s[1]) / 2 : Infinity; return s < 0 || s > length ? 1e6 + Math.abs(s) : s; }; // along the seam, then beyond it
    // A sub-tolerance gap is the most telling separated event, so it leads its class.
    this.rows = all.filter((e) => this.shown.has(e.class)).sort((a, b) => severity(a.class) - severity(b.class) || (b.code === 'sub-tolerance-gap') - (a.code === 'sub-tolerance-gap') || place(a) - place(b));
    $('events-count').textContent = all.length ? `${this.rows.length.toLocaleString('en-US')} listed` : '';
    const items = this.rows.slice(0, this.limit).map((e) => el('li', {}, el('button', { type: 'button', dataset: { event: String(e.id) }, onclick: () => this.on.onSelect(e) },
      swatch(e.class), el('span', {}, sentence(e)), el('span', { class: 'num' }, e.s ? `s ${num((e.s[0] + e.s[1]) / 2, 3)}` : 'off seam'))));
    if (this.rows.length > this.limit) items.push(el('li', { class: 'more' }, el('button', { type: 'button', onclick: () => { this.limit += PAGE * 4; this.#events(); this.#current(); } }, `Show more (${(this.rows.length - this.limit).toLocaleString('en-US')} left)`)));
    if (!items.length) items.push(el('li', { class: 'none' }, this.state.status === 'done' ? (all.length ? 'All classes are switched off.' : 'No events near the seam.') : ''));
    $('event-list').replaceChildren(...items);
  }

  #current() {
    for (const b of document.querySelectorAll('#event-list [aria-current]')) b.removeAttribute('aria-current');
    if (!this.selected?.event) return;
    const b = document.querySelector(`#event-list [data-event="${CSS.escape(String(this.selected.event.id))}"]`);
    b?.setAttribute('aria-current', 'true');
    b?.scrollIntoView({ block: 'nearest' });
  }

  /** `selection`: { event } or { triangle, class, cell } plus `describe(tri)`; null clears. */
  select(selection) {
    this.selected = selection;
    this.#current();
    const host = $('witness');
    host.hidden = !selection;
    if (!selection) { host.replaceChildren(); return; }
    const { event: e, triangles, describe, cell } = selection;
    const row = (label, ...v) => el('tr', {}, el('th', { scope: 'row' }, label), el('td', { class: 'num' }, ...v));
    const rows = triangles.map((t, i) => { const d = describe(t); return row(triangles.length > 1 ? `Triangle ${i + 1}` : 'Triangle', `${t}, ${d.material}${d.id !== null && d.id !== t ? ` (ID ${d.id})` : ''}`); });
    const range = (q) => (q[0] === q[1] ? num(q[0]) : `${num(q[0])} to ${num(q[1])}`);
    if (e) {
      rows.push(row('Gap', du(e.gap)), row('Area', e.area === null || e.area === undefined ? 'n/a' : `${num(e.area)} du\u00b2`), row('Normal dot', num(e.normalDot)));
      if (e.s) rows.push(row('Along seam', `s ${range(e.s)}`));
      if (e.t) rows.push(row('Across', `t ${range(e.t)}`));
      if (e.adjacency && e.adjacency !== 'none') rows.push(row('Shared', `${e.adjacency} of the mesh`));
    } else if (cell) rows.push(row('Covered', percent(cell.coveredFraction)), row('Clearance', du(cell.clearance)));
    host.replaceChildren(
      el('header', {}, el('span', { class: 'key' }, swatch(e?.class ?? selection.class ?? 'separated'), el('h2', {}, e ? sentence(e) : `${selection.class ? classLabel(selection.class) : 'No event'} on this triangle`))),
      el('table', { class: 'facts small' }, el('tbody', {}, rows)),
      el('div', { class: 'row' }, el('button', { type: 'button', id: 'zoom-witness', onclick: () => this.on.onZoom() }, 'Zoom to witness'), el('button', { type: 'button', onclick: () => this.on.onClear() }, 'Clear')));
  }
}

const upper = (t) => t.charAt(0).toUpperCase() + t.slice(1);
function sentence(e) {
  const code = codeWords(e.code);
  return code && code.toLowerCase() !== classLabel(e.class).toLowerCase() ? `${classLabel(e.class)}: ${code}` : classLabel(e.class);
}
