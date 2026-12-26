import * as THREE from 'three';
import { Viewport } from './viewport.js';
import { createEngine } from './engine.js';
import { createChrome } from './ui/chrome.js';
import { createInspector, minimumFor, statusName, sentence, shortReason } from './ui/inspector.js';
import { createSectionPanel } from './ui/section-panel.js';
import { createReview } from './review.js';
import { h, download, fmt } from './ui/dom.js';
import { storage, fixtureFiles, loadFixture } from './store.js';
import { createLocator } from './anchors.js';
import { parentFaceId } from '../core/anchors.js';
import { anchorFromHit } from '../core/mesh.js';
import { sectionMesh } from '../metrics/index.js';
import { orthoViews } from './camera-rig.js';
import { installHooks } from './hooks.js';

const PRESET_NAMES = { showcase: 'Showcase', groove: 'Groove', backside: 'Backside', budget40: 'Budget 40k', budget120: 'Budget 120k', transferStamp: 'Transfer stamp' };
const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

const app = {
  state: {
    tool: 'groove', brush: { radius: 0.11, strength: 0.045, falloff: 0.7, spacing: 0.25, stamp: 'ring' }, selected: null,
    view: 'A', wipe: 0.5, wire: false, color: 'clay', diagnostics: false, light: 'studio', ortho: false, orthoName: '', held: false,
    section: { on: false, axis: 'x', offset: 0, cutaway: false }, inspector: innerWidth > 760, busy: false, grow: true,
    statusKind: 'busy', message: 'Loading', countsText: [], timesText: '', strokes: [], report: null, request: null, stale: false,
  },
  commands: {},
};
const s = app.state, c = app.commands;
let engine, viewport, chrome, inspector, sectionPanel, review;
let drag = null, held = null, notice = null, noticeTimer = 0, strokeSeq = 1, entry = 'preset:showcase', paths = {}, locators = {}, previewing = null, scheduled = false, defaults = null;
let waiting = [], building = [], sendTimer = 0; // painted strokes not yet sent, and those the host is working on
const timing = { build: null, previewLatency: [], previewCore: [], presentation: [] };

function set(patch) {
  Object.assign(s, patch);
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => { scheduled = false; refresh(); });
}
function refresh() {
  describe();
  if (viewport) viewport.topInset = review.el.hidden ? 22 : 112;
  chrome.update(s); inspector.update(s); sectionPanel.update(s); review.update(s);
  document.body.classList.toggle('with-inspector', s.inspector);
  for (const w of ['A', 'B']) {
    const d = (s.stale ? s.liveDisplays : s.report?.displays)?.[w], tag = viewport?.[`tag${w}`];
    if (!tag || !s.counts?.[w]) continue;
    const mark = s.stale ? ', last valid' : d?.rolledBack ? ', requested level rejected' : d?.rejected ? ', rejected level' : '';
    tag.textContent = `${w}  ${fmt.int(s.counts[w].triangles)} triangles${mark}`;
    tag.classList.toggle('bad', Boolean(d?.rejected && !d?.rolledBack));
  }
}

function say(text, ms = 4200, bad = false) {
  notice = { text, bad };
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice = null; set({}); }, ms);
  set({});
}

// The core estimates how many triangles the strokes need. Raising the budget stays the person's decision.
function neededBudget() {
  const need = Math.max(0, ...(s.report?.witnesses ?? []).map((w) => w?.budgetEstimate ?? 0));
  return s.report?.status === 'infeasible' && need > (s.request?.budget?.triangles ?? Infinity) ? Math.ceil(need * 1.12 / 1000) * 1000 : 0;
}

function describe() {
  s.raiseTo = neededBudget();
  const r = s.report, rejected = ['A', 'B'].filter((w) => r?.displays?.[w]?.rolledBack || r?.displays?.[w]?.rejected);
  if (r) {
    s.statusKind = r.status === 'ok' ? (rejected.length ? 'infeasible' : 'ok') : r.status;
    if (r.status !== 'ok') s.message = `${statusName(r.status)}: ${sentence(r.message)}.${s.stale ? ' Showing the last valid mesh.' : ' Showing the unaccepted mesh, because no valid one exists yet.'}`;
    else if (rejected.length) s.message = rejected.map((w) => { const d = r.displays[w]; return d.rolledBack ? `Display ${w} rejected and rolled back: ${shortReason(d)}` : `Display ${w} is a rejected level, shown for inspection`; }).join('. ') + '.';
    else { const missed = r.checks.filter((k) => k.pass === false).length; s.message = missed ? `Valid. ${missed} target${missed > 1 ? 's' : ''} not met, see Requested and achieved.` : 'All checks met'; }
  }
  if (s.busy) { s.statusKind = 'busy'; s.message = 'Refining. The view stays live.'; }
  if (notice) { s.message = notice.text; if (notice.bad) s.statusKind = 'invalid-input'; }
  s.countsText = ['A', 'B'].filter((w) => s.counts?.[w]).map((w) => [w, `${fmt.int(s.counts[w].triangles)} tris`]);
  if (timing.build) s.timesText = `Build ${fmt.ms(timing.build)}`;
}

// ---- results from the host

