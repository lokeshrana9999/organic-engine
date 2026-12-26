// Interval check: what happens between two poses, not only at them.
import { build, motionKeyframes } from '../src/build/index.js';
import { INTERVAL_STATES, codeWords, du, el, ms, num, plural } from './format.js';
import { Lane } from './engine.js';

const WORDS = { clear: 'Clear throughout', 'allowed-contact': 'Contact, no crossing', fault: 'Fault during the motion', unresolved: 'Not resolved' };
const MOTIONS = [['built', 'As built, piecewise straight'], ['linear', 'One straight line between the ends'], ['none', 'Not declared']];

/** Straight-line position between the two frames around t. Frames themselves are returned untouched. */
export function frameAt(frames, t) {
  const exact = frames.find((f) => f.t === t);
  if (exact) return exact.snapshot;
  let i = 1;
  while (i < frames.length - 1 && t > frames[i].t) i++;
  const a = frames[i - 1], b = frames[i], k = (t - a.t) / (b.t - a.t);
  const p = a.snapshot.arrays.positions.data, q = b.snapshot.arrays.positions.data, out = new Float64Array(p.length);
  for (let j = 0; j < p.length; j++) out[j] = p[j] === q[j] ? p[j] : p[j] + (q[j] - p[j]) * k;
  const s = a.snapshot;
  return { ...s, arrays: { ...s.arrays, positions: { ...s.arrays.positions, data: out } } };
}

