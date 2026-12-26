import { h, icon } from './ui/dom.js';

// Each step builds its own state from a preset, so steps can be taken in any order and never depend on what was on
// the bench. The person's own setup is put back when the review closes.
export function createReview(app) {
  const c = app.commands, s = app.state;
  const steps = [
    { title: 'Groove close-up', text: 'Triangles gather where the groove needs them and stay coarse elsewhere. Switch between wire and clay at the same framing.',
      action: ['Wire or clay', () => c.setWire(!s.wire)],
      async run() { await c.openEntry('preset:groove'); c.frameStroke(0, { yaw: -16, pitch: 12, span: 1.5 }); c.setWire(true); } },
    { title: 'Two display levels', text: 'A is the working mesh, B a lighter proxy cut from the same trees. Drag the divider; form and framing do not change.',
      async run() { await c.openEntry('preset:groove'); c.frameStroke(0, { yaw: -16, pitch: 12, span: 2.2 }); c.setWire(true); c.setView('wipe'); } },
    { title: 'Behind the fold', text: 'The stroke is on the front flank. The flank behind it, about 0.12 du away, must not move.',
      action: ['Turn to the front', () => c.frameRegion('front')],
      async run() { await c.openEntry('preset:backside'); c.frameRegion('back'); c.setWire(true); const n = c.movedIn('back'); return `The stroke is on the front flank. On the flank behind it, about 0.12 du away, ${n.moved} of ${n.total.toLocaleString('en-US')} vertices moved.`; } },
    { title: 'A level that is refused', text: 'B asks for far too few triangles. The checks fail, the reason is listed, and the last valid level stays on screen.',
      action: ['Inspect anyway', () => c.setPolicy('B', s.request.display.B.policy === 'inspect' ? 'enforce' : 'inspect')],
      async run() { await c.openEntry('preset:groove'); c.frameStroke(0, { yaw: -16, pitch: 12, span: 2.2 }); c.setView('B'); await c.setDisplaySpec('B', { mode: 'proxy', triangles: 400, policy: 'enforce' }); } },
    { title: 'Section', text: 'The plane cuts real triangles. Ticks in the plot are mesh vertices of A and B against the dense reference.',
      async run() { await c.openEntry('preset:groove'); c.frameStroke(0, { yaw: -38, pitch: 16, span: 2.6 }); c.setView('A'); c.sectionThroughStroke(0); } },
    { title: 'Transfer sleeve', text: 'A separately indexed sleeve with a periodic seam and uneven valences. The ring crosses the seam, drawn dashed, without a break.',
      async run() { await c.openEntry('preset:transferStamp'); await c.stampAcrossSeam(); c.frameStroke(0, { span: 1.5, turn: -14 }); await c.setDiagnostics(true); await c.setColor('clay'); } },
  ];
  let at = -1, back = null, moving = false;
  const count = h('span', { class: 'count' }), title = h('h2'), text = h('p'), action = h('button', { type: 'button', class: 'btn' });
  const prev = h('button', { type: 'button', class: 'btn', onclick: () => go(at - 1) }, 'Back'), next = h('button', { type: 'button', class: 'btn strong', onclick: () => at === steps.length - 1 ? stop() : go(at + 1) }, 'Next');
  const el = h('section', { class: 'review', hidden: true, 'aria-label': 'Review' }, h('div', { class: 'words', 'aria-live': 'polite' }, h('div', { class: 'head' }, count, title), text), action, prev, next,
    h('button', { type: 'button', class: 'btn square', 'aria-label': 'Close the review', onclick: () => stop() }, icon('close')));

  const plain = () => { c.setWire(false); c.setView('A'); if (s.section.on) c.toggleSection(); if (s.light === 'grazing') c.toggleLight(); if (s.held) c.toggleHold(); if (s.diagnostics) c.setDiagnostics(false); c.setTool('orbit'); };
  async function go(i) {
    if (moving) return;
    moving = true; at = i;
    const step = steps[i];
    count.textContent = `${i + 1} of ${steps.length}`; title.textContent = step.title; text.textContent = step.text;
    action.hidden = !step.action; if (step.action) { action.textContent = step.action[0]; action.onclick = step.action[1]; }
    next.textContent = i === steps.length - 1 ? 'Finish' : 'Next';
    el.hidden = false; prev.disabled = next.disabled = true;
    try { plain(); const said = await step.run(); if (typeof said === 'string') text.textContent = said; } finally { moving = false; prev.disabled = i === 0; next.disabled = false; }
  }
  async function stop() {
    if (moving) return;
    at = -1; el.hidden = true; plain();
    if (back) { const b = back; back = null; await c.restoreBench(b); }
  }
  return {
    el, steps, go, stop, get at() { return at; }, get moving() { return moving; },
    async start() { if (at >= 0) return stop(); back = await c.keepBench(); await go(0); },
    update(state) { if (at === 3) action.textContent = state.request?.display?.B?.policy === 'inspect' ? 'Enforce checks' : 'Inspect anyway'; },
  };
}