function applyState(next) {
  // Connectivity on screen is frozen while the pointer is down; a result that arrives meanwhile waits for release.
  if (drag) { held = held ? { ...next, meshes: { ...held.meshes, ...next.meshes }, settled: [...(held.settled ?? []), ...(next.settled ?? [])], refused: next.refused ?? held.refused, raised: next.raised ?? held.raised } : next; return; }
  const first = !viewport.displays.A || next.fixtureName;
  for (const w of ['A', 'B']) if (next.meshes[w]) { viewport.setMesh(w, next.meshes[w]); locators[w] = createLocator(next.meshes[w]); }
  for (const w of ['A', 'B']) if (!next.meshes[w] && previewing?.includes(w)) restorePositions(w);
  previewing = null; notice = null;
  if (next.fixtureName) Object.assign(s, { title: next.fixtureName, materials: next.materials, regions: next.regions, warnings: next.warnings, seams: next.seams ?? [] });
  const r = next.report;
  paths = next.paths;
  timing.build = r.timings?.total ?? next.commitMs ?? next.hostMs;
  timing.host = { hostMs: next.hostMs, packMs: next.packMs, timings: r.timings };
  Object.assign(s, {
    report: r, request: r.request, stale: next.stale, liveRequest: next.liveRequest, hash: next.hash, counts: next.counts, liveDisplays: next.liveDisplays, canUndo: next.canUndo, canRedo: next.canRedo,
    strokes: r.request?.strokes ?? [], selected: (r.request?.strokes ?? []).some((k) => k.id === s.selected) ? s.selected : null,
  });
  for (const k of s.strokes) { const n = /^s(\d+)$/.exec(k.id); if (n) strokeSeq = Math.max(strokeSeq, Number(n[1]) + 1); }
  if (first) {
    viewport.setScene(viewport.displays.A.mesh, r.request.camera);
    viewport.resetCamera();
    s.ortho = viewport.rig.isOrtho; s.orthoName = '';
  }
  if (next.settled) building = building.filter((k) => !next.settled.includes(k.stroke.id));
  if (next.fixtureName) waiting = [];
  showPending(); recolor(); showSelected(); updateSection(true); updateFacts();
  set({});
  if (next.refused) say(refusal(next.refused), 9000, true);
  else if (next.relaxed) say(`Stroke kept. Display ${next.relaxed.join(' and ')} now misses one of its limits, so it is shown for inspection; see Displays.`, 9000);
  else if (next.raised) say(`Triangle budget raised from ${fmt.int(next.raised.from)} to ${fmt.int(next.raised.to)} so that the new strokes fit.`, 6000);
}
function refusal({ code, message, witnesses }) {
  const need = Math.max(0, ...witnesses.map((w) => w?.budgetEstimate ?? 0));
  if (code === 'feature-sampling' && need) return `That stroke was not added: the piece would need about ${fmt.int(need)} triangles. ${s.grow ? 'Remove a stroke or use a larger radius.' : 'Raise the budget, or switch on Raise for new strokes.'}`;
  return `That stroke was not added: ${sentence(message)}.`;
}

function restorePositions(w) { const m = viewport.displays[w].mesh; viewport.setPositions(w, m.positions, m.normals); }

async function run(name, args) {
  try {
    const next = await engine.call(name, args);
    if (next.failed) { report(next.failed); return null; }
    applyState(next);
    return next;
  } catch (error) {
    say(`Numerical failure: ${sentence(error.message)}. The view is unchanged.`, 9000, true);
    return null;
  }
}
const report = (f) => say(`${statusName(f.status)}: ${sentence(f.message)}.${f.witnesses?.length ? ` Witness: ${JSON.stringify(f.witnesses[0]).slice(0, 140)}` : ''}`, 12000, true);

// ---- strokes

const activeStroke = () => s.strokes.find((k) => k.id === s.selected);
const visible = () => s.view === 'wipe' ? ['A', 'B'] : [s.view];

function sendPreview(op) {
  if (engine.busyCommit) return;
  const which = visible(), t0 = performance.now();
  engine.preview({ op, which }, (res) => {
    if (res.failed) { say(`Preview paused: ${sentence(res.failed.message)}`); return; }
    if (!editing) return;
    for (const w of which) {
      if (res.hash[w] !== s.hash[w]) return;
      viewport.setPositions(w, res.out[w].positions, res.out[w].normals, true);
    }
    previewing = [...new Set([...(previewing ?? []), ...which])];
    timing.previewLatency.push(performance.now() - t0);
    timing.lastPreview = res.previewMs; timing.previewCore.push(res.previewMs);
    updateSection(false, true);
    if (editing) showSelected();
  });
}

// Pointer noise would read as a train of tiny turns, so points within a small band of the chord are left out.
function thin(points, tolerance) {
  if (points.length < 3) return points;
  const a = points[0].p, b = points.at(-1).p, ab = b.clone().sub(a), len = ab.lengthSq();
  let worst = 0, at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const ap = points[i].p.clone().sub(a), t = len ? Math.max(0, Math.min(1, ap.dot(ab) / len)) : 0, d = ap.addScaledVector(ab, -t).length();
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tolerance) return [points[0], points.at(-1)];
  return [...thin(points.slice(0, at + 1), tolerance), ...thin(points.slice(at), tolerance).slice(1)];
}

function strokeFromDrag(tolerance = 0.12) {
  const { radius, strength, falloff, spacing, stamp } = s.brush, points = thin(drag.points, radius * tolerance);
  const stroke = { id: drag.id, kind: drag.kind, points: points.map((q) => q.anchor), radius, strength, falloff, spacing };
  if (drag.kind === 'stamp') stroke.stamp = stamp;
  return { stroke, points, component: drag.component };
}

function showPending() {
  viewport.setPending([...building, ...waiting, ...(drag ? [...drag.done, ...(drag.points.length ? [strokeFromDrag(0.04)] : [])] : [])]);
}

