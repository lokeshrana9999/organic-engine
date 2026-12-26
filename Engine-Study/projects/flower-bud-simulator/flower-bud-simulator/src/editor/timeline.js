// Bottom panel: transport, ring start/duration bars, the full opening lane and the magnified last 10% of closing.
import { el, svg, icon, num, clamp01 } from './util.js';
import { iconButton, button, select, choice, parseNumber } from './controls.js';
import { petalColour } from './palette.js';

const EASINGS = [['linear', 'Linear'], ['smooth', 'Smooth'], ['easeIn', 'Ease in'], ['easeOut', 'Ease out']];
/** For drawing only. The solver has its own copy. */
const ease = { linear: (t) => t, smooth: (t) => t * t * (3 - 2 * t), easeIn: (t) => t * t, easeOut: (t) => 1 - (1 - t) ** 2 };
const LAST = 0.1;

export function timeline(app) {
  const { store } = app;
  const play = el('button', { type: 'button', class: 'play', title: 'Play (space)', on: { click: () => app.togglePlay() } }, icon('play'));
  const openingBox = el('input', { type: 'text', inputMode: 'decimal', class: 'opening-box', 'aria-label': 'Opening in percent', autocomplete: 'off' });
  const commit = () => { const v = parseNumber(openingBox.value); if (v >= 0 && v <= 100) app.setOpening(v / 100); openingBox.dataset.editing = ''; sync(store.state); };
  openingBox.addEventListener('focus', () => { openingBox.dataset.editing = '1'; openingBox.select(); });
  openingBox.addEventListener('blur', commit);
  openingBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') openingBox.blur(); });
  const reverse = iconButton('reverse', 'Reverse direction', () => app.set({ direction: -store.state.direction }));
  const directionText = el('span', { class: 'direction-text' });
  const speed = select({ label: 'Playback speed', hideLabel: true, options: [['0.05', '0.05×'], ['0.1', '0.1×'], ['0.25', '0.25×'], ['0.5', '0.5×'], ['1', '1×'], ['2', '2×']], get: () => String(store.state.speed), set: (v) => app.set({ speed: Number(v) }) });
  const range = choice({ label: 'Playback range', hideLabel: true, options: [['full', 'Full travel'], ['last', 'Last 10%']], get: () => store.state.range, set: (v) => app.set({ range: v }) });
  const loop = select({ label: 'At the end', hideLabel: true, options: [['once', 'Stop at end'], ['loop', 'Loop'], ['bounce', 'Back and forth']], get: () => store.state.loop, set: (v) => app.set({ loop: v }) });
  const startButtons = el('div', { class: 'start-pose' }, button('Save start', () => app.saveStart(), { title: 'Save the current pose as the starting pose', class: 'button quiet' }), button('Return to start', () => app.returnToStart(), { title: 'Return to the saved starting pose and compare it bit for bit', class: 'button quiet' }));
  const startNote = el('span', { class: 'start-note', role: 'status' });
  const transport = el('div', { class: 'transport' },
    el('div', { class: 'transport-main' }, iconButton('start', 'Go to closed', () => app.setOpening(0)), play, iconButton('end', 'Go to open', () => app.setOpening(1)), reverse, directionText),
    el('label', { class: 'opening-field' }, 'Opening', el('span', { class: 'numeric' }, openingBox, el('span', { class: 'unit', text: '%' }))),
    range.node, speed.node, loop.node, el('span', { class: 'spacer' }), startNote, startButtons);

  // ---- lanes ----
  const main = lane('Opening', 0, 1, 10, (v) => (v % 0.2 < 1e-6 || Math.abs(v % 0.2 - 0.2) < 1e-6 ? `${Math.round(v * 100)}` : ''));
  const last = lane('Last 10% of closing', 0, LAST, 10, (v) => num(v * 100, 0));
  last.track.classList.add('magnified');
  const curves = svg('svg', { class: 'ring-curves', viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  last.track.prepend(curves);
  const wedge = el('div', { class: 'lane wedge-row', 'aria-hidden': 'true' }, el('div', { class: 'lane-label' }), svg('svg', { class: 'wedge', viewBox: '0 0 100 10', preserveAspectRatio: 'none' }, svg('path', { d: 'M0 0H10L100 10H0Z' })));
  const rings = el('div', { class: 'ring-lanes' });
  const scanRow = el('div', { class: 'scan-note' });
  const node = el('section', { class: 'timeline', 'aria-label': 'Timeline' }, transport, el('div', { class: 'lanes' }, rings, main.node, wedge, last.node), scanRow);

  function lane(label, from, to, ticks, text) {
    const blocked = el('div', { class: 'blocked-strip', 'aria-hidden': 'true' });
    const head = el('div', { class: 'playhead' }), shown = el('div', { class: 'shown-mark', title: 'Pose on screen' });
    const track = el('div', { class: 'track-area', role: 'slider', tabindex: '0', 'aria-label': label, 'aria-valuemin': from * 100, 'aria-valuemax': to * 100 },
      Array.from({ length: ticks + 1 }, (_, i) => { const v = from + (to - from) * i / ticks; return el('span', { class: 'tick', style: { left: `${i * 100 / ticks}%` } }, el('i', { text: text(v) })); }), el('div', { class: 'cached-strip', 'aria-hidden': 'true' }), blocked, shown, head);
    const move = (e) => { const r = track.getBoundingClientRect(); app.setOpening(from + (to - from) * clamp01((e.clientX - r.left) / r.width)); };
    drag(track, { start: (e) => { app.pause(); move(e); }, move });
    track.addEventListener('keydown', (e) => {
      const unit = (to - from) / 100 * (e.shiftKey ? 10 : 1);
      const v = { ArrowLeft: -unit, ArrowDown: -unit, ArrowRight: unit, ArrowUp: unit }[e.key];
      if (v) { app.setOpening(clamp01(store.state.opening + v)); e.preventDefault(); e.stopPropagation(); }
      if (e.key === 'Home' || e.key === 'End') { app.setOpening(e.key === 'Home' ? from : to); e.preventDefault(); }
    });
    return { node: el('div', { class: 'lane' }, el('div', { class: 'lane-label', text: label }), track), track, head, shown, blocked, from, to };
  }

  let ringKey = '', ringParts = [];
  function buildRings(doc) {
    const key = doc.rings.map((r) => r.id).join();
    if (key === ringKey) return;
    ringKey = key;
    ringParts = doc.rings.map((ring, i) => {
      const easing = select({ label: `${ring.id} easing`, hideLabel: true, options: EASINGS, get: () => store.state.doc.rings[i]?.schedule.easing, set: (v) => app.edit(`${ring.id} easing`, (d) => { d.rings[i].schedule.easing = v; }) });
      const path = svg('path', { class: 'ease-path' });
      const bar = el('div', { class: 'ring-bar', role: 'slider', tabindex: '0', 'aria-label': `${ring.id} start`, 'aria-valuemin': 0, 'aria-valuemax': 100, style: { '--ring': petalColour(i, 0) } },
        svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, path),
        el('span', { class: 'grip left' }), el('span', { class: 'bar-text' }), el('span', { class: 'grip right' }));
      const track = el('div', { class: 'track-area ring-track' }, bar);
      const head = el('div', { class: 'playhead thin' }); track.append(head);
      const change = (mode, delta, from) => app.edit(`${ring.id} timing`, (d) => {
        const s = d.rings[i].schedule, round = (x) => Math.round(x * 200) / 200;
        if (mode === 'start') { const end = from.start + from.duration; s.start = round(Math.min(end - 0.05, Math.max(0, from.start + delta))); s.duration = round(end - s.start); }
        else if (mode === 'end') s.duration = round(Math.min(1 - from.start, Math.max(0.05, from.duration + delta)));
        else s.start = round(Math.min(1 - from.duration, Math.max(0, from.start + delta)));
      }, { key: `schedule-${i}` });
      let from, x0, mode;
      drag(bar, {
        start: (e) => { from = { ...store.state.doc.rings[i].schedule }; x0 = e.clientX; mode = e.target.closest('.left') ? 'start' : e.target.closest('.right') ? 'end' : 'move'; app.setRing(i); },
        move: (e) => change(mode, (e.clientX - x0) / track.clientWidth, from), end: () => store.endGesture(),
      });
      bar.addEventListener('keydown', (e) => {
        const d = { ArrowLeft: -0.01, ArrowRight: 0.01 }[e.key]; if (!d) return;
        e.preventDefault(); e.stopPropagation();
        change(e.shiftKey ? 'end' : 'move', d, store.state.doc.rings[i].schedule); store.endGesture();
      });
      const label = el('button', { type: 'button', class: 'ring-name', text: ring.id, 'aria-label': `Select ring ${ring.id}`, on: { click: () => app.setRing(i) } });
      return { node: el('div', { class: 'lane' }, el('div', { class: 'lane-label' }, el('span', { class: 'swatch', style: { background: petalColour(i, 0) } }), label, easing.node), track), bar, path, easing, head, label, i };
    });
    rings.replaceChildren(...ringParts.map((p) => p.node));
  }

  function sync(s) {
    buildRings(s.doc);
    play.replaceChildren(icon(s.playing ? 'pause' : 'play')); play.setAttribute('aria-label', s.playing ? 'Pause' : 'Play'); play.title = `${s.playing ? 'Pause' : 'Play'} (space)`;
    directionText.textContent = s.direction > 0 ? 'Opening' : 'Closing';
    if (openingBox.dataset.editing !== '1') openingBox.value = num(s.opening * 100, 2).replace(/\.?0+$/, '') || '0';
    speed.update(); range.update(); loop.update();
    startNote.textContent = s.startNote?.text ?? ''; startNote.dataset.kind = s.startNote?.kind ?? '';
    for (const l of [main, last]) {
      const place = (node, v) => { const t = (v - l.from) / (l.to - l.from); node.hidden = t < -1e-9 || t > 1 + 1e-9; node.style.left = `${t * 100}%`; };
      place(l.head, s.opening);
      if (s.shown && Math.abs(s.shown.opening - s.opening) > 1e-9 && !s.busy) place(l.shown, s.shown.opening); else l.shown.hidden = true;
      l.track.setAttribute('aria-valuenow', num(s.opening * 100, 2)); l.track.setAttribute('aria-valuetext', `${num(s.opening * 100, 2)} percent open`);
      l.track.querySelector('.cached-strip').replaceChildren(...(s.cached ?? []).filter(([a, b]) => b >= l.from && a <= l.to).map(([a, b]) => { const x = Math.max(a, l.from), z = Math.min(b, l.to); return el('i', { style: { left: `${(x - l.from) / (l.to - l.from) * 100}%`, width: `${(z - x) / (l.to - l.from) * 100}%` } }); }));
      const spans = blockedSpans(s.scan);
      l.blocked.classList.toggle('stale', !!s.scan.stale);
      l.blocked.replaceChildren(...spans.filter((b) => b.to > l.from && b.from < l.to).map((b) => {
        const a = Math.max(b.from, l.from), z = Math.min(b.to, l.to);
        return el('i', { class: b.kind, title: b.title, style: { left: `${(a - l.from) / (l.to - l.from) * 100}%`, width: `max(2px, ${(z - a) / (l.to - l.from) * 100}%)` } });
      }));
    }
    for (const p of ringParts) {
      const { start, duration, easing } = s.doc.rings[p.i].schedule, f = ease[easing] ?? ease.linear;
      p.bar.style.left = `${start * 100}%`; p.bar.style.width = `${duration * 100}%`;
      p.bar.querySelector('.bar-text').textContent = duration > 0.16 ? `${num(start * 100, 0)}–${num((start + duration) * 100, 0)}%` : '';
      p.bar.setAttribute('aria-valuenow', num(start * 100, 0)); p.bar.setAttribute('aria-valuetext', `starts at ${num(start * 100, 0)} percent, lasts ${num(duration * 100, 0)} percent`);
      let d = 'M0 100'; for (let k = 0; k <= 20; k++) d += `L${k * 5} ${num(100 - 100 * f(k / 20), 1)}`; p.path.setAttribute('d', `${d}L100 100Z`);
      p.head.style.left = `${s.opening * 100}%`; p.easing.update(); p.label.setAttribute('aria-pressed', s.ring === p.i);
    }
    // how far each ring has moved within the last 10%, on a common scale
    const moved = (r, o) => (ease[r.schedule.easing] ?? ease.linear)(clamp01((o - r.schedule.start) / r.schedule.duration));
    const most = Math.max(1e-6, ...s.doc.rings.map((r) => moved(r, LAST)));
    curves.replaceChildren(...s.doc.rings.map((r, i) => {
      let d = ''; for (let k = 0; k <= 40; k++) d += `${k ? 'L' : 'M'}${k * 2.5} ${num(98 - 90 * moved(r, LAST * k / 40) / most, 1)}`;
      return svg('path', { d, stroke: petalColour(i, 0) });
    }));
    const [ready, all] = s.cachedCount;
    if (ready < all) syncScan({ state: 'preparing', progress: ready / all, text: `Preparing smooth playback, ${ready} of ${all} frames solved` });
    else syncScan(s.scan);
  }
  function syncScan(scan) {
    const key = `${scan.state}|${scan.stale}|${Math.round((scan.progress ?? 0) * 50)}|${scan.text}|${scan.verdict}`;
    if (scanRow.dataset.key === key) return;
    scanRow.dataset.key = key;
    const text = el('span', { text: scan.text ?? '' });
    if (scan.state === 'preparing') scanRow.replaceChildren(el('progress', { max: 1, value: scan.progress, 'aria-label': 'Frames solved' }), text, button('Stop', () => app.stopPreparing(), { class: 'button quiet small' }));
    else if (scan.state === 'running') scanRow.replaceChildren(el('progress', { max: 1, value: scan.progress ?? 0, 'aria-label': 'Motion check progress' }), text, button('Cancel', () => app.cancelScan(), { class: 'button quiet small' }));
    else scanRow.replaceChildren(el('span', { class: `scan-dot ${scan.stale ? 'stale' : scan.verdict ?? 'none'}` }), text, button('Check motion', () => app.startScan(true), { class: 'button quiet small' }));
  }
  return { node, update: sync };
}

/** Joins neighbouring failed samples into spans; edges sit halfway between a clear and a failed sample. */
export function blockedSpans(scan) {
  const list = [...(scan.samples ?? [])].sort((a, b) => a.opening - b.opening), spans = [];
  const kindOf = (s) => (s.status === 'ok' ? null : s.status === 'infeasible' ? 'infeasible' : s.status === 'unverified' ? 'unverified' : 'failure');
  list.forEach((s, i) => {
    const kind = kindOf(s); if (!kind) return;
    const from = i ? (list[i - 1].opening + s.opening) / 2 : s.opening, to = i < list.length - 1 ? (list[i + 1].opening + s.opening) / 2 : s.opening;
    const prev = spans.at(-1);
    if (prev && prev.kind === kind && prev.to >= from - 1e-9) prev.to = to; else spans.push({ kind, from, to });
  });
  const words = { infeasible: 'Blocked', unverified: 'Not checked', failure: 'Solver failed' };
  for (const s of spans) s.title = `${words[s.kind]} from ${num(s.from * 100, 1)}% to ${num(s.to * 100, 1)}% open`;
  return spans;
}

export function drag(node, { start, move, end }) {
  node.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation(); node.setPointerCapture(e.pointerId); start?.(e);
    const m = (q) => move?.(q), u = () => { node.removeEventListener('pointermove', m); node.removeEventListener('pointerup', u); node.removeEventListener('pointercancel', u); end?.(); };
    node.addEventListener('pointermove', m); node.addEventListener('pointerup', u); node.addEventListener('pointercancel', u);
  });
}
