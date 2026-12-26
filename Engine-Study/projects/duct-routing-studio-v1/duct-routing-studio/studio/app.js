// Studio state around the core session: live edits, the last valid design, timings and lock diagnosis.
import { createSession, explainLocks } from '../core/index.js';
import { DEFAULT_LOOK, STEPS } from './steps.js';

const now = () => performance.now();
const EXPLAIN_DELAY = 350;
const keyOf = (d) => JSON.stringify([d.request, d.fixture]);

export function createApp() {
  const start = STEPS[0].doc, session = createSession(start.request, start.fixture);
  const current = () => ({ request: session.request, fixture: session.fixture });
  const stepKeys = STEPS.map((s) => keyOf(s.doc)), listeners = [];
  let pending = null, frame = 0, busy = false, timer = 0, explained = { key: null, value: null };

  const app = {
    session,
    /** The design as requested now, whether or not it was accepted. */
    doc: current(),
    get stale() { return session.stale; },
    /** What the current design started from: a review step, or a named preset, option or snapshot (step -1). */
    origin: { step: 0, name: STEPS[0].title }, edited: false,
    selected: 2,
    cut: { on: false, s: 0.6, keep: 'downstream' },
    radial: false,
    /** Last design whose result was ok: the one on display. */
    valid: { result: session.valid, ...current() },
    /** { state: 'none' | 'working' | 'done', value } */
    explanation: { state: 'none', value: null },
    stats: { buildMs: [], drawMs: [], presentMs: [] },
    editStarted: null,
    flushView: () => {},
    say: () => {},

    subscribe(fn) { listeners.push(fn); },
    changed(change) { for (const fn of listeners) fn(change); },

    /** Runs one session action, records what is valid and tells every panel. */
    run(action, { fit = false, look = null, name = null } = {}) {
      app.say('');
      app.editStarted = now();
      if (!action()) { app.editStarted = null; return false; }
      const { attempt } = session;
      app.doc = current();
      app.stats.buildMs.push(attempt.timing.total);
      if (attempt.status === 'ok') app.valid = { result: attempt, ...app.doc };
      const key = keyOf(app.doc), match = stepKeys[app.origin.step] === key ? app.origin.step : stepKeys.indexOf(key);
      if (name !== null) app.origin = { step: -1, name };
      else if (match >= 0) app.origin = { step: match, name: STEPS[match].title };
      app.edited = name === null && match < 0;
      app.explanation = !needsExplaining(attempt) ? { state: 'none', value: null }
        : key === explained.key ? { state: 'done', value: explained.value } : { state: 'working', value: null };
      app.changed({ kind: 'design', fit, look });
      if (!busy) scheduleExplain();
      return true;
    },
    edit(fn, options = {}) { app.run(() => session.edit(fn, options)); },
    load(doc, { fit = true, look = null, name = null } = {}) { app.run(() => session.load(doc), { fit, look, name }); },
    undo() { app.settle(); app.run(() => session.undo()); },
    redo() { app.settle(); app.run(() => session.redo()); },
    reset() { app.settle(); app.run(() => session.reset(), { fit: true }); },

    /** A gesture in progress: at most one build per animation frame, always with the latest value. */
    live(fn, group) {
      clearTimeout(timer);
      if (pending && pending.group !== group) flush();
      busy = true;
      pending = { fn, group };
      frame ||= requestAnimationFrame(() => { flush(); app.flushView(); });
    },
    /** End of a gesture: apply what is waiting, then close the undo step. */
    settle() {
      flush();
      session.endGroup();
      if (busy) { busy = false; app.changed({ kind: 'settled' }); scheduleExplain(); }
    },

    goToStep(i) {
      const s = STEPS[i];
      app.settle();
      if (s.before) app.load(s.before, { fit: false });
      app.origin = { step: i, name: s.title };
      if (s.station !== undefined) app.selected = s.station;
      app.load(s.doc, { look: s.look ?? DEFAULT_LOOK });
      app.changed({ kind: 'step', compare: Boolean(s.compare) });
    },
    select(k) { app.selected = k; app.changed({ kind: 'select' }); },
    setCut(next) { Object.assign(app.cut, next); app.changed({ kind: 'cut' }); },
  };

  function flush() {
    cancelAnimationFrame(frame); frame = 0;
    if (!pending) return;
    const { fn, group } = pending;
    pending = null;
    app.edit(fn, { group });
  }

  function scheduleExplain() {
    clearTimeout(timer);
    if (app.explanation.state !== 'working') return;
    timer = setTimeout(() => {
      explained = { key: keyOf(app.doc), value: explainLocks(app.doc.request, app.doc.fixture) };
      app.explanation = { state: 'done', value: explained.value };
      app.changed({ kind: 'explained' });
    }, EXPLAIN_DELAY);
  }
  if (needsExplaining(session.attempt)) { app.explanation = { state: 'working', value: null }; scheduleExplain(); }
  return app;
}

const needsExplaining = (r) => r.status !== 'ok' || r.goals.some((g) => g.verdict !== 'pass');