// One build runs at a time. Strokes painted meanwhile wait together and then share the next one, so quick drawing never
// builds a backlog. On the main thread a build stops the pointer, so there it waits for a pause.
function sendStrokes() {
  clearTimeout(sendTimer);
  if (building.length || !waiting.length || drag) return;
  if (engine.mode !== 'worker' && performance.now() - paintedAt < 700) { sendTimer = setTimeout(sendStrokes, 720 - (performance.now() - paintedAt)); return; }
  building = waiting; waiting = [];
  const sent = building;
  run('commit', { op: { type: 'add', strokes: sent.map((k) => k.stroke) }, auto: s.grow }).then(() => {
    // Normally applyState has already taken them off; after an error nothing arrived and they must not linger. While
    // the pointer is down the result is held, and the strokes stay on screen until it is shown.
    if (!held && building === sent) { building = []; showPending(); }
    sendStrokes();
  });
}
let paintedAt = 0;

// Ends the piece of path in hand. A single point makes a dab, but not a groove.
function finishPiece() {
  if (drag.points.length > 1 || (drag.kind === 'stamp' && drag.points.length)) { drag.done.push(strokeFromDrag()); }
  drag.points = [];
}

const handlers = {
  tool: () => s.tool,
  paintStart(hit, at) {
    clearTimeout(sendTimer);
    drag = { id: null, kind: s.tool, component: null, points: [], done: [], at };
    s.selected = null;
    viewport.setStrokePath(null);
    if (hit) { drag.component = hit.component; addPoint(hit); }
    viewport.setBrush(hit, s.brush.radius, s.brush.radius * (1 - s.brush.falloff));
    return true;
  },
  paintMove(hit, at) {
    if (!drag) return;
    viewport.setBrush(hit, s.brush.radius, s.brush.radius * (1 - s.brush.falloff));
    const last = drag.points.at(-1), px = at && drag.at ? Math.hypot(at.x - drag.at.x, at.y - drag.at.y) : 0;
    drag.at = at;
    // A stroke never bridges a gap. Off the piece the brush lifts and goes on where it comes back, as a stroke of its
    // own; the same happens on another sheet, or where the sheet in front hides the way.
    if (!hit) { if (last) { finishPiece(); showPending(); } return; }
    const step = last ? hit.point.distanceTo(last.p) : 0;
    if (last && (hit.component !== drag.component || step > Math.max(2 * s.brush.radius, 10 * px / viewport.rig.pixelsPerUnit(hit.point)))) finishPiece();
    else if (last && step < Math.max(s.brush.radius * 0.15, 3 / viewport.rig.pixelsPerUnit(hit.point))) return;
    drag.component = hit.component;
    addPoint(hit);
  },
  paintEnd(cancelled) {
    if (!drag) return;
    finishPiece();
    const { done } = drag;
    drag = null; paintedAt = performance.now();
    if (!cancelled) waiting.push(...done);
    if (held) { const h2 = held; held = null; applyState(h2); } else showPending();
    if (!cancelled && !done.length) say(`Drag along the surface to ${s.tool === 'ridge' ? 'raise a ridge' : 'cut a groove'}.`);
    sendStrokes();
  },
  select(hit) {
    let best = null, min = Infinity;
    if (hit) for (const k of s.strokes) {
      const line = strokeLine(k, hit.which);
      if (!line) continue;
      const p = new THREE.Vector3(), q = new THREE.Vector3(), out = new THREE.Vector3(), seg = new THREE.Line3(p, q);
      for (let i = 0; i < line.length; i += 3) {
        p.fromArray(line, i); q.fromArray(line, Math.min(line.length - 3, i + 3));
        const d = seg.closestPointToPoint(hit.point, true, out).distanceTo(hit.point);
        if (d < k.radius * 1.15 && d < min) { min = d; best = k.id; }
      }
    }
    c.select(best);
  },
  hover(p) {
    hoverAt = p;
    if (!hoverFrame) hoverFrame = requestAnimationFrame(() => { hoverFrame = 0; hover(); });
  },
  lockedNotice: () => say('The measured camera is held. Press H to release it.'),
  wipe: (v) => { s.wipe = v; viewport.set({ wipe: v }); },
  sectionMove: (offset) => c.setSection({ offset }),
  camera() { if (s.orthoName) set({ orthoName: '' }); },
  frame(t) { if (timing.lastFrame) { timing.presentation.push(t - timing.lastFrame); if (timing.presentation.length > 600) timing.presentation.shift(); } timing.lastFrame = t; },
};
let hoverAt = null, hoverFrame = 0, editing = null;

function addPoint(hit) {
  const mesh = viewport.displays[hit.which].mesh;
  if (!drag.points.length) drag.id = `s${strokeSeq++}`;
  drag.points.push({ p: hit.point.clone(), n: hit.normal.clone(), anchor: anchorFromHit(mesh, hit.face, hit.bary) });
  showPending();
}

function hover() {
  const p = hoverAt, brush = ['groove', 'ridge', 'stamp'].includes(s.tool);
  const hit = p && !drag && (brush || s.diagnostics || s.tool === 'select') ? viewport.pick(p.x, p.y) : null;
  if (!drag) viewport.setBrush(brush ? hit : null, s.brush.radius, s.brush.radius * (1 - s.brush.falloff));
  viewport.canvas.style.cursor = viewport.space || !hit ? '' : brush ? 'crosshair' : s.tool === 'select' ? 'pointer' : '';
  if (s.diagnostics) inspector.setReadout(hit ? ancestry(hit) : null);
}

