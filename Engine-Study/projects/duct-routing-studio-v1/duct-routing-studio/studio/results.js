// Lock and result strip: status, requested against achieved, and which lock is in the way.
import { button, fmt, h, stationText } from './dom.js';
import { plainLock, remedies } from './locks.js';

const goalOf = (r, name) => r.goals.find((g) => g.name === name);

export function createResults(app, host, { showLock }) {
  const status = h('div', { class: 'status' }), table = h('table', { class: 'figures' }), advice = h('div', { class: 'advice' });
  host.append(status, table, advice);

  function update(change) {
    if (!['design', 'explained'].includes(change.kind)) return;
    const { attempt } = app.session, { stale } = app, { request } = app.doc, shown = app.valid.result, a = shown.achieved, word = attempt.status.replace('-', ' ');
    // A refused attempt that was built has goals of its own, but the achieved row belongs to the duct on display.
    status.replaceChildren(
      h('p', { class: `chip ${attempt.status === 'ok' ? 'ok' : 'bad'}` }, word),
      h('ul', { class: 'goals', 'aria-label': stale ? 'Goals of the last valid result' : 'Goals' }, shown.goals.map((g) => h('li', { class: g.verdict === 'pass' ? '' : 'missed' }, h('span', {}, `${g.name[0].toUpperCase()}${g.name.slice(1)}`), h('b', {}, g.verdict === 'pass' ? 'met' : g.verdict === 'fail' ? 'missed' : g.verdict)))),
    );

    const clearance = goalOf(shown, 'clearance'), perimeter = goalOf(shown, 'perimeter'), area = goalOf(shown, 'minimum area'), lock = request.route.lengthLock, missed = (g) => g && g.verdict !== 'pass';
    const blamed = stale ? attempt.issues[0].locks : [], refusedStation = blamed.map((l) => /^station (\S+) perimeter$/.exec(l)?.[1]).find(Boolean);
    const at = refusedStation === undefined ? perimeter.witness.station : Number(refusedStation), k = a.stations.findIndex((st) => st.s === at), bend = a.minimumBendRadius.value;
    // Title, unit, requested, achieved, then whether each of the two is at fault.
    const columns = [
      ['Length', 'du', lock.enabled ? fmt(lock.target) : 'free', fmt(a.length.smooth), blamed[0] === 'length', false],
      [`Perimeter, s\u00a0${stationText(at)}`, 'du', fmt(request.stations[k].perimeter), fmt(a.stations[k].smooth.perimeter), refusedStation !== undefined, missed(perimeter)],
      ['Clearance', 'du', app.doc.fixture.obstacle ? `\u2265 ${fmt(request.requirements.clearance)}` : 'no beam', clearance ? fmt(clearance.achieved) : 'no beam', false, missed(clearance)],
      ['Min area', 'du²', request.requirements.minArea === null ? 'no goal' : `\u2265 ${fmt(request.requirements.minArea)}`, fmt(Math.min(...a.series.area)), blamed.includes('minimum area'), missed(area)],
      ['Min bend radius', 'du', 'no goal', bend === null ? 'straight' : fmt(bend), false, false],
    ];
    const row = (name, i) => h('tr', {}, h('th', { scope: 'row' }, name), columns.map((c) => h('td', { class: c[i + 2] ? 'missed' : '' }, c[i], /\d/.test(c[i]) && h('span', { class: 'unit' }, ` ${c[1]}`))));
    table.replaceChildren(
      h('thead', {}, h('tr', {}, h('td'), columns.map((c) => h('th', { scope: 'col' }, c[0])))),
      h('tbody', {}, row('Requested', 2), row(stale ? 'Last valid' : 'Achieved', 3)),
    );
    writeAdvice();
  }

  function writeAdvice() {
    const { state, value } = app.explanation, issue = app.session.attempt.issues[0];
    host.classList.toggle('conflict', state !== 'none');
    if (state === 'none') { advice.replaceChildren(h('p', { class: 'quiet' }, 'No lock is in the way.')); return; }
    const cause = value?.cause ?? issue?.locks[0], words = value?.suggest ?? issue?.suggest;
    const others = value?.trials?.filter((t) => t.resolves && t.lock !== cause && t.change).map((t) => t.change) ?? [];
    const actions = remedies(app).map((r) => button(r.label, () => app.edit(r.apply)));
    advice.replaceChildren(
      h('div', { class: 'cause-line' }, h('b', { class: 'cause' }, cause ? `${value && !value.cause ? 'Involves' : 'In the way'}: ${plainLock(cause)}` : state === 'working' ? 'Finding the lock in the way' : 'More than one lock is involved'), cause && button('Show control', () => showLock())),
      h('p', {}, state === 'working' ? 'Releasing one lock at a time.' : plainAdvice(words, issue), others.length ? ` Or ${others.join(', or ')}.` : ''),
      h('div', { class: 'actions' }, actions),
    );
  }
  app.subscribe(update);
  update({ kind: 'design' });
}

/** The core's suggestion without its lock prefix, or our own words where it names adapter fields. */
function plainAdvice(words, issue) {
  if (words && !words.includes('adapters.')) return words.replace(/^Release \w+: (\w)/, (_, c) => c.toUpperCase());
  if (/ loop$/.test(issue?.locks[0] ?? '')) return 'The flange loop is fixed. Choose one, or undo:';
  return issue ? `Involves: ${issue.locks.map(plainLock).join(', ')}.` : '';
}