export class IntervalPanel {
  /** Callbacks: request() -> { request, fixture }, policy(), onPreview({ snapshot, t, name } | null), onSelect(triangles, t). */
  constructor(host, fixtures, callbacks) {
    this.host = host;
    this.fixtures = fixtures;
    this.on = callbacks;
    this.lane = new Lane({ onBusy: (busy) => this.#busy(busy), patience: 0 });
    this.source = el('select', { onchange: () => this.#pickSource() }, el('option', { value: '' }, 'Generator travel'), el('optgroup', { label: 'Motion fixtures' }, fixtures.map((f) => el('option', { value: f.id }, f.title))));
    const entry = (value) => el('input', { type: 'text', inputmode: 'decimal', value, autocomplete: 'off' });
    this.from = entry('0.3'); this.to = entry('0.7');
    this.motion = el('select', { title: 'What is known about the path between the poses' }, MOTIONS.map(([v, l]) => el('option', { value: v }, l)));
    this.travel = [el('label', {}, 'Approach from', this.from), el('label', {}, 'to', this.to), el('label', {}, 'Motion', this.motion)];
    this.go = el('button', { type: 'button', class: 'primary', id: 'interval-run', onclick: () => this.run() }, 'Check interval');
    this.stop = el('button', { type: 'button', hidden: true, onclick: () => { this.lane.cancel(); this.say('Cancelled.'); } }, 'Cancel');
    this.note = el('p', { class: 'status', role: 'status' });
    this.out = el('div', { class: 'interval-out' });
    host.append(el('div', { class: 'setup' }, el('label', {}, 'Between', this.source), ...this.travel, this.go, this.stop), this.note, this.out);
    this.#pickSource();
  }

  say(...parts) { this.note.replaceChildren(...parts); }
  #busy(busy) { this.stop.hidden = !busy; this.go.disabled = busy; }

  #pickSource() {
    const f = this.fixtures.find((x) => x.id === this.source.value);
    for (const n of this.travel) n.hidden = !!f;
    this.clear();
    const m = f?.interval.motion;
    this.say(f ? `${f.description} Motion: ${m?.type === 'linear' ? 'straight line' : m?.type === 'bounded' ? `within ${du(m.deviation)} of a straight line` : 'not declared'}.` : 'Clear end poses do not prove a clear path. This checks the travel between them.');
  }

  choose(id) { this.source.value = id ?? ''; this.#pickSource(); }
  clear() { this.result = null; this.frames = null; this.out.replaceChildren(); this.on.onPreview(null); }

  async run() {
    this.clear();
    const f = this.fixtures.find((x) => x.id === this.source.value);
    let frames, motion;
    if (f) { frames = f.interval.frames ?? [{ t: 0, snapshot: f.interval.snapshot0 }, { t: 1, snapshot: f.interval.snapshot1 }]; motion = f.interval.motion; }
    else {
      const { request, fixture } = this.on.request(), read = (i) => (i.value.trim() === '' ? NaN : Number(i.value.replace('\u2212', '-').replace(',', '.')));
      const ends = [read(this.from), read(this.to)].map((approach) => ({ ...request, approach }));
      if (this.motion.value === 'built') {
        const k = motionKeyframes(ends[0], ends[1], fixture);
        if (!k.ok) return this.#refuse(k);
        frames = k.keyframes.map(({ t, snapshot }) => ({ t, snapshot })); motion = k.motion;
      } else {
        const built = ends.map((r) => build(r, fixture)), bad = built.find((b) => !b.ok);
        if (bad) return this.#refuse(bad);
        frames = built.map((b, i) => ({ t: i, snapshot: b.snapshot })); motion = this.motion.value === 'linear' ? { type: 'linear' } : null;
      }
    }
    this.say(`Checking ${plural(frames.length - 1, 'interval')}.`);
    const answer = await this.lane.run('interval', { frames, motion, policy: this.on.policy(f) });
    if (answer.stale) return null;
    if (!answer.ok) { this.say(el('span', { class: 'badge bad' }, 'Not verified'), `The check did not finish: ${answer.error}`); return null; }
    this.frames = frames; this.result = answer.result; this.fixture = f; this.elapsed = answer.ms;
    this.name = f?.title ?? 'generator travel';
    this.#show();
    this.on.onDone?.(f, this.result);
    return this.result;
  }

  #refuse(r) { this.say(el('span', { class: 'badge bad' }, r.status === 'infeasible' ? 'Infeasible' : 'Numerical failure'), r.message); return null; }

  #show() {
    const r = this.result, t0 = this.frames[0].t, t1 = this.frames.at(-1).t, at = (t) => (100 * (t - t0)) / (t1 - t0);
    const approach = (t) => { if (this.fixture) return ''; const a = Number(this.from.value), b = Number(this.to.value); return `, approach ${num(a + (b - a) * t)}`; };
    const state = (s) => INTERVAL_STATES[s] ?? INTERVAL_STATES.unresolved;
    const tone = r.verdict === 'fault' ? 'bad' : r.verdict === 'unresolved' ? 'warn' : 'good';
    this.say(el('span', { class: `badge ${tone}` }, WORDS[r.verdict] ?? r.verdict), r.reasons?.find((x) => x.message)?.message ?? `${plural(r.segments.length, 'segment')}.`, el('span', { class: 'muted time' }, ms(this.elapsed)),
      ...(this.fixture ? [el('span', { class: 'muted' }, `Expected: ${(WORDS[this.fixture.expected.verdict] ?? this.fixture.expected.verdict).toLowerCase()}.`)] : []));
    const slider = this.slider = el('input', { type: 'range', min: String(t0), max: String(t1), step: 'any', value: String(t0), 'aria-label': 'Position in the interval', oninput: () => this.scrub(Number(slider.value)) });
    this.read = el('span', { class: 'num' }, 'Drag to preview a position');
    this.approach = approach;
    const bars = r.segments.map((s) => el('button', { type: 'button', class: `bar swatch ${state(s.state).cls}`, style: `left:${at(s.t0)}%;width:max(3px, ${at(s.t1) - at(s.t0)}%)`, 'aria-label': `${state(s.state).label}, t ${num(s.t0)} to ${num(s.t1)}`, title: `${state(s.state).label}, t ${num(s.t0)} to ${num(s.t1)}`, onclick: () => this.scrub((s.t0 + s.t1) / 2) }));
    const events = r.events ?? [];
    const first = (type) => events.filter((e) => e.type === type).sort((a, b) => a.bracket[0] - b.bracket[0]);
    const lead = [first('onset')[0], first('release').at(-1)].filter(Boolean);
    const marks = lead.map((e, i) => { const x = at((e.bracket[0] + e.bracket[1]) / 2); return el('span', { class: `mark ${x > 75 ? 'left' : ''}`, style: `left:${x}%` }, el('i', { style: i && lead.length > 1 && Math.abs(x - at(lead[0].bracket[0])) < 22 ? 'top:26px' : '' }, `${e.type} t ${num(e.bracket[0])}`)); });
    const go = (t, text, triangles) => el('button', { type: 'button', class: 'quiet', onclick: () => { this.scrub(t); if (triangles) this.on.onSelect(triangles, t); } }, text);
    const segments = r.segments.map((s) => el('tr', {}, el('td', {}, el('span', { class: 'key' }, el('i', { class: `swatch ${state(s.state).cls}` }), state(s.state).label)), el('td', { class: 'num' }, go((s.t0 + s.t1) / 2, `t ${num(s.t0, 5)} to ${num(s.t1, 5)}`)), el('td', {}, codeWords(s.code) || '')));
    const list = [...events].sort((a, b) => a.bracket[0] - b.bracket[0]);
    const eventRows = list.slice(0, 40).map((e) => el('tr', {}, el('td', {}, e.type === 'onset' ? 'Onset' : 'Release'), el('td', { class: 'num' }, go(e.bracket[1], `t ${num(e.bracket[0], 6)} to ${num(e.bracket[1], 6)}`, e.triangles)), el('td', {}, `${(e.kind ?? '').replace('-', ' to ')}, triangles ${e.triangles?.join(' and ') ?? 'n/a'}`)));
    this.out.replaceChildren(el('div', { class: 'track' }, bars, marks), el('div', { class: 'scrub' }, slider),
      el('p', { class: 'scrub-read' }, this.read, el('button', { type: 'button', class: 'quiet', onclick: () => { this.on.onPreview(null); this.read.textContent = 'Drag to preview a position'; } }, 'Leave preview')),
      el('table', {}, el('thead', {}, el('tr', {}, ...['Segment', 'Interval', 'Detail'].map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, segments)),
      ...(eventRows.length ? [el('table', {}, el('thead', {}, el('tr', {}, ...['Event', 'Bracket', list.length > 40 ? `Witness (first 40 of ${list.length})` : 'Witness'].map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, eventRows))] : []));
  }

  scrub(t) {
    if (!this.frames) return;
    this.slider.value = String(t);
    const s = this.result.segments.find((x) => t >= x.t0 && t <= x.t1), m = this.result.motion;
    this.read.textContent = `t ${num(t, 5)}${this.approach(t)}: ${s ? (INTERVAL_STATES[s.state]?.label ?? s.state).toLowerCase() : 'n/a'}${m?.type === 'bounded' ? `. Shown on the straight line, true position within ${du(m.deviation)}` : m?.type === 'linear' ? '' : '. Shown on a straight line, true path unknown'}`;
    this.on.onPreview({ snapshot: frameAt(this.frames, t), t, name: this.name });
  }
}