// Parent chain by the documented id scheme is the core's business; here it is followed through the mesh's own data.
function ancestry(hit) {
  const m = viewport.displays[hit.which].mesh, f = hit.face, root = m.faceRoot[f];
  let v = 0; for (let k = 1; k < 3; k++) if (hit.bary[k] > hit.bary[v]) v = k;
  const vi = m.indices[3 * f + v], chain = parentChain(m, f);
  const name = (table, id) => { const e = table?.[id]; return e?.name ? `${e.name} (${id})` : String(id); };
  return [
    ['Display', hit.which], ['Face', `${m.faceId[f]}, depth ${m.faceDepth[f]}`], ['Parents', chain], ['Root face', String(root)],
    ['Region', name(s.regions, m.faceRegion[f])], ['Material', name(s.materials, m.faceMaterial[f])],
    ['Vertex', `${vi}, anchor ${m.anchorId[vi]}`], ['Anchor', `root ${m.anchorFace[vi]} at ${m.anchorBary[3 * vi]}, ${m.anchorBary[3 * vi + 1]}, ${m.anchorBary[3 * vi + 2]} of 8192`],
    ['Measured error', `${fmt.num(m.faceError[f], 2)} du`],
  ];
}
function parentChain(m, f) {
  const chain = [];
  for (let id = m.faceParent[f]; id >= 0 && chain.length < 64; id = parentFaceId(id)) chain.push(id);
  if (!chain.length) return 'none, this is a root face';
  return chain.length > 4 ? `${chain.slice(0, 3).join(' \u2190 ')} \u2190 \u2026 ${chain.length} levels up to root ${m.faceRoot[f]}` : chain.join(' \u2190 ');
}

function strokeLine(stroke, which) {
  const locate = locators[which], positions = viewport.displays[which]?.live, pts = paths[stroke.id] ?? stroke.points;
  if (!locate || !pts) return null;
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = locate(positions, pts[i]);
    if (!p) continue;
    out.push(...p);
    const n = pts[i + 1];
    if (n && n.face === pts[i].face) for (let k = 1; k < 8; k++) { const q = locate(positions, { face: n.face, bary: n.bary.map((b, j) => pts[i].bary[j] + (b - pts[i].bary[j]) * k / 8) }); if (q) out.push(...q); }
  }
  return new Float32Array(out);
}
function seamLine() {
  const locate = locators.A, m = viewport.displays.A?.mesh, out = [], steps = 12;
  if (m) for (const [a, b] of s.seams ?? []) {
    const at = (t) => locate(m.positions, { face: a.face, bary: a.bary.map((v, j) => v * (1 - t) + b.bary[j] * t) });
    for (let i = 0; i < steps; i++) out.push(...at(i / steps), ...at((i + 1) / steps));
  }
  return new Float32Array(out);
}
function showSelected() {
  const k = activeStroke();
  viewport.setStrokePath(k ? strokeLine(k, visible()[0]) : null, true);
}

// ---- diagnostics

const logRange = (lists, floor) => {
  let lo = Infinity, hi = floor;
  for (const l of lists) { const sorted = Float64Array.from(l.filter((v) => v > floor)).sort(); if (sorted.length) { lo = Math.min(lo, sorted[Math.floor(sorted.length * 0.02)]); hi = Math.max(hi, sorted[Math.floor(sorted.length * 0.995)]); } }
  if (!Number.isFinite(lo)) lo = floor;
  const a = Math.floor(Math.log10(lo)), b = Math.max(a + 1, Math.ceil(Math.log10(hi)));
  return [a, b];
};
const power = (e) => e >= 0 && e < 4 ? String(10 ** e) : `1e${e}`.replace('-', '\u2212');

async function recolor() {
  const mode = s.diagnostics ? s.color : 'clay', live = ['A', 'B'].filter((w) => viewport.displays[w]);
  viewport.set({ color: mode === 'limit' ? viewport.settings.color : mode, borders: s.diagnostics });
  viewport.setSeam(s.diagnostics ? seamLine() : null);
  if (mode === 'density' || mode === 'error') {
    const values = Object.fromEntries(live.map((w) => {
      const m = viewport.displays[w].mesh;
      if (mode === 'error') return [w, m.faceError];
      const p = m.positions, out = new Float64Array(m.faceRoot.length);
      for (let t = 0; t < out.length; t++) {
        const [a, b, d] = [3 * m.indices[3 * t], 3 * m.indices[3 * t + 1], 3 * m.indices[3 * t + 2]];
        const x1 = p[b] - p[a], y1 = p[b + 1] - p[a + 1], z1 = p[b + 2] - p[a + 2], x2 = p[d] - p[a], y2 = p[d + 1] - p[a + 1], z2 = p[d + 2] - p[a + 2];
        out[t] = 2 / Math.hypot(y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2);
      }
      return [w, out];
    }));
    // A and B share one range, otherwise the same colour would mean different values across the wipe.
    const [a, b] = logRange(Object.values(values), mode === 'error' ? 1e-9 : 1e-3);
    for (const w of live) viewport.setScalars(w, Float32Array.from(values[w], (v) => (Math.log10(Math.max(v, 1e-12)) - a) / (b - a)));
    const n = b - a, stride = Math.ceil(n / 4), ticks = [];
    for (let e = a; e <= b; e += stride) ticks.push(power(e));
    if ((b - a) % stride) ticks.push(power(b));
    inspector.setLegend(mode === 'error' ? { title: 'Measured deviation from the true surface, du', ticks, note: 'Sampled at edge midpoints and the centroid of each triangle.' } : { title: 'Triangle density, triangles per du\u00b2', ticks });
  } else if (mode === 'material') {
    const used = [...new Set(live.flatMap((w) => [...new Set(viewport.displays[w].mesh.faceMaterial)]))].sort((x, y) => x - y);
    inspector.setLegend({ swatches: used.map((i) => [i, s.materials?.[i]?.name ?? `Material ${i}`]) });
  } else if (mode === 'limit') await showLimit();
  else inspector.setLegend(null);
}

