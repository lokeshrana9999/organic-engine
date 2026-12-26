// Leaf Curling Studio: wires the session (core) to the stage, ruler and panel.
import { createSession, build, merge, wrapFromGuide, mirrorSetup, reverseRoute, checkTransition, saveSnapshot, loadSnapshot, exportSequence, loadSequence, exportOBJ, digest, SNAPSHOT_FORMAT, SEQUENCE_FORMAT } from '../core/index.js';
import { $, el, icon, fmt, download, UNIT } from './dom.js';
import { Stage } from './stage.js';
import { Ruler } from './ruler.js';
import { Panel, CONTROLS, patchFor, regionOf } from './panel.js';
import { PRESETS, PRESET_FORMAT, savedPresets, savePreset, deletePreset, presetJSON, parsePreset } from './presets.js';
import { PLANES, planeRange, planeBasis } from './section.js';
import { Sequence, between, ease, sampleMove } from './motion.js';
import { leafUniforms, bufferDigest } from './leafmesh.js';
import { COLOR, ZONES } from './theme.js';

const valueAt = (o, path) => path.split('.').reduce((x, k) => x?.[k], o);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

function start() {
  const session = createSession(PRESETS[0].request, PRESETS[0].fixture);
  const stage = new Stage({ canvas: $('#canvas'), root: $('#stage'), main: $('#view-main'), side: $('#view-side'), axis: $('#view-axis') });
  const ruler = new Ruler($('#ruler')), sequence = new Sequence();
  const panel = new Panel({ pose: $('#page-pose'), values: $('#page-values'), status: $('#status'), mode: $('#mode') });
  const ui = { origin: { ...PRESETS[0] }, look: 'matte', route: 'leaf', tool: 'none', section: null, override: null, anim: null, note: null, fixes: [], dragFrom: null, dragKey: null, focused: null, hover: null, hoverFrom: null, guideLost: null, trace: [], tracing: false,
    show: { tint: true, edges: true, marks: true, trace: true, diagnostics: false, contact: true, stretch: false, frames: false } };
  const stats = { edits: [], builds: 0 };

  // ---- one build and one drawing per frame ------------------------------------------
  let pending = null, guideEvent = null, scheduled = false, waiters = [], suggestTimer = 0, checkTimer = 0;
  const schedule = () => { if (!scheduled) { scheduled = true; requestAnimationFrame(frame); } };
  stage.addEventListener('needsdraw', schedule);
  function queueEdit(patch, { key = null, item = null, t = performance.now() } = {}) {
    if (pending && pending.key !== key) applyPending();
    pending = pending ? { ...pending, patch: merge(pending.patch, patch) } : { patch, key, item, t }; schedule();
  }
  function applyPending() {
    const p = pending; pending = null; if (!p) return null;
    leavePlayback(); ui.anim = null; ui.override = null; clearTimeout(suggestTimer); clearTimeout(checkTimer);
    if (!p.key || ui.dragKey !== p.key || !ui.dragFrom) { ui.dragFrom = session.valid; ui.dragKey = p.key; ui.trace.push([]); }
    ui.note = null; ui.fixes = [];
    const r = session.edit(p.patch, p.key); stats.builds++;
    if (r.status === 'ok') ui.trace.at(-1)?.push(r.tip.position); else if (ui.trace.at(-1)?.length) ui.trace.push([]);
    refresh(); return { t: p.t, r };
  }
  function frame(now) {
    scheduled = false; let timed = null;
    if (guideEvent) { const e = guideEvent; guideEvent = null; dragGuide(e); }
    if (pending) timed = applyPending();
    if (ui.anim) stepAnimation(now);
    if (sequence.playing) stepPlayback(now);
    if (stage.dirty) stage.draw();
    const done = waiters; waiters = [];
    if (timed || done.length) requestAnimationFrame(() => { // the frame after ours: what we drew has been handed to the screen
      if (timed) { stats.edits.push({ generation: timed.r.timings.generation, validation: timed.r.timings.validation, draw: stage.lastDraw, presented: performance.now() - timed.t }); if (stats.edits.length > 2000) stats.edits.shift(); }
      done.forEach((f) => f());
    });
    if (ui.anim || sequence.playing) schedule();
  }
  const presented = () => new Promise((ok) => { waiters.push(ok); schedule(); });
  function endEdit() {
    if (pending) applyPending(); session.endDrag(); const from = ui.dragFrom; ui.dragKey = null; ui.dragFrom = null; clearTimeout(suggestTimer); clearTimeout(checkTimer);
    const now = session.current;
    if (now.status !== 'ok') suggestTimer = setTimeout(() => { ui.fixes = suggest(now); showStatus(); announce(); }, 90);
    else { announce(); if (from && from !== now && now.request.mode === 'free' && from.request.mode === 'free') checkTimer = setTimeout(() => checkMove(from, now), 140); }
  }

  // ---- showing the current state ------------------------------------------------------
  function view() { // what is solid, what is a ghost
    if (ui.override) return ui.override;
    const now = session.current; return { solid: session.valid, ghost: now.status === 'ok' ? null : now, result: now };
  }
  function refresh() {
    const v = view(), d = ui.show, asked = (v.ghost || v.solid || v.result).fixture;
    leafUniforms.uTint.value = +d.tint; leafUniforms.uEdges.value = +d.edges; leafUniforms.uMarks.value = +d.marks;
    stage.show({ ...v, asked, route: ui.route === 'leaf' ? null : ui.route === 'route' ? 'only' : 'both', contact: d.diagnostics && d.contact, frames: d.diagnostics && d.frames, heat: d.diagnostics && d.stretch });
    stage.setTrace(d.trace ? ui.trace : []); syncGuide(v.result);
    const measured = v.result.spine ? v.result : v.solid; ruler.update(measured, { diagnostics: d.diagnostics && d.contact });
    if (!ui.override) panel.sync(v.result); $('#panel').classList.toggle('elsewhere', sequence.at != null);
    budget(measured, v); focusRegion(ui.focused); showStatus(); labels(v); tools(); drawSection(); legend(v);
  }
  const TITLES = { ok: 'This pose works', infeasible: 'Not possible as asked', 'numerical-failure': 'Could not be solved', unverified: 'Not fully checked' };
  function showStatus() {
    const v = view(), r = v.result, lines = r.issues.slice(0, 2).map((i) => i.message); let title = TITLES[r.status];
    const dragging = ui.dragKey && !ui.fixes.length && !ui.override; if (dragging && r.status !== 'ok') lines.length = 1; // the block keeps its height until release
    if (!dragging && r.issues.length > 2) lines.push(`And ${r.issues.length - 2} more.`);
    if (ui.anim) return;
    if (ui.override) {
      title = v.from == null ? `Step ${v.step + 1}: ${sequence.steps[v.step].label}` : `Between steps ${v.from + 1} and ${v.to + 1}`;
      if (!lines.length) lines.push(v.from == null ? 'This step works.' : 'This in-between shape works.'); else if (v.from != null) lines.unshift('This in-between shape has a conflict. The steps on either side are not affected.');
    } else if (r.status === 'ok') lines.push(okLine(r));
    else if (!dragging) { if (r.status === 'numerical-failure') lines.push('This says nothing about whether the pose is possible.'); lines.push(v.solid ? (r.mesh ? 'The solid leaf is the last pose that worked. The see-through one is your request.' : 'The view shows the last pose that worked.') : 'No earlier pose has worked yet.'); }
    panel.setStatus({ status: r.status, title, lines, fixes: ui.override ? [{ label: 'Edit from here', primary: true, run: editFromHere }, { label: 'Back to my pose', run: () => { leavePlayback(); refresh(); } }] : ui.fixes }); panel.setNote(ui.note);
  }
  const okLine = (r) => (r.budget ? `It touches the branch for ${fmt(r.budget.contact)} mm and leaves ${fmt(r.budget.spare)} mm spare.` : r.clearance.minSampled > 6 ? 'Free posing. The leaf is more than 6 mm clear of the branch.' : r.clearance.minSampled < 0.05 ? 'Free posing. The leaf rests on the branch.' : `Free posing. The closest sampled point is ${fmt(r.clearance.minSampled)} mm from the branch.`);
  const announce = () => { const r = session.current; $('#live').textContent = `${TITLES[r.status]}. ${r.issues[0]?.message || okLine(r)}`; };
  function budget(r, v) {
    const box = $('#budget'), b = r.budget, L = r.fixture.blade.length, row = (k, t, cls = '') => el('div', { class: cls }, el('dt', {}, k), el('dd', { class: cls.includes('main') && b?.shortage > 0 ? 'short' : '' }, t));
    box.replaceChildren(...(b ? [row('Route needs', `${fmt(b.required)} mm`), row('Blade has', `${fmt(L)} mm`), b.shortage > 0 ? row('Short by', `${fmt(b.shortage)} mm`, 'main') : row('Spare', `${fmt(b.spare)} mm`, 'main')] : [row('Blade has', `${fmt(L)} mm`), row('Loose tip', `${fmt(r.request.controls.looseTip)} mm`)]));
    $('#ruler-note').textContent = v.ghost?.spine ? 'Shows your request, not the solid leaf. Flat blade, to scale, in mm from the root.' : 'Flat blade, to scale, in mm from the root';
  }
  function legend(v) {
    const d = ui.show, box = $('#legend'), kids = [], key = (c, t) => el('div', { class: 'key' }, el('i', { style: `background:${c}` }), t);
    if (v.ghost?.mesh) kids.push(key(COLOR.front, 'Last pose that worked'), key('#dd9c8f', 'Your request'));
    if (d.diagnostics && d.contact && v.solid?.route) kids.push(key(COLOR.contact, 'Contact on the route'));
    if (d.diagnostics && d.frames) kids.push(key('#1d2a33', 'Toward the tip'), key('#b8432f', 'Out of the front'), key(COLOR.left, 'Toward the left edge'));
    if (d.diagnostics && d.stretch && v.solid) { const m = fmt(100 * v.solid.request.limits.maxStretch, 0); kids.push(el('div', {}, 'Surface stretch'), el('div', { class: 'ramp' }), el('div', { class: 'ends' }, el('span', {}, `\u2212${m} %`), el('span', {}, '0'), el('span', {}, `+${m} %`))); }
    box.replaceChildren(...kids); box.hidden = !kids.length;
  }

  // ---- labels in the 3D view --------------------------------------------------------------
  let pins = []; const layer = $('#labels'), spineAt = (r, s) => { const f = r.spine.frames, x = Math.max(0, Math.min(1, s / r.fixture.blade.length)) * (f.length - 1), i = Math.min(f.length - 2, Math.floor(x)), t = x - i; return f[i].P.map((v, k) => v + t * (f[i + 1].P[k] - v)); };
  const pin = (point, dot, text, cls, dx = 16, dy = -34) => { const kids = []; if (dot) kids.push(el('i', { class: `dot ${cls}` })); const tag = text ? el('span', { class: `tag ${cls}` }, text) : null, box = el('div', { style: 'position:absolute;left:0;top:0' }, kids, tag); pins.push({ box, tag, point, dx, dy }); layer.append(box); };
  const hoverTag = el('span', { class: 'tag', hidden: true }), guide = el('button', { class: 'guide', type: 'button', hidden: true, 'aria-label': 'Exit guide. Drag to aim the exit. Arrow keys change the wrap by one degree.', html: `${icon('move', 14)}<span>Exit guide</span>` });
  layer.append(hoverTag, guide);
  function labels(v) {
    pins.forEach((p) => p.box.remove()); pins = [];
    const g = v.ghost;
    if (g?.mesh) {
      const clips = [...g.clearance.clips].sort((a, b) => b.depth - a.depth); clips.slice(0, 3).forEach((c, i) => pin(c.point, true, i ? null : `${c.part[0].toUpperCase()}${c.part.slice(1)} cuts ${fmt(c.depth)} mm into the branch`, 'conflict', -24, -46));
      const hits = g.selfCross?.hits || []; if (hits.length) { const step = Math.max(1, Math.floor(hits.length / 4)); hits.filter((_, i) => i % step === 0).slice(0, 5).forEach((h, i) => pin(h.point, true, i ? null : 'The leaf crosses itself here', 'conflict', -60, -50)); }
      if (stage.shortage) pin(stage.shortage.points[Math.floor(stage.shortage.points.length / 2)], false, `${fmt(stage.shortage.by)} mm short`, 'shortage', -104, 12);
      const tight = g.issues.find((i) => i.witness?.s != null && ['bend-too-tight', 'unsupported-bend', 'margin-blocked'].includes(i.code)); if (tight) pin(spineAt(g, tight.witness.s), true, tight.code === 'bend-too-tight' ? 'Bend too tight here' : tight.code === 'margin-blocked' ? 'Edge cannot lift clear here' : 'Unsupported bend here', 'conflict', 14, -11);
    }
    if (ui.show.diagnostics && ui.show.contact && v.solid?.route) { const q = v.solid.route; pin(q.startPoint, true, `Contact starts ${fmt(q.contactStart)} mm`, 'contact', -70, -44); pin(q.endPoint, true, `Contact ends ${fmt(q.contactEnd)} mm`, 'contact', 14, -11); }
    if (ui.route !== 'leaf' && (g || v.solid)?.route) { const q = (g || v.solid).route.intended; pin(q[Math.floor(q.length * 0.12)].p, false, 'Intended route', '', -14, -36); }
  }
  stage.addEventListener('drawn', () => {
    const [W] = stage.size;
    for (const p of pins) { const q = stage.project(p.point); p.box.style.visibility = q.visible ? '' : 'hidden'; p.box.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`; if (p.tag) { const w = p.w ||= p.tag.offsetWidth, x = Math.max(4 - q.x, Math.min(W - w - 4 - q.x, p.dx)); p.tag.style.transform = `translate(${x}px,${p.dy}px)`; const h = p.h ||= p.tag.offsetHeight; p.tag.style.setProperty('--lead-x', `${Math.max(6, Math.min(w - 8, -x))}px`); p.tag.style.setProperty('--lead', `${Math.max(0, -p.dy - h - (p.box.firstChild === p.tag ? 0 : 7))}px`); } }
    if (ui.hover != null && ui.hoverPoint) { const q = stage.project(ui.hoverPoint); hoverTag.style.transform = `translate(${Math.min(W - 130, q.x + 14)}px,${q.y - 30}px)`; }
    if (!guide.hidden && stage.guide) { const q = stage.project(stage.guide); guide.style.visibility = q.visible ? '' : 'hidden'; guide.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`; guide.classList.toggle('flip', q.x > W - 110); }
    for (const [k, id] of [['side', 'view-side'], ['axis', 'view-axis']]) { const m = stage.insets[k].mmPerPx, bar = $(`#${id} .scale`), n = m * 90 > 50 ? 50 : m * 90 > 20 ? 20 : 10; if (m && bar.dataset.v !== `${n}/${m.toFixed(4)}`) { bar.dataset.v = `${n}/${m.toFixed(4)}`; bar.textContent = `${n} mm`; bar.style.width = `${(n / m).toFixed(1)}px`; } }
  });
  function setHover(s, from) {
    ui.hover = s; ui.hoverFrom = from; const v = view(), r = v.solid?.spine ? v.solid : v.ghost, shown = v.ghost?.spine && from === 'ruler' ? v.ghost : r; ui.hoverPoint = s != null && shown?.spine ? spineAt(shown, s) : null;
    ruler.setHover(s); stage.setHover(s); hoverTag.hidden = s == null || !ui.hoverPoint; if (!hoverTag.hidden) { const z = ruler.zoneAt(s); hoverTag.textContent = `${fmt(s)} mm${z ? `, ${ZONES[z].name.toLowerCase()}` : ''}`; }
  }
  ruler.addEventListener('hover', (e) => setHover(e.detail, 'ruler'));
  const main = $('#view-main'); let hoverEvent = null;
  main.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') return; if (!hoverEvent) requestAnimationFrame(() => { const q = hoverEvent; hoverEvent = null; if (!q || stage.gizmo.dragging) return; const hit = stage.gizmo.axis ? null : stage.pick(q); main.classList.toggle('on-leaf', !!hit); if (hit || ui.hoverFrom === 'view') setHover(hit ? hit.s : null, 'view'); }); hoverEvent = e; });
  main.addEventListener('pointerleave', () => { hoverEvent = null; if (ui.hoverFrom === 'view') setHover(null, null); });

  // ---- editing --------------------------------------------------------------------------------
  function focusRegion(item) { ui.focused = item; const v = view(), q = regionOf(item, v.result.spine ? v.result : v.solid); ruler.setRegion(q); stage.setRegion(q); }
  panel.addEventListener('focusregion', (e) => focusRegion(e.detail));
  panel.addEventListener('edit', (e) => { const { item, value, key } = e.detail; queueEdit(patchFor(item.path, value, session.current), { key, item }); });
  panel.addEventListener('patch', (e) => { queueEdit(e.detail); endEdit(); });
  panel.addEventListener('done', endEdit); panel.addEventListener('mode', (e) => setMode(e.detail));

  function suggest(r) {
    const fixes = [], valid = session.valid, works = (patch) => { const q = build(merge(r.request, patch.request), merge(r.fixture, patch.fixture)); stats.builds++; return q.status === 'ok'; }, use = (label, patch) => fixes.push({ label, primary: !fixes.length, run: () => { queueEdit(patch); endEdit(); } });
    const range = r.issues.find((i) => i.code === 'out-of-range' && i.path), item = range && CONTROLS.find((c) => c.path === range.path);
    if (item && Number.isFinite(range.value)) { const lim = range.value > item.max ? item.max : item.min; use(`Use the limit, ${fmt(lim, item.digits ?? 0)}${UNIT[item.unit]}`, patchFor(item.path, lim, r)); }
    if (r.budget?.shortage > 0) {
      const w = r.budget.largestWrapThatFits == null ? null : Math.floor(r.budget.largestWrapThatFits * 10) / 10, wrap = { request: { route: { wrap: w } } }, tip = Math.floor((r.budget.looseTip - r.budget.shortage) * 10) / 10, loose = { request: { controls: { looseTip: tip } } };
      if (w != null && works(wrap)) use(`Use the largest wrap that fits: ${fmt(w)}°`, wrap); if (tip >= 0 && works(loose)) use(`Shorten the loose tip to ${fmt(tip)} mm`, loose);
    }
    const changed = valid ? CONTROLS.filter((c) => valueAt(valid, c.path) !== valueAt(r, c.path)) : [], last = changed.length === 1 ? changed[0] : null; if (!fixes.length && last) { // same setup except one slider: search back toward the value that worked
      const a = valueAt(valid, last.path), b = valueAt(r, last.path), only = JSON.stringify([merge(valid, patchFor(last.path, b, valid)).request, merge(valid, patchFor(last.path, b, valid)).fixture]) === JSON.stringify([r.request, r.fixture]);
      if (only && Number.isFinite(a) && Number.isFinite(b)) { let lo = 0, hi = 1; const q = 10 ** -(last.digits ?? 1), at = (t) => { const x = a + (b - a) * t; return (b > a ? Math.floor(x / q + 1e-6) : Math.ceil(x / q - 1e-6)) * q; }; for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (works(patchFor(last.path, at(m), r))) lo = m; else hi = m; } const v = +at(lo).toFixed(4); if (lo > 0 && Math.abs(v - a) > q / 2) use(`Stop at ${last.label.toLowerCase()} ${fmt(v, last.digits ?? 1)}${UNIT[last.unit]}, which works`, patchFor(last.path, v, r)); }
    }
    if (valid) fixes.push({ label: 'Go back to the last working pose', primary: false, run: () => jump(() => session.replace(valid.request, valid.fixture)) });
    return fixes;
  }
  function jump(change) { pending = null; leavePlayback(); ui.anim = null; ui.override = null; ui.note = null; ui.fixes = []; ui.dragFrom = null; clearTimeout(suggestTimer); clearTimeout(checkTimer); const r = change(); refresh(); if (session.current.status !== 'ok') { ui.fixes = suggest(session.current); showStatus(); } announce(); return r; }

  function setMode(mode) {
    if (pending) applyPending(); const from = session.valid, now = session.current; if (mode === now.request.mode && now.status === 'ok') return; if (mode === now.request.mode && !(mode === 'free')) return;
    if (mode === 'free') {
      if (!from) return;
      jump(() => (from.request.mode === 'free' ? session.replace(from.request, from.fixture) : session.toFree())); const to = session.current; let most = 0; if (to.mesh && from.mesh.positions.length === to.mesh.positions.length) for (let i = 0; i < to.mesh.positions.length; i++) most = Math.max(most, Math.abs(to.mesh.positions[i] - from.mesh.positions[i]));
      ui.note = el('p', {}, most < 1e-6 ? 'Free posing. The leaf kept its shape, nothing moved.' : `Free posing. The leaf moved by up to ${fmt(most, 3)} mm.`); showStatus(); return;
    }
    jump(() => session.toFollow()); const to = session.current;
    if (to.status !== 'ok') { ui.note = el('p', {}, 'The leaf cannot follow the branch from here, so it has not moved.'); showStatus(); return; }
    const moved = from ? distance(from.tip.position, to.tip.position) : 0; ui.note = el('p', {}, moved < 0.05 ? 'Following the branch. The tip did not move.' : `Following the branch. The tip moved ${fmt(moved)} mm.`);
    if (from && moved > 0.05 && !reduced()) { ui.anim = { from, to, t0: null }; ui.override = { solid: from, ghost: null, result: from, step: 0 }; schedule(); }
    showStatus();
  }
  function stepAnimation(now) {
    const a = ui.anim; a.t0 ??= now; const k = Math.min(1, (now - a.t0) / 600);
    if (k >= 1) { ui.anim = null; ui.override = null; refresh(); return; }
    const r = between(a.from, a.to, ease(k), { selfCross: false }); stats.builds++; a.frames = (a.frames || 0) + 1; ui.override = { solid: r, ghost: null, result: r }; stage.show({ solid: r, ghost: null, asked: r.fixture }); ruler.update(r); guide.hidden = true; stage.setGuide(null);
  }
  function checkMove(from, to) {
    const t0 = performance.now(), q = checkTransition(from, to, { maxDepth: 6, maxPoses: 64 }), pc = (v) => `${Math.round(100 * v)}%`; stats.lastCheck = { ms: performance.now() - t0, poses: q.posesBuilt, state: q.state };
    if (session.current !== to) return;
    const cuts = q.state === 'conflict' ? sampleMove(from, to) : null; stats.lastCheck.ms = performance.now() - t0;
    const spans = cuts?.from != null ? [{ state: 'plain', from: 0, to: cuts.from }, { state: 'conflict', from: cuts.from, to: cuts.to }, { state: 'plain', from: cuts.to, to: 1 }].map((s) => (s.state === 'conflict' && s.to - s.from < 0.03 ? { ...s, to: s.from + 0.03 } : s)) : []; if (!spans.length) for (const i of q.intervals) { const l = spans.at(-1); if (l && l.state === i.state) l.to = i.to; else spans.push({ state: i.state, from: i.from, to: i.to }); }
    const hit = spans.filter((s) => s.state === 'conflict').map((s) => `${pc(s.from)} to ${pc(s.to)}`).join(', '), open = spans.filter((s) => s.state === 'unresolved').map((s) => `${pc(s.from)} to ${pc(s.to)}`).join(', ');
    const head = { conflict: 'Conflict on the way.', unresolved: 'Move not fully resolved.', clear: 'The move is clear.' }[q.state];
    const text = { conflict: !cuts ? '' : cuts.from == null ? `The leaf cuts ${fmt(q.firstConflict.depth)} mm into the branch at ${pc(q.firstConflict.at)} of the move, although this pose works.` : `The branch passes through the leaf from about ${pc(cuts.from)} to ${pc(cuts.to)} of the move, up to ${fmt(cuts.depth)} mm deep. This pose itself works.`, unresolved: `From ${open} of the move the leaf comes closer than the check can prove. No crossing was found.`, clear: q.guaranteed ? 'The branch stays clear of the leaf the whole way.' : 'No crossing on the way, estimated from sampled poses.' }[q.state];
    ui.note = [el('p', {}, el('b', {}, head), ` ${text}`), q.state === 'clear' ? null : el('div', { class: 'track', role: 'img', 'aria-label': `Conflict: ${hit || 'none'}. Unresolved: ${open || 'none'}.` }, spans.map((s) => el('i', { class: s.state, style: `width:${100 * (s.to - s.from)}%`, title: `${s.state}, ${pc(s.from)} to ${pc(s.to)}` })))].filter(Boolean);
    ui.lastMove = q; showStatus();
  }

  // ---- exit guide and branch gizmo --------------------------------------------------------------
  let guideReach = null;
  function syncGuide(r) {
    const q = r.route; if (!q || ui.override) { if (r.request.mode !== 'follow' || ui.override || !stage.guide) { guide.hidden = true; stage.setGuide(null); } return; }
    guide.hidden = false; if (ui.guideLost) { stage.setGuide(q.endPoint, ui.guideLost); return; }
    const reach = guideReach ?? Math.max(r.fixture.blade.length - q.contactEnd, r.request.controls.looseTip) + 12; stage.setGuide(q.endPoint, q.endPoint.map((v, i) => v + reach * q.exitDirection[i]));
  }
  guide.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); guide.focus({ preventScroll: true }); guide.setPointerCapture(e.pointerId); guide.classList.add('dragging'); ui.guideNormal = session.current.spine?.frames[Math.min(session.current.spine.frames.length - 1, Math.round(session.current.route.contactEnd / session.current.fixture.blade.length * (session.current.spine.frames.length - 1)))]?.B || [0, 0, 1]; ui.guidePoint = stage.guide; });
  guide.addEventListener('pointermove', (e) => { if (guide.classList.contains('dragging')) { guideEvent = { clientX: e.clientX, clientY: e.clientY, t: performance.now() }; schedule(); } });
  const dropGuide = () => { if (!guide.classList.contains('dragging')) return; guide.classList.remove('dragging'); const lost = !!ui.guideLost, note = ui.note; ui.guideLost = null; guide.classList.remove('lost'); refresh(); endEdit(); if (lost) { ui.note = note; showStatus(); } };
  guide.addEventListener('pointerup', dropGuide); guide.addEventListener('pointercancel', dropGuide);
  guide.addEventListener('keydown', (e) => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); queueEdit({ request: { route: { wrap: Math.max(0, Math.min(270, session.current.request.route.wrap + d)) } } }, { key: 'guidekeys' }); } });
  guide.addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow')) endEdit(); });
  function dragGuide(e) { const p = stage.onPlane(e, ui.guidePoint, ui.guideNormal); if (p) aimGuide(p, e.t); }
  function aimGuide(p, t) {
    const now = session.current, q = wrapFromGuide(now.request, now.fixture, p);
    if (q.status === 'ok') { ui.guideLost = null; guide.classList.remove('lost'); guideReach = q.distance; queueEdit({ request: { route: { wrap: q.wrap } } }, { key: 'guide', item: CONTROLS.find((c) => c.path === 'request.route.wrap'), t }); }
    else { ui.guideLost = p; guide.classList.add('lost'); stage.setGuide(now.route?.endPoint, p); ui.note = el('p', {}, el('b', {}, 'Guide out of reach. '), 'No exit on this side of the branch points at it. The last pose is kept.'); showStatus(); }
    return q;
  }
  stage.addEventListener('branchmove', (e) => queueEdit({ fixture: { branch: e.detail } }, { key: 'gizmo' }));
  stage.addEventListener('branchend', () => { endEdit(); refresh(); });

  // ---- presets, files -----------------------------------------------------------------------------
  function loadPreset(p) {
    ui.origin = p; ui.trace = []; guideReach = null; stage.homeView = p.view || null;
    jump(() => { if (p.before) session.replace(merge(p.request, p.before.request), merge(p.fixture, p.before.fixture)); return session.replace(p.request, p.fixture); });
    $('#preset-name').textContent = p.name; if (!stage.hold) stage.frame('home', { instant: true }); syncSectionRange();
  }
  const reset = () => { loadPreset(ui.origin); };
  function presetMenu() {
    const menu = $('#preset-menu'), entry = (p, saved) => el('button', { type: 'button', class: 'entry', 'aria-current': String(ui.origin.name === p.name), onclick: () => { menu.hidePopover(); loadPreset(p); } }, el('b', {}, p.name), p.about || saved ? el('small', {}, p.about || 'Saved in this browser') : null);
    const saved = savedPresets(), name = el('input', { type: 'text', 'aria-label': 'Name for this pose', placeholder: 'Name for this pose', maxlength: '60', required: true }), said = el('p', { hidden: true });
    const form = el('form', { onsubmit: (e) => { e.preventDefault(); const n = name.value.trim(); if (!n) return; const kept = savePreset(n, session.current.request, session.current.fixture); presetMenu(); const s = $('#preset-menu .said'); s.hidden = false; s.textContent = kept ? `Saved "${n}".` : `Saved "${n}" for now. This browser blocks storage, so export it from Files to keep it.`; } }, name, el('button', { class: 'btn primary', type: 'submit' }, 'Save')); said.className = 'said';
    menu.replaceChildren(el('h3', {}, 'Built in'), ...PRESETS.map((p) => entry(p)), el('hr'), el('h3', {}, 'Saved'), ...saved.map((p) => el('div', { class: 'saved' }, entry(p, true), el('button', { type: 'button', class: 'btn square', title: `Delete ${p.name}`, 'aria-label': `Delete ${p.name}`, html: icon('trash'), onclick: () => { deletePreset(p.name); presetMenu(); } }))), saved.length ? '' : el('p', {}, 'Nothing saved yet. Name the current pose to keep it.'), form, said);
  }
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'leaf';
  const exportsOf = {
    snapshot: () => { const r = view().solid; return ['pose.json', JSON.stringify(saveSnapshot(r, { name: $('#preset-name').textContent })), 'application/json']; },
    obj: () => ['pose.obj', exportOBJ(view().solid), 'text/plain'], preset: () => ['preset.json', JSON.stringify(presetJSON($('#preset-name').textContent, session.current.request, session.current.fixture), null, 1), 'application/json'],
    sequence: () => ['sequence.json', JSON.stringify(exportSequence(sequence.steps, { name: sequence.name })), 'application/json'],
  };
  function filesMenu(message) {
    const menu = $('#files-menu'), save = (id, title, about, off) => el('button', { type: 'button', class: 'entry', disabled: off, onclick: () => { menu.hidePopover(); const [n, text, type] = exportsOf[id](); download(`${slug($('#preset-name').textContent)}-${n}`, text, type); } }, el('b', {}, title), el('small', {}, about)), bad = session.current.status !== 'ok';
    menu.replaceChildren(el('h3', {}, 'Export'), save('snapshot', 'Posed leaf, JSON', bad ? 'The last pose that worked, with its contact intervals' : 'Mesh, contact intervals and settings', !session.valid), save('obj', 'Posed leaf, OBJ', 'Mesh only, in millimetres', !session.valid), save('preset', 'Preset, JSON', 'Settings only, as they are now'), save('sequence', 'Sequence, JSON', sequence.length ? `${sequence.length} recorded step${sequence.length > 1 ? 's' : ''}` : 'Record a step first', !sequence.length), el('hr'), el('h3', {}, 'Import'), el('button', { type: 'button', class: 'entry', onclick: () => { menu.hidePopover(); $('#file').click(); } }, el('b', {}, 'Open a file'), el('small', {}, 'Leaf, preset, sequence or settings, in JSON')), message ? el('p', {}, message) : '');
  }
  function importText(text, name = 'file') {
    let o; try { o = JSON.parse(text); } catch { throw new Error(`${name} is not valid JSON.`); }
    if (o?.format === SEQUENCE_FORMAT) {
      const s = loadSequence(o), built = s.steps.map((q, i) => { if (!q?.request || !q?.fixture) throw new Error(`Step ${i + 1} has no request or fixture.`); return build(q.request, q.fixture); }); let off = 0;
      sequence.clear(); sequence.name = s.name || 'sequence'; s.steps.forEach((q, i) => { sequence.add(built[i], q.label || `Step ${i + 1}`, q.seconds || 1.2); if (q.expected?.digest && q.expected.digest !== digest(built[i])) off++; });
      scrub(0); if (!stage.hold) stage.frame('home', { instant: true }); return `Opened ${s.steps.length} steps from ${name}. ${off ? `${off} no longer match the recorded shape.` : 'Every step matches the recorded shape.'}`;
    }
    if (o?.format === SNAPSHOT_FORMAT) {
      const s = loadSnapshot(o); if (!s.request || !s.fixture) throw new Error('The posed leaf has no settings in it.');
      loadPreset({ id: 'file', name: s.name || 'Imported pose', request: s.request, fixture: s.fixture }); return digest(session.current) === s.digest ? `Opened ${name}. The rebuilt shape matches the file exactly.` : `Opened ${name}, but the rebuilt shape differs from the one in the file.`;
    }
    if (o?.format === PRESET_FORMAT) { const p = parsePreset(o); loadPreset({ id: 'file', ...p }); return `Opened the preset "${p.name}".`; }
    const plain = (v) => v && typeof v === 'object' && !Array.isArray(v); // a bare build() input, such as the files in examples/
    if (o?.format === undefined && plain(o?.fixture) && (o.request === undefined || plain(o.request))) { loadPreset({ id: 'file', name: String(o.name || name.replace(/\.json$/i, '')).slice(0, 60), request: o.request || {}, fixture: o.fixture }); return `Opened the settings in ${name}.`; }
    throw new Error(`${name} is not a leaf, preset or sequence file from this editor.`);
  }
  $('#file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return; let message, failed = false; try { message = importText(await f.text(), f.name); } catch (err) { message = `Could not open it. ${err.message} Nothing was changed.`; failed = true; }
    ui.note = el('p', {}, failed ? el('b', {}, message) : message); showStatus(); $('#live').textContent = message;
  });

  // ---- sequence ------------------------------------------------------------------------------------
  const seq = {}; {
    const box = $('#sequence'); seq.record = el('button', { class: 'btn', type: 'button', title: 'Add the current pose as a step', html: `${icon('add')}Record step`, onclick: () => { sequence.add(session.current, stepName()); syncSequence(); } });
    seq.play = el('button', { class: 'btn square', type: 'button', onclick: () => { if (sequence.playing) { sequence.playing = false; syncSequence(); } else { if (sequence.at == null || sequence.at >= sequence.length - 1) sequence.at = 0; sequence.playing = true; seq.last = null; ui.trace.push([]); syncSequence(); schedule(); } } });
    seq.range = el('input', { type: 'range', min: '0', max: '1', step: '0.01', value: '0', 'aria-label': 'Sequence position' }); seq.range.addEventListener('input', () => { sequence.playing = false; let x = +seq.range.value; if (Math.abs(x - Math.round(x)) < 0.05) x = Math.round(x); if (sequence.at == null) ui.trace.push([]); scrub(x); });
    seq.stops = el('div', { class: 'stops' }); seq.say = el('span', { class: 'say' }); seq.del = el('button', { class: 'btn square', type: 'button', title: 'Remove this step', 'aria-label': 'Remove this step', html: icon('trash'), onclick: () => { const i = Math.round(sequence.at ?? sequence.length - 1); sequence.remove(i); if (sequence.length && sequence.at != null) scrub(Math.min(i, sequence.length - 1)); else { leavePlayback(); refresh(); } } });
    box.append(seq.record, seq.play, el('div', { class: 'track' }, seq.stops, seq.range), seq.say, seq.del);
  }
  const stepName = () => { const r = session.current, q = r.request; return q.mode === 'free' ? 'Free pose' : `Wrap ${fmt(q.route.wrap, 0)}°`; };
  function syncSequence() {
    const n = sequence.length, x = sequence.at; seq.play.disabled = seq.range.disabled = n < 2; seq.del.disabled = !n; seq.play.innerHTML = icon(sequence.playing ? 'pause' : 'play'); seq.play.setAttribute('aria-label', sequence.playing ? 'Pause' : 'Play the sequence'); seq.play.title = sequence.playing ? 'Pause' : 'Play';
    seq.range.max = String(Math.max(1, n - 1)); seq.range.value = String(x ?? 0); seq.range.style.setProperty('--b', n > 1 ? (x ?? 0) / (n - 1) : 0); seq.stops.replaceChildren(...(n > 1 ? sequence.steps.map((_, i) => el('i', { style: `left:${100 * i / (n - 1)}%` })) : []));
    seq.say.textContent = !n ? 'Record two or more poses to play between them' : x == null ? `${n} step${n > 1 ? 's' : ''} recorded` : Math.abs(x - Math.round(x)) < 0.012 ? `Step ${Math.round(x) + 1} of ${n}: ${sequence.steps[Math.round(x)].label}` : `Between steps ${Math.floor(x) + 1} and ${Math.floor(x) + 2}`;
  }
  function scrub(x) { if (!sequence.length) return; pending = null; ui.anim = null; clearTimeout(checkTimer); clearTimeout(suggestTimer); sequence.at = x; const v = sequence.pose(x); stats.builds++; ui.override = v; ui.note = null; if (v.solid?.tip) (ui.trace.at(-1) || ui.trace[ui.trace.push([]) - 1]).push(v.solid.tip.position); refresh(); syncSequence(); }
  function stepPlayback(now) { const n = sequence.length; const dt = seq.last == null ? 0 : (now - seq.last) / 1000; seq.last = now; const x = Math.min(n - 1, sequence.at + dt / (sequence.steps[Math.min(n - 1, Math.floor(sequence.at) + 1)].seconds || 1.2)); if (x >= n - 1) sequence.playing = false; scrub(x); }
  function leavePlayback() { if (sequence.at == null && !sequence.playing) return; sequence.at = null; sequence.playing = false; ui.override = null; syncSequence(); }
  function editFromHere() { const r = ui.override?.result; if (r) jump(() => session.replace(r.request, r.fixture)); }

  // ---- toolbars ----------------------------------------------------------------------------------------
  const button = (label, name, run, attrs = {}) => el('button', { type: 'button', class: `btn ${label ? '' : 'square'}`, onclick: run, html: `${name ? icon(name) : ''}${label ? `<span class="${attrs.keep ? '' : 'word'}">${label}</span>` : ''}`, ...attrs, keep: null });
  const seg = (label, options, run) => { const b = options.map(([id, text, title]) => el('button', { type: 'button', 'aria-pressed': 'false', 'data-id': id, title, onclick: () => run(id) }, text)); const e = el('div', { class: 'seg', role: 'group', 'aria-label': label }, b); e.set = (id) => b.forEach((q) => q.setAttribute('aria-pressed', String(q.dataset.id === id))); e.buttons = b; return e; };
  const undo = () => jump(() => session.undo()), redo = () => jump(() => session.redo());
  const bar = { undo: button('', 'undo', undo, { title: 'Undo (Ctrl+Z)', 'aria-label': 'Undo' }), redo: button('', 'redo', redo, { title: 'Redo (Ctrl+Shift+Z)', 'aria-label': 'Redo' }), reset: button('Reset', 'reset', reset, { title: 'Back to the loaded preset' }),
    mirror: button('Mirror', 'mirror', () => jump(() => { const m = mirrorSetup(session.current.request, session.current.fixture); return session.replace(m.request, m.fixture); }), { title: 'Mirror the leaf and branch, left to right', 'aria-label': 'Mirror setup' }), reverse: button('Reverse route', 'reverse', () => jump(() => session.replace(reverseRoute(session.current.request), session.current.fixture)), { title: 'Wrap the other way round the branch', 'aria-label': 'Reverse route' }) };
  $('#history').append(bar.undo, bar.redo, bar.reset); $('#setup').append(bar.mirror, bar.reverse);
  const setView = (name, opts) => stage.frame(name, opts);
  const top = { views: seg('View', [['home', 'Home', 'Three-quarter view (1)'], ['front', 'Front', 'From the front (2)'], ['side', 'Side', 'From the right (3)'], ['top', 'Top', 'From above (4)'], ['axis', 'Along branch', 'Down the branch axis (5)']], setView), lens: seg('Projection', [['perspective', 'Perspective'], ['orthographic', 'Ortho', 'Orthographic, no perspective (O)']], (id) => { stage.setProjection(id); tools(); }), hold: button('Hold camera', 'hold', () => { stage.hold = !stage.hold; tools(); }, { title: 'Loading and resetting will not move the camera (H)', keep: true }), display: el('button', { type: 'button', class: 'btn', popovertarget: 'display-menu', 'aria-haspopup': 'true', html: `${icon('eye')}Display` }) };
  $('#tools-top').append(top.views, top.lens, top.hold, top.display); top.views.buttons.forEach((b) => b.removeAttribute('aria-pressed'));
  const low = { look: seg('Look', [['matte', 'Matte blue'], ['wire', 'Wire', 'Show the triangles (W)']], (id) => { ui.look = id; stage.setLook(id); tools(); }), route: seg('Show', [['leaf', 'Leaf', 'The actual result'], ['route', 'Route', 'The path you asked for'], ['both', 'Both']], (id) => { ui.route = id; refresh(); }), tool: seg('Branch', [['move', 'Move branch'], ['turn', 'Turn branch']], (id) => { ui.tool = ui.tool === id ? 'none' : id; stage.setBranchTool(ui.tool); tools(); }), cut: button('Section', 'cut', () => toggleSection(), { keep: true, title: 'Cut through the leaf and branch' }), clear: button('Clear trace', null, () => { ui.trace = []; refresh(); }, { keep: true }) };
  $('#tools-bottom').append(low.look, low.route, low.tool, low.cut, low.clear); low.clear.classList.remove('square');
  function tools() {
    bar.undo.disabled = !session.canUndo; bar.redo.disabled = !session.canRedo; bar.reverse.disabled = session.current.request.mode !== 'follow'; top.lens.set(stage.projection); top.hold.setAttribute('aria-pressed', String(stage.hold)); low.look.set(ui.look); low.route.set(ui.route); low.tool.set(ui.tool); low.cut.setAttribute('aria-pressed', String(!!ui.section));
    const free = view().result.request.mode === 'free'; low.route.buttons.slice(1).forEach((b) => { b.disabled = free; b.title = free ? 'Free posing has no intended route' : 'The path you asked for'; }); low.clear.hidden = !ui.show.trace || !ui.trace.some((t) => t.length > 1);
  }
  for (const b of document.querySelectorAll('.pane-name')) b.addEventListener('click', () => setView(b.dataset.view));
  $('#help-button').innerHTML = icon('help'); for (const b of [$('#preset-button'), $('#files-button')]) b.insertAdjacentHTML('beforeend', icon('down'));
  $('#help-menu').append(el('h3', {}, 'View'), el('dl', {}, ...[['Drag', 'Orbit'], ['Right-drag', 'Pan'], ['Scroll', 'Zoom'], ['1 to 5', 'Home, front, side, top, along branch'], ['O', 'Perspective or orthographic'], ['H', 'Hold camera'], ['W', 'Matte or wire'], ['X', 'Section']].flatMap(([k, t]) => [el('dt', {}, k), el('dd', {}, t)])), el('h3', {}, 'Editing'), el('dl', {}, ...[['Ctrl+Z', 'Undo'], ['Ctrl+Shift+Z', 'Redo'], ['Arrow keys', 'Nudge the focused slider, number or guide'], ['Double-click a label', 'Return that slider to its default']].flatMap(([k, t]) => [el('dt', {}, k), el('dd', {}, t)])), el('p', {}, 'A shape and routing study. It does not predict how a real plant bends.'));
  function displayMenu() {
    const d = ui.show, check = (k, label, off) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: d[k], disabled: off, 'data-show': k, onchange: (e) => { d[k] = e.target.checked; refresh(); if (k === 'diagnostics') displayMenu(); } }), label);
    $('#display-menu').replaceChildren(el('h3', {}, 'Leaf'), check('tint', 'Lighter back face'), check('edges', 'Left and right edge colours'), check('marks', '10 mm marks'), check('trace', 'Trace the free tip'), el('hr'), check('diagnostics', 'Diagnostics'), el('div', { style: 'padding-left:22px' }, check('contact', 'Contact start and end', !d.diagnostics), check('stretch', 'Stretch map', !d.diagnostics), check('frames', 'Direction frames', !d.diagnostics)));
  }
  for (const [menuId, buttonId, fill] of [['preset-menu', 'preset-button', presetMenu], ['files-menu', 'files-button', () => filesMenu()], ['help-menu', 'help-button', null], ['display-menu', null, displayMenu]]) {
    const menu = $(`#${menuId}`), owner = buttonId ? $(`#${buttonId}`) : top.display;
    menu.addEventListener('beforetoggle', (e) => { if (e.newState !== 'open') return; fill?.(); });
    menu.addEventListener('toggle', (e) => { owner.setAttribute('aria-expanded', String(e.newState === 'open')); if (e.newState !== 'open') return; const b = owner.getBoundingClientRect(), w = menu.offsetWidth; menu.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, b.left))}px`; menu.style.top = `${b.bottom + 6}px`; });
  }

  // ---- section -------------------------------------------------------------------------------------------
  const pane = {}; {
    pane.kind = seg('Cutting plane', Object.entries(PLANES).map(([id, p]) => [id, p.label, p.hint]), (id) => { ui.section.kind = id; const r = view().solid || view().result; ui.section.at = planeRange(id, r).start; aimSection(); });
    pane.range = el('input', { type: 'range', step: '0.5', 'aria-label': 'Section position' }); pane.range.addEventListener('input', () => { ui.section.at = +pane.range.value; applySection(); }); pane.canvas = el('canvas', { role: 'img', 'aria-label': 'The cut, to scale' }); pane.text = el('p'); pane.where = el('p');
    $('#section-pane').append(pane.kind, el('div', { class: 'line' }, pane.range, button('', 'flip', () => { ui.section.flip = !ui.section.flip; applySection(); }, { title: 'Show the other side', 'aria-label': 'Show the other side' }), button('', 'close', () => toggleSection(false), { title: 'Close section', 'aria-label': 'Close section' })), pane.where, pane.canvas, pane.text);
  }
  function toggleSection(on = !ui.section) { const r = view().solid; if (on && !r) return; ui.section = on ? { kind: ui.lastKind || 'leaf', at: planeRange(ui.lastKind || 'leaf', r).start, flip: false } : null; $('#section-pane').hidden = !on; if (!stage.hold && innerWidth > 720) { stage.setPad(on ? 272 : 0); stage.frame('home', { instant: true }); } if (on) aimSection(); else { stage.setSection(null); if (stage.pad && stage.hold) stage.setPad(0); tools(); } }
  function aimSection() { ui.lastKind = ui.section.kind; ui.section.flip = !stage.sideFacing(ui.section.kind, ui.section.at); syncSectionRange(); applySection(); }
  function syncSectionRange() { if (!ui.section) return; const r = view().solid || view().result, q = planeRange(ui.section.kind, r); ui.section.at = Math.max(q.min, Math.min(q.max, ui.section.at)); pane.range.min = q.min; pane.range.max = q.max; pane.range.value = ui.section.at; pane.kind.set(ui.section.kind); }
  function applySection() { stage.setSection(ui.section); drawSection(); tools(); }
  function drawSection() {
    const q = stage.sectionResult; if (!ui.section || !q) return; const { kind } = ui.section, r = view().solid || view().result, range = planeRange(kind, r); pane.range.style.setProperty('--b', (q.at - range.min) / (range.max - range.min));
    pane.where.textContent = `${PLANES[kind].hint}, ${fmt(Math.abs(q.at) < 0.05 ? 0 : q.at)} mm ${range.from}.`;
    const c = pane.canvas, W = c.clientWidth, H = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1); c.width = W * dpr; c.height = H * dpr; const g = c.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
    const near = q.leaf.flat.map((l) => { const cx = l.reduce((a, p) => a + p[0], 0) / l.length, cy = l.reduce((a, p) => a + p[1], 0) / l.length; return { l, cx, cy, d: Math.hypot(cx, cy) }; }).sort((a, b) => a.d - b.d)[0]; let cx = 0, cy = 0, k = W / 40;
    if (kind === 'leaf' && near) { const xs = near.l.map((p) => p[0]), ys = near.l.map((p) => p[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys); k = Math.min(W * 0.86 / Math.max(w, 8), H * 0.6 / Math.max(h, 2), 14); cx = (Math.max(...xs) + Math.min(...xs)) / 2; cy = (Math.max(...ys) + Math.min(...ys)) / 2 - H * 0.12 / k; }
    else if (near) { const [tx, ty] = planeBasis(q.plane).to2(r.route ? spineAt(r, (r.route.contactStart + r.route.contactEnd) / 2) : r.fixture.branch.center), all = q.leaf.flat.flat(); [cx, cy] = all.reduce((a, p) => (Math.hypot(p[0] - tx, p[1] - ty) < Math.hypot(a[0] - tx, a[1] - ty) ? p : a)); }
    const path = (l) => { g.beginPath(); l.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](W / 2 + (p[0] - cx) * k, H / 2 - (p[1] - cy) * k)); g.closePath(); };
    for (const l of q.branch.flat) { path(l); g.fillStyle = COLOR.cutBark; g.fill(); g.strokeStyle = COLOR.barkDark; g.lineWidth = 1; g.stroke(); } for (const l of q.leaf.flat) { path(l); g.fillStyle = COLOR.front; g.fill(); g.strokeStyle = '#12283d'; g.lineWidth = 1; g.stroke(); }
    const n = k > 6 ? 5 : 10; g.fillStyle = '#52616c'; g.fillRect(W - 10 - n * k, H - 9, n * k, 2); g.font = '11px system-ui, sans-serif'; g.textAlign = 'right'; g.fillText(`${n} mm`, W - 10, H - 13);
    const thick = (l) => { let a = 0, p = 0; l.forEach((u, i) => { const v = l[(i + 1) % l.length]; a += (u[0] * v[1] - u[1] * v[0]) / 2; p += Math.hypot(u[0] - v[0], u[1] - v[1]); }); a = Math.abs(a); const t = (p / 2 - Math.sqrt(Math.max(0, p * p / 4 - 4 * a))) / 2; return { t, w: a / t }; }, m = near && thick(near.l);
    pane.text.textContent = m ? `${kind === 'leaf' ? `${fmt(m.w)} mm across, ` : ''}${fmt(m.t, 2)} mm thick in this cut. ${q.leaf.triangles.length} leaf and ${q.branch.triangles.length} branch triangles cut.${kind === 'leaf' ? '' : ' Close-up, 40 mm wide.'}` : 'This plane misses the leaf.'; pane.measured = m;
  }

  // ---- keyboard ---------------------------------------------------------------------------------------------
  addEventListener('keydown', (e) => {
    const typing = e.target.matches?.('input[type="text"]'), number = e.target.matches?.('input[type="number"]'), k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !typing) { if (k === 'z') { e.preventDefault(); if (e.shiftKey ? session.canRedo : session.canUndo) (e.shiftKey ? redo : undo)(); } else if (k === 'y') { e.preventDefault(); if (session.canRedo) redo(); } return; }
    if (typing || number || e.altKey || e.ctrlKey || e.metaKey) return; const v = { 1: 'home', 2: 'front', 3: 'side', 4: 'top', 5: 'axis' }[k];
    if (v) setView(v); else if (k === 'o') top.lens.buttons[stage.projection === 'perspective' ? 1 : 0].click(); else if (k === 'h') top.hold.click(); else if (k === 'w') low.look.buttons[ui.look === 'matte' ? 1 : 0].click(); else if (k === 'x') toggleSection();
  });
  main.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], zoom = { '+': 0.9, '=': 0.9, '-': 1 / 0.9 }[e.key]; if (!step && !zoom) return; e.preventDefault();
    const dir = stage.camera.position.clone().sub(stage.controls.target).normalize(); let r = stage.distance(); if (zoom) r *= zoom; else { const az = Math.atan2(dir.x, dir.z) + step[0] * 0.12, po = Math.max(0.02, Math.min(Math.PI - 0.02, Math.acos(dir.y) + step[1] * 0.12)); dir.set(Math.sin(po) * Math.sin(az), Math.cos(po), Math.sin(po) * Math.cos(az)); } stage.moveCamera(stage.controls.target.clone(), dir, r, true);
  });
  for (const k of ['pose', 'values']) { const b = $(`#tab-${k}`); b.addEventListener('click', () => panel.tab(k)); b.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const o = k === 'pose' ? 'values' : 'pose'; panel.tab(o); $(`#tab-${o}`).focus(); } }); }

  // ---- start ---------------------------------------------------------------------------------------------------
  stage.toolbars = [$('#tools-top'), $('#tools-bottom')]; refresh(); syncSequence(); $('#preset-name').textContent = ui.origin.name; stage.frame('home', { instant: true });

  // Hooks for scripted browser checks and benchmarks.
  const short = (p) => (p.startsWith('request.') || p.startsWith('fixture.') ? p : CONTROLS.find((c) => c.path.endsWith(`.${p}`))?.path ?? p);
  const spread = (a) => { const s = [...a].sort((x, y) => x - y), q = (p) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; return s.length ? { n: s.length, p50: q(0.5), p95: q(0.95), worst: s.at(-1) } : null; };
  window.__studio = {
    session, stage, sequence, ui, presets: PRESETS, get current() { return session.current; }, get valid() { return session.valid; }, get shown() { return view(); }, get camera() { return stage.cameraState(); },
    get renderer() { const i = stage.renderer.info, gl = stage.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); return { calls: i.render.calls, triangles: i.render.triangles, gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'not reported', size: stage.size, pixelRatio: stage.renderer.getPixelRatio() }; },
    controls: CONTROLS.map((c) => c.path), drag: (path, value) => { path = short(path); queueEdit(patchFor(path, value, session.current), { key: path, item: CONTROLS.find((c) => c.path === path) }); return presented(); }, drop: () => { endEdit(); return presented(); },
    setControl: async (path, value) => { path = short(path); queueEdit(patchFor(path, value, session.current), { key: path, item: CONTROLS.find((c) => c.path === path) || null }); await presented(); endEdit(); return session.current.status; },
    loadPreset: (id) => { loadPreset(PRESETS.find((p) => p.id === id)); return presented(); }, setMode: (m) => { setMode(m); return presented(); }, undo: () => { undo(); return presented(); }, redo: () => { redo(); return presented(); }, reset: () => { reset(); return presented(); }, setView: (n) => { setView(n, { instant: true }); return presented(); }, aimGuide: (p) => { const q = aimGuide(p, performance.now()); const lost = !!ui.guideLost; if (lost) { ui.guideLost = null; guide.classList.remove('lost'); } else endEdit(); return { status: q.status, wrap: q.wrap, lost }; },
    setSection: (s) => { if (!s) { toggleSection(false); return presented(); } if (!ui.section) toggleSection(true); ui.section.kind = s.kind; ui.section.at = s.at ?? planeRange(s.kind, view().solid).start; aimSection(); return presented(); }, get section() { const q = stage.sectionResult; return q && { leafSegments: q.leaf.segments.length, branchSegments: q.branch.segments.length, leafLoops: q.leaf.loops.length, branchLoops: q.branch.loops.length, open: q.leaf.open + q.branch.open, measured: pane.measured }; },
    renderOnce: () => { stage.invalidate(); return presented(); }, displayDigest: (which = 'leaf') => bufferDigest(stage[which].geometry?.attributes.position.array ?? stage[which].mesh.geometry.attributes.position.array), get allocations() { return { leaf: stage.leaf.allocations, ghost: stage.ghost.allocations }; }, importText, exportText: (k) => exportsOf[k]()[1],
    stats: { get raw() { return stats; }, clear() { stats.edits.length = 0; }, summary() { const e = stats.edits; return { label: 'Measured in this browser, milliseconds', generation: spread(e.map((q) => q.generation)), validation: spread(e.map((q) => q.validation)), drawSubmit: spread(e.map((q) => q.draw)), inputToPresented: spread(e.map((q) => q.presented)), note: 'drawSubmit is time inside the draw call on the main thread. inputToPresented runs from the input event to the first animation frame after the drawing was submitted.' }; } },
    show: (o) => { Object.assign(ui.show, o); refresh(); return presented(); }, setLook: (id) => { low.look.buttons.find((b) => b.dataset.id === id).click(); return presented(); }, setRoute: (id) => { ui.route = id; refresh(); return presented(); }, presented,
  };
  document.documentElement.dataset.ready = 'true';
}

try { start(); } catch (e) {
  const f = $('#fatal'); f.hidden = false; f.textContent = /webgl/i.test(e.message) ? 'This browser could not start WebGL, which the 3D view needs. Turn on hardware acceleration or try another browser.' : `The editor could not start: ${e.message}`; throw e;
}