async function showLimit() {
  const which = visible(), key = which.map((w) => s.hash[w]).join();
  const data = {};
  for (const w of which) data[w] = await engine.call('reference', { which: w });
  if (s.color !== 'limit' || which.map((w) => s.hash[w]).join() !== key) return;
  let max = 0;
  for (const w of which) { const sorted = Float32Array.from(data[w].signed, Math.abs).sort(); max = Math.max(max, sorted[Math.floor(sorted.length * 0.999)]); }
  const e = Math.floor(Math.log10(Math.max(max, 1e-9))), m = max / 10 ** e, top = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * 10 ** e;
  for (const w of which) viewport.setReference(w, { ...data[w], scalar: Float32Array.from(data[w].signed, (v) => 0.5 + v / top / 2) });
  viewport.set({ color: 'limit' });
  inspector.setLegend({ diverging: true, title: 'True surface relative to the display, du', ticks: [`\u2212${fmt.num(top)} below`, '0', `+${fmt.num(top)} above`], note: `Drawn as the level ${data[which[0]].level} reference, whose vertices lie exactly on the true surface. Where the display is just as fine the two share vertices and read zero; use Error there.` });
}

function updateFacts() {
  const r = s.report, t = r.timings ?? {}, list = [];
  for (const k of ['work', 'A', 'B', 'eval']) if (s.counts?.[k]) list.push([{ work: 'Work mesh', A: 'Display A', B: 'Display B', eval: 'Evaluation grid' }[k], `${fmt.int(s.counts[k].triangles)} tris, ${fmt.int(s.counts[k].vertices)} verts`]);
  for (const [k, v] of Object.entries(t)) if (typeof v === 'number') list.push([`Time, ${k.replace(/([A-Z])/g, ' $1').toLowerCase()}`, fmt.ms(v)]);
  if (r.binding?.bindingId) list.push(['Binding', String(r.binding.bindingId).slice(0, 16)]);
  if (r.binding?.parentBinding) list.push(['Parent binding', String(r.binding.parentBinding).slice(0, 16)]);
  if (s.hash?.A) list.push(['Mesh hash A', s.hash.A.slice(0, 12)]);
  if (s.hash?.B) list.push(['Mesh hash B', s.hash.B.slice(0, 12)]);
  list.push(['Core runs in', engine.mode === 'worker' ? 'a worker' : 'the page (workers blocked)']);
  inspector.setFacts(list);
}

// ---- section

let sectionBusy = false, sectionAgain = false;
function updateSection(numbers = true, liveOnly = false) {
  if (!s.section.on || !viewport.displays.A) { viewport.setSection(null); return; }
  const { axis, offset, cutaway } = s.section, point = AXES[axis].map((v) => v * offset), cuts = {}, data = {};
  for (const w of ['A', 'B']) {
    const d = viewport.displays[w];
    data[w] = sectionMesh({ positions: d.live, indices: d.mesh.indices }, { point, normal: AXES[axis] });
    const seg = [];
    for (const p of data[w].polylines) {
      for (let i = 0; i + 3 < p.points.length; i += 3) for (let k = 0; k < 6; k++) seg.push(p.points[i + k]);
      if (p.closed && p.points.length > 6) seg.push(...p.points.slice(-3), ...p.points.slice(0, 3));
    }
    cuts[w] = new Float32Array(seg);
  }
  viewport.setSection({ axis, offset, cutaway }, cuts);
  sectionPanel.setData({ ...data, feature: featureOnCut(data.A, axis) });
  if (!numbers || liveOnly) return;
  if (sectionBusy) { sectionAgain = true; return; }
  sectionBusy = true;
  engine.quiet('section', { point, normal: AXES[axis] }).then((r) => { sectionPanel.setData({ ref: { polylines: r.ref } }); sectionPanel.setNumbers(r.compare, r.level); }, () => sectionPanel.setNumbers(null))
    .finally(() => { sectionBusy = false; if (sectionAgain) { sectionAgain = false; updateSection(true); } });
}

// The stroke centreline crossing nearest to the plane, used by the Feature button.
function featureOnCut(section, axis) {
  const a = 'xyz'.indexOf(axis), [ui, vi] = [[1, 2], [0, 2], [0, 1]][a];
  let best = null;
  for (const k of s.strokes) {
    const line = strokeLine(k, 'A');
    if (line) for (let i = 0; i < line.length; i += 3) { const d = Math.abs(line[i + a] - s.section.offset); if (!best || d < best.d) best = { d, u: line[i + ui], v: line[i + vi], span: k.radius * 6 }; }
  }
  return best && best.d < 0.5 && section.polylines.length ? best : null;
}

// ---- commands

function select(id) { set({ selected: id }); showSelected(); }
Object.assign(c, {
  setTool(tool) { set({ tool, selected: tool === 'select' ? s.selected : null }); if (tool !== 'select') viewport.setStrokePath(null); hover(); },
  setStamp(stamp) { const k = activeStroke(); s.brush.stamp = stamp; if (k) run('commit', { op: { type: 'replace', stroke: { ...k, stamp } }, auto: s.grow }); else set({}); },
  brushInput(key, value) {
    const k = activeStroke();
    if (k) { editing = { ...k, [key]: value }; sendPreview({ type: 'replace', stroke: editing }); } else s.brush[key] = value;
    if (key === 'radius' || key === 'falloff') hover();
  },
  async brushCommit(key, value) {
    const k = activeStroke();
    if (!k) { s.brush[key] = value; return; }
    engine.dropPreview();
    if (k[key] === value) { if (previewing) { for (const w of previewing) restorePositions(w); previewing = null; } editing = null; return; }
    editing = null;
    await run('commit', { op: { type: 'replace', stroke: { ...k, [key]: value } }, auto: s.grow });
  },
  select,
  removeStroke: (id) => run('commit', { op: { type: 'remove', id } }),
  useMinimum: (w) => c.setDisplaySpec(w, { mode: 'proxy', triangles: minimumFor(s.report.displays[w]) }),
  raiseBudget: () => s.raiseTo && c.setBudget(s.raiseTo),
  setBudget: (triangles) => run('commit', { patch: { budget: { ...s.request.budget, triangles: Math.round(triangles) } } }),
  setDisplayMode(w, mode) {
    const n = s.counts?.work?.triangles ?? 40000;
    return c.setDisplaySpec(w, mode === 'proxy' ? { mode, triangles: Math.max(500, Math.round(n * 0.4 / 100) * 100) } : mode === 'uniform' ? { mode, level: 4 } : { mode });
  },
  setDisplaySpec: (which, spec) => run('display', { which, spec: { policy: s.request.display[which].policy, ...spec } }),
  setPolicy: (which, policy) => { const { mode, triangles, level } = s.request.display[which]; return run('display', { which, spec: { mode, ...(mode === 'proxy' ? { triangles } : mode === 'uniform' ? { level } : {}), policy } }); },
  setGrow: (grow) => set({ grow }),
  undo() {
    if (waiting.length) { waiting.pop(); showPending(); set({}); return null; } // not built yet: just take it off
    return s.canUndo || building.length ? run('undo') : null;
  },
  redo: () => s.canRedo ? run('redo') : null,
  reset: () => { waiting = []; return run('reset'); },
  setView(view) { viewport.set({ view }); set({ view }); showSelected(); if (s.diagnostics && s.color === 'limit') recolor(); },
  setWire(wire) { viewport.set({ wire }); set({ wire }); },
  toggleLight() { const light = s.light === 'grazing' ? 'studio' : 'grazing'; viewport.set({ light }); set({ light }); },
  setSection(patch) { Object.assign(s.section, patch); if (patch.axis) { s.section.offset = patch.offset ?? Number(viewport.center.getComponent('xyz'.indexOf(patch.axis)).toFixed(2)); sectionPanel.resetZoom(); } set({}); updateSection(true); },
  toggleSection() {
    const on = !s.section.on;
    if (on && !s.sectionUsed) { s.sectionUsed = true; const k = s.strokes[0], line = k && strokeLine(k, 'A'); if (line) { const m = 3 * Math.floor(line.length / 6); s.section.offset = Number(line[m].toFixed(2)); } }
    s.section.on = on; set({}); refresh(); updateSection(true);
  },
  setOrtho(on) { viewport.rig.isOrtho = on; viewport.invalidate(); set({ ortho: on, orthoName: '' }); },
  orthoView(name) {
    if (s.held) return handlers.lockedNotice();
    const [yaw, pitch] = orthoViews[name], rig = viewport.rig;
    rig.setState({ yaw, pitch, isOrtho: true, target: viewport.center.toArray(), distance: viewport.fitDistance(yaw, pitch) });
    viewport.invalidate(); set({ ortho: true, orthoName: name }); updateSection(false);
  },
  resetView() { viewport.rig.held = null; viewport.resetCamera(); set({ held: false, ortho: viewport.rig.isOrtho, orthoName: '' }); updateSection(false); },
  toggleHold() {
    const on = !s.held;
    if (on) { c.beforeHold = viewport.rig.state(); viewport.rig.held = s.request.camera; viewport.rig.fromRequest(s.request.camera); }
    else viewport.rig.held = null;
    viewport.invalidate(); set({ held: on, ortho: viewport.rig.isOrtho, orthoName: '' });
  },
  setCamera(state) { viewport.rig.held = null; viewport.rig.setState(state); viewport.invalidate(); set({ held: false, ortho: viewport.rig.isOrtho, orthoName: '' }); },
  setDiagnostics(on) { if (on && s.color === 'clay') s.color = 'density'; set({ diagnostics: on }); return recolor(); },
  setColor(color) { set({ color }); return recolor(); },
  toggleInspector: () => set({ inspector: !s.inspector }),
  startReview: () => review.start(),

  async openEntry(value) {
    const [kind, ...rest] = value.split(':'), name = rest.join(':');
    try {
      let args;
      if (kind === 'preset') args = { preset: name, fixture: name === 'transferStamp' ? await loadFixture('transfer-sleeve') : undefined };
      else if (kind === 'scene') args = { scene: name };
      else if (kind === 'fixture') args = { fixture: await loadFixture(name) };
      else if (kind === 'saved') { const p = storage.all()[name]; args = { fixture: p.fixture, request: p.request }; }
      const done = await run('open', args);
      if (done) { entry = value; Object.assign(s, { selected: null }); }
      entries();
      return done;
    } catch (error) { say(sentence(error.message), 9000); entries(); return null; }
  },
  async openFile(file) {
    let json;
    try { json = JSON.parse(await file.text()); } catch (error) { report({ status: 'invalid-input', message: `${file.name} is not JSON (${error.message})` }); return null; }
    return c.openJSON(json, file.name);
  },
  async openJSON(json, name = 'Imported') {
    const done = json?.schema?.startsWith?.('clay-snapshot/') ? await run('importSnapshot', { json })
      : json?.schema?.startsWith?.('clay-preset/') ? await run('open', { fixture: json.fixture, request: json.request })
        : json?.schema?.startsWith?.('clay-request/') ? await run('open', { fixture: await currentFixture(), request: json })
          : await run('open', { fixture: json });
    if (done) { entry = ''; s.title = name; entries(); say(`Opened ${name}${done.warnings?.length ? `. ${done.warnings.length} warning: ${JSON.stringify(done.warnings[0]).slice(0, 120)}` : ''}`); }
    return done;
  },
  async savePreset(name) {
    const label = name || `${s.title ?? 'Setup'} ${Object.keys(storage.all()).length + 1}`;
    const { preset } = await engine.call('exportPreset');
    const kept = storage.save(label, preset);
    entry = `saved:${label}`; entries();
    say(kept ? `Saved \u201c${label}\u201d in this browser.` : `Saved \u201c${label}\u201d for this page only, because browser storage is blocked. Use Download preset to keep it.`, 7000);
    return label;
  },
  async downloadPreset() { download('clay-preset.json', JSON.stringify((await engine.call('exportPreset')).preset, null, 1)); },
  async exportSnapshot() { const { text } = await engine.call('exportSnapshot'); download('clay-snapshot.json', text); say(`Exported ${fmt.num(text.length / 1e6, 2)} MB snapshot.`); },
});
// Framing helpers for the review: straight at a stroke or a region, with the visible height given in design units.
function frame({ target, normal, span, yaw, pitch, turn = 0 }) {
  const rig = viewport.rig, deg = 180 / Math.PI;
  c.setCamera({ target, isOrtho: false, yaw: (yaw ?? Math.atan2(normal[0], normal[2]) * deg) + turn, pitch: pitch ?? Math.asin(Math.max(-1, Math.min(1, normal[1]))) * deg, distance: span / 2 / Math.tan(rig.fov / 2 / deg) });
}
c.frameStroke = (i, { yaw, pitch, span, turn }) => {
  const k = s.strokes[i], line = k && strokeLine(k, 'A');
  if (!line?.length) return;
  const lo = [0, 1, 2].map((j) => Math.min(...line.filter((_, n) => n % 3 === j))), hi = [0, 1, 2].map((j) => Math.max(...line.filter((_, n) => n % 3 === j)));
  const mesh = viewport.displays.A.mesh, target = lo.map((v, j) => (v + hi[j]) / 2), n = [0, 0, 0];
  for (let v = 0; v < mesh.positions.length; v += 3) if (Math.hypot(mesh.positions[v] - target[0], mesh.positions[v + 1] - target[1], mesh.positions[v + 2] - target[2]) < k.radius * 3) for (let j = 0; j < 3; j++) n[j] += mesh.normals[v + j];
  const l = Math.hypot(...n) || 1;
  frame({ target, normal: n.map((v) => v / l), span, yaw, pitch, turn });
};
c.frameRegion = (name) => {
  const id = Number(Object.keys(s.regions ?? {}).find((k) => new RegExp(name, 'i').test(s.regions[k].name))), mesh = viewport.displays.A.mesh, sum = [0, 0, 0], n = [0, 0, 0];
  let count = 0;
  for (let t = 0; t < mesh.faceRegion.length; t++) if (mesh.faceRegion[t] === id) for (let k = 0; k < 3; k++) { const v = 3 * mesh.indices[3 * t + k]; count++; for (let j = 0; j < 3; j++) { sum[j] += mesh.positions[v + j]; n[j] += mesh.normals[v + j]; } }
  if (!count) return;
  const l = Math.hypot(...n) || 1, u = n.map((v) => v / l), deg = 180 / Math.PI;
  frame({ target: sum.map((v) => v / count), normal: u, span: 1.8, yaw: Math.atan2(u[0], u[2]) * deg + 12, pitch: Math.asin(u[1]) * deg + 8 });
};
c.movedIn = (name) => {
  const m = viewport.displays.A.mesh, id = Number(Object.keys(s.regions ?? {}).find((k) => new RegExp(name, 'i').test(s.regions[k].name))), seen = new Set();
  for (let t = 0; t < m.faceRegion.length; t++) if (m.faceRegion[t] === id) for (let k = 0; k < 3; k++) seen.add(m.indices[3 * t + k]);
  return { moved: [...seen].filter((v) => m.height[v] !== 0).length, total: seen.size };
};
// A ring centred on the middle of the seam edge nearest to the waist of the piece.
c.stampAcrossSeam = async () => {
  const m = viewport.displays.A.mesh, mids = (s.seams ?? []).map(([a, b]) => ({ face: a.face, bary: a.bary.map((v, j) => (v + b.bary[j]) / 2) }));
  if (!mids.length) return;
  const height = (q) => Math.abs(locators.A(m.positions, q)[1] - viewport.center.y), at = mids.reduce((p, q) => height(q) < height(p) ? q : p);
  await run('commit', { patch: { strokes: [{ id: 'seam-ring', kind: 'stamp', stamp: 'ring', points: [at], radius: 0.2, strength: 0.03, falloff: 0.95, spacing: 0.4 }] } });
};
c.sectionThroughStroke = (i) => {
  const k = s.strokes[i], line = k && strokeLine(k, 'A');
  if (!line?.length) return;
  // Cut across the stroke: the axis along which its middle runs furthest.
  const m = 3 * Math.floor(line.length / 6), a = Math.max(0, m - 9), b = Math.min(line.length - 3, m + 9), d = [0, 1].map((j) => Math.abs(line[b + j] - line[a + j])), j = d[0] >= d[1] ? 0 : 1;
  Object.assign(s.section, { on: true, axis: 'xy'[j], offset: Number(line[m + j].toFixed(3)), cutaway: false });
  s.sectionUsed = true; set({}); refresh(); updateSection(true); sectionPanel.zoomToFeature();
};
c.keepBench = async () => ({ ...(await engine.call('exportPreset')).preset, entry, title: s.title, camera: viewport.rig.state(), ui: { view: s.view, wire: s.wire, tool: s.tool, light: s.light, diagnostics: s.diagnostics } });
c.restoreBench = async (b) => {
  await run('open', { fixture: b.fixture, request: b.request });
  entry = b.entry; s.title = b.title; entries(); c.setCamera(b.camera); c.setView(b.ui.view); c.setWire(b.ui.wire); c.setTool(b.ui.tool);
  if (b.ui.light !== s.light) c.toggleLight();
  if (b.ui.diagnostics) c.setDiagnostics(true);
};
for (const name of ['savePreset', 'downloadPreset', 'exportSnapshot']) {
  const fn = c[name];
  c[name] = (...a) => fn(...a).catch((error) => { say(`Could not write the file: ${sentence(error.message)}`, 9000); return null; });
}
const currentFixture = async () => (await engine.call('exportPreset')).preset.fixture;

function entries() {
  chrome.setEntries([
    ['Presets', Object.keys(PRESET_NAMES).filter((k) => !defaults || defaults.includes(k)).map((k) => [`preset:${k}`, PRESET_NAMES[k]])],
    ['Examples', [['scene:default', 'Panel, fold and sheets'], ['scene:minimal', 'Two small sheets'], ...fixtureFiles.map(([k, t]) => [`fixture:${k}`, t])]],
    ['Saved', Object.keys(storage.all()).map((k) => [`saved:${k}`, k])],
  ], entry);
}

const shortcuts = {
  o: () => c.setTool('orbit'), g: () => c.setTool('groove'), r: () => c.setTool('ridge'), s: () => c.setTool('stamp'), e: () => c.setTool('select'),
  w: () => c.setWire(!s.wire), a: () => c.setView('A'), b: () => c.setView('B'), x: () => c.setView('wipe'), h: c.toggleHold, p: () => s.held ? handlers.lockedNotice() : c.setOrtho(!s.ortho), 0: c.resetView,
  1: () => c.orthoView('front'), 2: () => c.orthoView('back'), 3: () => c.orthoView('left'), 4: () => c.orthoView('right'), 5: () => c.orthoView('top'), 6: () => c.orthoView('bottom'),
  l: c.toggleLight, c: c.toggleSection, d: () => c.setDiagnostics(!s.diagnostics), i: c.toggleInspector,
  '[': () => c.nudgeRadius(1 / 1.1), ']': () => c.nudgeRadius(1.1), '?': () => chrome.helpButton.click(),
  Delete: () => s.selected && c.removeStroke(s.selected), Backspace: () => s.selected && c.removeStroke(s.selected),
};
c.nudgeRadius = (k) => { const v = Number(((activeStroke() ?? s.brush).radius * k).toFixed(3)); inspector.sliders.radius.setValue(v); c.brushInput('radius', v); c.brushCommit('radius', v); };
document.addEventListener('keydown', (e) => {
  if (e.target.matches?.('input[type=text],select,textarea')) return;
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    if (e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? c.redo : c.undo)(); } else if (e.key.toLowerCase() === 'y') { e.preventDefault(); c.redo(); }
    return;
  }
  if (e.key === 'Escape') { document.dispatchEvent(new CustomEvent('close-popovers')); if (s.selected) select(null); return; }
  const fn = shortcuts[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (fn && !e.altKey) { e.preventDefault(); fn(); }
});

// ---- boot

async function boot() {
  const root = document.getElementById('app'), stage = h('main', { class: 'stage' });
  chrome = createChrome(app); inspector = createInspector(app); sectionPanel = createSectionPanel(app); review = createReview(app);
  const view = h('div', { class: 'viewport' });
  stage.append(chrome.progress, view, review.el, sectionPanel.el);
  root.append(chrome.top, chrome.rail, stage, inspector.el, chrome.status, ...chrome.popovers);
  try { viewport = new Viewport(view, handlers); } catch (error) {
    stage.replaceChildren(h('p', { class: 'fatal', text: `This browser could not start WebGL 2, which the 3D view needs. (${error.message})` }));
    return;
  }
  const dead = h('div', { class: 'context-lost', hidden: true }, 'The graphics context was lost. Waiting for the browser to restore it.');
  view.append(dead);
  viewport.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); dead.hidden = false; });
  viewport.canvas.addEventListener('webglcontextrestored', () => { dead.hidden = true; viewport.shadowDirty = true; viewport.invalidate(); });
  entries(); inspector.setReadout(null); refresh();
  engine = await createEngine((n) => { engine && (engine.busyCommit = n > 0); set({ busy: n > 0 }); });
  installHooks({ app, viewport, engine, timing, handlers, get drag() { return drag; }, get held() { return held; }, get pending() { return waiting.length + building.length; } });
  defaults = (await engine.call('presets')).names;
  await c.openEntry(entry);
}
app.boot = boot();
app.boot.catch((error) => { console.error(error); set({ statusKind: 'numerical-failure' }); say(error.message, 60000); });
