// Unwrapped seam map, its magnifier and the cross-section close-up. 2D canvas, Float64 geometry.
// The map reads like the top view: s runs left to right, inside is at the top, outside at the bottom.
import { CLASSES, CUT, GRID, INK, MUTED, PAPER, classPattern, severity, traceMark } from './palette.js';
import { clipPolygon, clipSegment, cutTriangles, fillCut, readGap, sectionPlane, straightenRoute } from './geometry.js';
import { fine, largestBreak, num } from './format.js';

const FONT = '11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PROBLEMS = ['unresolved', 'invalid-coincidence', 'crossing'];
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function prepare(canvas) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.font = FONT; ctx.textBaseline = 'middle';
  return { ctx, w, h };
}
function niceStep(span, count) {
  const raw = span / count, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
  return p * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10);
}
function polyline(ctx, pts, close = false) { pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); if (close) ctx.closePath(); }
function haloText(ctx, text, x, y, color = INK) { ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y); }
function inside(st, s, t) {
  let pos = false, neg = false;
  for (let i = 0; i < 3; i++) {
    const a = st[i], b = st[(i + 1) % 3], c = (b[0] - a[0]) * (t - a[1]) - (b[1] - a[1]) * (s - a[0]);
    if (c > 0) pos = true; if (c < 0) neg = true;
  }
  return !(pos && neg);
}

/** Shared, read-only view of one report for the three canvases. */
export class MapData {
  constructor(snapshot, frame, report) {
    this.snapshot = snapshot; this.frame = frame; this.report = report;
    this.length = report?.map?.length || frame.length;
    const cells = this.cells = report?.map?.cells ?? [];
    this.contacts = report?.map?.contacts ?? [];
    let range = report?.map?.tRange;
    if (!range || !(range[1] > range[0])) range = [-0.1 * this.length, 0.1 * this.length];
    this.tRange = range;
    this.cellOf = new Map(cells.map((c) => [c.tri, c]));
    this.eventsOf = new Map();
    for (const e of report?.events ?? []) for (const t of e.triangles) { if (!this.eventsOf.has(t)) this.eventsOf.set(t, []); this.eventsOf.get(t).push(e); }
    const seal = snapshot.seal, ids = snapshot.arrays.materialIds.data;
    const sides = new Map(snapshot.materials.map((m) => [m.id, seal ? (seal.surfaceA.includes(m.id) ? 'A' : seal.surfaceB.includes(m.id) ? 'B' : null) : m.side ?? null]));
    this.sealSide = (tri) => sides.get(ids[tri]);
    const colors = new Map(snapshot.materials.map((m) => [m.id, m.side === 'A' || m.side === 'B' ? m.side : 'none']));
    this.fillSide = (tri) => colors.get(ids[tri]) ?? 'none';
    const raw = (report?.path?.route ?? []).map((p) => frame.toST(p)).filter(Boolean);
    const blocked = [...this.contacts.map((c) => c.poly).filter((p) => p.length >= 3), ...cells.filter((c) => PROBLEMS.includes(c.class)).map((c) => c.st)];
    /** Leak route for drawing: straightened where that stays off every contact. The report keeps the raw one. */
    this.route = straightenRoute(raw, blocked, 1e-12 * this.length).map((q) => ({ ...q, h: this.#surfaceHeight(q, report.path.routeSide) ?? q.h }));
    this.problems = (report?.events ?? []).filter((e) => PROBLEMS.includes(e.class) && e.s && e.t);
  }

  /** Height of the seal surface at a map point, from the triangle that holds it. */
  #surfaceHeight({ s, t }, side) {
    const c = this.cells.find((x) => (!side || x.side === side) && inside(x.st, s, t));
    if (!c) return null;
    const { positions, indices } = this.snapshot.arrays, [a, b, d] = c.st;
    const h = [0, 1, 2].map((k) => { const v = 3 * indices.data[3 * c.tri + k]; return this.frame.toST(positions.data.slice(v, v + 3)).h; });
    const area = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    if (!area) return null;
    const v = ((s - a[0]) * (d[1] - a[1]) - (t - a[1]) * (d[0] - a[0])) / area, w = ((b[0] - a[0]) * (t - a[1]) - (b[1] - a[1]) * (s - a[0])) / area;
    return h[0] + v * (h[1] - h[0]) + w * (h[2] - h[0]);
  }

  /** Cells under a point, worst class first. */
  at(s, t) {
    return this.cells.filter((c) => inside(c.st, s, t)).sort((a, b) => severity(a.class) - severity(b.class));
  }

  cutAt(s) {
    if (this.cutKey !== s) { this.cutKey = s; const a = this.snapshot.arrays; this.cut = cutTriangles(a.positions.data, a.indices.data, sectionPlane(this.frame, 's', s)); }
    return this.cut;
  }

  /** Opening read from the real triangles at (s, t). Display reading, not the verdict. */
  gapAt(s, t) { return readGap(this.cutAt(s), this.sealSide, t); }
}

/** Draw cells, contact polygons and route into a rectangle, with s,t -> pixel maps. */
function drawField(ctx, data, view, rect, { outlines = false } = {}) {
  const [x0, y0, x1, y1] = rect, { sx, ty } = view;
  const pad = 4;
  const toPixels = (st) => clipPolygon(st.map(([s, t]) => [sx(s), ty(t)]), x0 - pad, y0 - pad, x1 + pad, y1 + pad);
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
  const groups = {};
  for (const c of data.cells) { const p = toPixels(c.st); if (p.length >= 3) (groups[c.class] ??= []).push(p); }
  const contactPolys = data.contacts.map((c) => toPixels(c.poly)).filter((p) => p.length >= 3);
  const fill = (polys, style) => { if (!polys?.length) return; ctx.beginPath(); for (const p of polys) polyline(ctx, orient(p), true); ctx.fillStyle = style; ctx.fill(); };
  // Partly covered cells keep the separated tone; the certified contact polygons go on top.
  fill([...(groups.separated ?? []), ...(groups['allowed-contact'] ?? [])], CLASSES.separated.color);
  fill(contactPolys, CLASSES['allowed-contact'].color);
  for (const cls of PROBLEMS) fill(groups[cls], classPattern(ctx, cls));
  if (outlines) {
    ctx.beginPath();
    for (const list of Object.values(groups)) for (const p of list) polyline(ctx, p, true);
    ctx.strokeStyle = 'rgba(23,33,43,.28)'; ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.restore();
}
// One winding for every polygon, so overlapping fills in a single path never cancel out.
function orient(p) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a < 0 ? [...p].reverse() : p; }

function drawRoute(ctx, data, view, rect) {
  if (!data.route.length) return;
  const pts = data.route.map((q) => [view.sx(q.s), view.ty(q.t)]);
  const [x0, y0, x1, y1] = rect;
  const segs = [];
  for (let i = 0; i + 1 < pts.length; i++) { const s = clipSegment(...pts[i], ...pts[i + 1], x0, y0, x1, y1); if (s) segs.push(s); }
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [color, width] of [['#fff', 6], [INK, 2.5]]) { ctx.beginPath(); for (const [a, b, c, d] of segs) { ctx.moveTo(a, b); ctx.lineTo(c, d); } ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); }
  const within = ([x, y]) => x >= x0 - 1 && x <= x1 + 1 && y >= y0 - 1 && y <= y1 + 1;
  const first = pts[0], last = pts[pts.length - 1];
  if (within(first)) { ctx.beginPath(); ctx.arc(...first, 4, 0, 7); ctx.fillStyle = INK; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); }
  if (within(last) && pts.length > 1) {
    let k = pts.length - 2;
    while (k > 0 && Math.hypot(last[0] - pts[k][0], last[1] - pts[k][1]) < 6) k--;
    const a = Math.atan2(last[1] - pts[k][1], last[0] - pts[k][0]);
    ctx.beginPath(); ctx.moveTo(...last);
    for (const d of [2.6, -2.6]) ctx.lineTo(last[0] + 10 * Math.cos(a + d), last[1] + 10 * Math.sin(a + d));
    ctx.closePath(); ctx.fillStyle = INK; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke();
  }
}

function drawSelection(ctx, data, view, rect, triangles) {
  triangles.forEach((tri, i) => {
    const c = data.cellOf.get(tri);
    if (!c) return;
    ctx.save(); ctx.beginPath(); ctx.rect(rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1]); ctx.clip();
    const p = clipPolygon(c.st.map(([s, t]) => [view.sx(s), view.ty(t)]), rect[0] - 9, rect[1] - 9, rect[2] + 9, rect[3] + 9);
    if (p.length >= 3) for (const [color, width] of [['#fff', 5], [INK, 2]]) {
      ctx.beginPath(); polyline(ctx, p, true); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.setLineDash(i && color !== '#fff' ? [5, 4] : []); ctx.stroke();
    }
    ctx.restore();
  });
}

export class SeamMap {
  constructor({ map, lens, section }, { onHover, onSelect, onFocus }) {
    this.canvas = map; this.lensCanvas = lens; this.sectionCanvas = section;
    this.onHover = onHover; this.onSelect = onSelect; this.onFocus = onFocus;
    this.base = document.createElement('canvas');
    this.focus = { s: 0.5, t: 0, pinned: false };
    this.lensZoom = 12;
    this.sectionMode = 'gap';
    this.sectionZoom = 1;
    this.selected = [];
    this.stale = true;
    this.#bind();
    const watch = new ResizeObserver(() => { this.stale = true; this.invalidate(); });
    for (const c of [map, lens, section]) watch.observe(c);
  }

  /** Another mesh, not an edit of the current one: the first report decides where to look. */
  expectNewMesh() { this.awaitsReport = true; this.focus = { ...this.focus, pinned: false }; this.lensZoom = 12; }
  /** New mesh or new report. `report` is null while the inspection is still running. */
  setData(data) {
    this.data = data;
    this.stale = true;
    this.selected = [];
    if (this.focus.s > data.length || this.focus.s < 0) this.focus = { s: data.length / 2, t: (data.tRange[0] + data.tRange[1]) / 2, pinned: false };
    if (data.report && this.awaitsReport) {
      // First report of a new mesh: start at the break, if there is a definite one, instead of the middle.
      this.awaitsReport = false;
      const worst = [...(data.report.coverage?.interruptions ?? [])].sort((a, b) => b.length - a.length)[0];
      if (!this.focus.pinned) this.focus = { s: worst && worst.length < 0.5 * data.length ? (worst.s0 + worst.s1) / 2 : data.length / 2, t: (data.tRange[0] + data.tRange[1]) / 2, pinned: false };
    }
    this.onFocus?.(this.focus);
    this.invalidate();
  }
  select(triangles) { this.selected = triangles; this.invalidate(); }
  setFocus(s, t, { pinned = this.focus.pinned, window: width } = {}) {
    this.focus = { s, t, pinned };
    if (width) this.lensZoom = clamp(this.lensCanvas.clientWidth / width / this.#scale(), 1, 1e9);
    this.onFocus?.(this.focus);
    this.invalidate();
  }
  setLensZoom(z) { this.lensZoom = clamp(z, 1, 1e9); this.onFocus?.(this.focus); this.invalidate(); }
  setSectionMode(mode) { this.sectionMode = mode; this.sectionZoom = 1; this.invalidate(); }
  invalidate() { this.pending ||= requestAnimationFrame(() => { this.pending = 0; this.draw(); }); }

  #layout() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, d = this.data;
    const left = 50, right = 12, top = 24, bottom = 62;
    const L = d?.length ?? 1, [t0, t1] = d?.tRange ?? [-0.1, 0.1];
    const pad = L * 0.015, tp = (t1 - t0) * 0.04;
    const scale = Math.max(1, w - left - right) / (L + 2 * pad), tScale = Math.max(1, h - top - bottom) / (t1 - t0 + 2 * tp);
    return { w, h, left, right, top, bottom, L, t0, t1, scale, x1: w - right, y1: h - bottom,
      sx: (s) => left + (s + pad) * scale, ty: (t) => top + (t - t0 + tp) * tScale,
      s: (x) => (x - left) / scale - pad, t: (y) => (y - top) / tScale - tp + t0 };
  }

  draw() {
    if (!this.data) return;
    // The map can be hidden behind the interval tab while its two insets stay on screen.
    if (!this.canvas.clientWidth) { this.#drawLens(this.#scale()); this.#drawSection(); return; }
    if (this.stale) { this.#drawBase(); this.stale = false; }
    const { ctx, w, h } = prepare(this.canvas);
    ctx.drawImage(this.base, 0, 0, w, h);
    const v = this.#layout(), rect = [v.left, v.top, v.x1, v.y1];
    drawSelection(ctx, this.data, v, rect, this.selected);
    const x = v.sx(this.focus.s), y = v.ty(this.focus.t);
    if (x >= v.left && x <= v.x1 && y >= v.top && y <= v.y1) {
      const span = this.lensCanvas.clientWidth / (this.lensZoom * v.scale), tall = this.lensCanvas.clientHeight / (this.lensZoom * v.scale);
      const hw = Math.max(7, (span * v.scale) / 2), hh = Math.max(7, Math.abs(v.ty(tall) - v.ty(0)) / 2);
      const bx = Math.max(v.left, x - hw), by = Math.max(v.top, y - hh), ex = Math.min(v.x1, x + hw), ey = Math.min(v.y1, y + hh);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.strokeRect(bx, by, ex - bx, ey - by);
      ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.strokeRect(bx, by, ex - bx, ey - by);
      ctx.beginPath(); ctx.moveTo(x, v.y1); ctx.lineTo(x, v.y1 + 5); ctx.stroke();
    }
    if (this.canvas.matches(':focus-visible')) { ctx.strokeStyle = '#1d5fa8'; ctx.lineWidth = 2; ctx.strokeRect(v.left - 1, v.top - 1, v.x1 - v.left + 2, v.y1 - v.top + 2); }
    this.#drawLens(v.scale);
    this.#drawSection();
  }

  /** Map scale in pixels per du, remembered while the map is hidden. */
  #scale() { if (this.canvas.clientWidth) this.lastScale = this.#layout().scale; return this.lastScale ?? 500 / (this.data?.length ?? 1); }

  #drawBase() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2), w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.base.width = Math.round(w * ratio); this.base.height = Math.round(h * ratio);
    const ctx = this.base.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.font = FONT; ctx.textBaseline = 'middle';
    const v = this.#layout(), d = this.data, r = d.report, rect = [v.left, v.top, v.x1, v.y1];
    ctx.fillStyle = PAPER; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f6f8f9'; ctx.fillRect(v.left, v.top, v.x1 - v.left, v.y1 - v.top);
    drawField(ctx, d, v, rect);
    // Span ends and s ticks.
    ctx.strokeStyle = '#7b8791'; ctx.lineWidth = 1;
    ctx.beginPath(); for (const s of [0, v.L]) { const x = Math.round(v.sx(s)) + 0.5; ctx.moveTo(x, v.top); ctx.lineTo(x, v.y1); } ctx.stroke();
    ctx.strokeStyle = '#c4ccd2'; ctx.strokeRect(v.left + 0.5, v.top + 0.5, v.x1 - v.left - 1, v.y1 - v.top - 1);
    ctx.fillStyle = MUTED; ctx.textAlign = 'center';
    const step = niceStep(v.L, Math.max(3, Math.floor((v.x1 - v.left) / 80)));
    for (let i = 0; i * step <= v.L * 1.0001; i++) { const x = v.sx(i * step); ctx.fillRect(Math.round(x), v.y1, 1, 4); ctx.fillText(fine(Number((i * step).toPrecision(8))), x, v.y1 + 11); }
    ctx.textAlign = 'right';
    ctx.fillText('inside', v.left - 6, v.top + 8); ctx.fillText('outside', v.left - 6, v.y1 - 8);
    ctx.fillText('t (du)', v.left - 6, (v.top + v.y1) / 2);
    ctx.fillText('s (du)', v.left - 6, v.y1 + 11);
    if (!r) return;
    this.#drawMarks(ctx, v);
    drawRoute(ctx, d, v, rect);
    this.#drawCoverage(ctx, v, r.coverage);
  }

  /** Symbols for problems too small to see, thinned so they never cover each other. */
  #drawMarks(ctx, v) {
    const taken = new Set();
    const list = [...this.data.problems].sort((a, b) => severity(a.class) - severity(b.class));
    for (const e of list) {
      // A cell large enough to show its pattern needs no symbol on top.
      const cell = this.data.cellOf.get(e.triangles[0]) ?? this.data.cellOf.get(e.triangles[1]);
      if (cell && cell.class === e.class && [[0, v.sx], [1, v.ty]].every(([k, at]) => { const q = cell.st.map((p) => at(p[k])); return Math.max(...q) - Math.min(...q) > 9; })) continue;
      const x = v.sx((e.s[0] + e.s[1]) / 2), y = v.ty((e.t[0] + e.t[1]) / 2);
      if (!(x >= v.left && x <= v.x1 && y >= v.top && y <= v.y1)) continue;
      const key = `${Math.round(x / 26)},${Math.round(y / 26)}`;
      if (taken.has(key)) continue;
      taken.add(key);
      const { mark, color } = CLASSES[e.class];
      ctx.lineCap = ctx.lineJoin = 'round';
      traceMark(ctx, mark, x, y, 5); ctx.strokeStyle = '#fff'; ctx.lineWidth = mark === 'x' ? 6 : 4; ctx.stroke();
      if (mark === 'x') { ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke(); } else { ctx.fillStyle = color; ctx.fill(); }
      if (taken.size > 300) break;
    }
  }

  #drawCoverage(ctx, v, cov) {
    if (!cov) return;
    const y = v.y1 + 22, h = 10, x0 = v.sx(0), x1 = v.sx(v.L);
    ctx.textAlign = 'right'; ctx.fillStyle = MUTED; ctx.fillText('cover', v.left - 6, y + h / 2);
    ctx.fillStyle = PAPER; ctx.fillRect(x0, y, x1 - x0, h);
    ctx.fillStyle = CLASSES['allowed-contact'].color;
    for (const [a, b] of cov.intervals ?? []) ctx.fillRect(v.sx(a), y, Math.max(1, v.sx(b) - v.sx(a)), h);
    const gaps = [...(cov.interruptions ?? [])].sort((a, b) => b.length - a.length).slice(0, 200);
    // Breaks narrower than a pixel are drawn at least 3 px wide.
    for (const g of gaps) {
      const a = v.sx(g.s0), b = v.sx(g.s1), wide = Math.max(3, b - a), x = clamp((a + b) / 2 - wide / 2, x0, x1 - wide);
      ctx.fillStyle = PAPER; ctx.fillRect(x - 1, y, wide + 2, h);
      ctx.fillStyle = g.class === 'unresolved' ? classPattern(ctx, 'unresolved') : '#c3cad0'; ctx.fillRect(x, y, wide, h);
    }
    ctx.strokeStyle = '#7b8791'; ctx.lineWidth = 1; ctx.strokeRect(Math.round(x0) + 0.5, y + 0.5, Math.round(x1 - x0) - 1, h);
    // Middle half bracket.
    const m0 = v.sx(v.L / 4), m1 = v.sx((3 * v.L) / 4);
    ctx.strokeStyle = '#9aa5ae'; ctx.beginPath(); ctx.moveTo(m0, y - 4); ctx.lineTo(m0, y); ctx.moveTo(m1, y - 4); ctx.lineTo(m1, y); ctx.stroke();
    // Largest break: bracket and label under the bar.
    const g = largestBreak(cov), label = (text, x, yy) => { const half = ctx.measureText(text).width / 2; ctx.textAlign = 'center'; haloText(ctx, text, clamp(x, x0 + half, x1 - half), yy); };
    if (g) {
      const a = v.sx(g.s0), b = v.sx(g.s1), c = (a + b) / 2;
      ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(Math.min(a, c - 3), y + h + 3); ctx.lineTo(Math.min(a, c - 3), y + h + 6); ctx.lineTo(Math.max(b, c + 3), y + h + 6); ctx.lineTo(Math.max(b, c + 3), y + h + 3); ctx.stroke();
      label(`largest break ${num(g.length)} du, s ${num(g.s0)} to ${num(g.s1)}`, c, y + h + 15);
    } else label('no break in contact along the span', (x0 + x1) / 2, y + h + 13);
    // First failing station: flag above the plot.
    const f = cov.firstFailingStation, s = typeof f === 'number' ? f : f?.s ?? null;
    if (s !== null && Number.isFinite(s)) {
      const x = v.sx(clamp(s, 0, v.L));
      ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(x, v.top); ctx.lineTo(x - 5, v.top - 8); ctx.lineTo(x + 5, v.top - 8); ctx.closePath(); ctx.fill();
      const text = `first failing station s ${num(s)}`, wide = ctx.measureText(text).width, leftSide = x + 10 + wide > v.x1;
      ctx.textAlign = leftSide ? 'right' : 'left'; ctx.fillText(text, leftSide ? x - 9 : x + 9, v.top - 10);
    }
  }

  #drawLens(mapScale) {
    const { ctx, w, h } = prepare(this.lensCanvas);
    if (!w) return;
    const k = mapScale * this.lensZoom, { s, t } = this.focus;
    const v = { sx: (x) => w / 2 + (x - s) * k, ty: (y) => h / 2 + (y - t) * k }, rect = [0, 0, w, h];
    ctx.fillStyle = '#f6f8f9'; ctx.fillRect(0, 0, w, h);
    drawField(ctx, this.data, v, rect, { outlines: true });
    const ends = [[0, 'start'], [this.data.length, 'end']].map(([e, name]) => [v.sx(e), name]).filter(([x]) => x > 0 && x < w);
    ctx.strokeStyle = '#7b8791'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
    for (const [x] of ends) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    ctx.setLineDash([]);
    drawRoute(ctx, this.data, v, rect);
    for (const [x, name] of ends) { ctx.textAlign = x > w - 40 ? 'right' : 'left'; haloText(ctx, name, x + (x > w - 40 ? -5 : 5), 10); }
    drawSelection(ctx, this.data, v, rect, this.selected);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; crosshair(ctx, w / 2, h / 2); ctx.strokeStyle = INK; ctx.lineWidth = 1; crosshair(ctx, w / 2, h / 2);
    scaleBar(ctx, k, w, h);
  }

  #drawSection() {
    const { ctx, w, h } = prepare(this.sectionCanvas), d = this.data, { s, t } = this.focus;
    if (!w) return;
    ctx.fillStyle = PAPER; ctx.fillRect(0, 0, w, h);
    const cut = d.cutAt(s), read = d.gapAt(s, t), tol = d.report?.tolerance ?? 1e-5 * d.snapshot.referenceHalfWidth;
    const floor = d.report?.floor ?? 64 * 2 ** -52 * d.frame.box.radius * 2;
    const touching = read && Math.abs(read.gap) <= floor;
    let tall = (d.tRange[1] - d.tRange[0]) * 1.15, center = [(d.tRange[0] + d.tRange[1]) / 2, 0];
    if (this.sectionMode === 'gap' && read) { center = [t, (read.a + read.b) / 2]; tall = touching ? 40 * tol : Math.min(tall, Math.abs(read.gap) * 5); }
    else tall = Math.max(tall * (h / w), tall * 0.6);
    const k = (h / tall) * this.sectionZoom;
    this.sectionScale = k;
    const X = (u) => w / 2 + (u - center[0]) * k, Y = (y) => h / 2 - (y - center[1]) * k;
    const half = (w / 2 + 6) / k;
    const regions = new Map(); // one path per colour: slab borders inside a path leave no seams
    for (const q of fillCut(cut, d.fillSide, [center[0] - half, center[0] + half])) {
      const p = clipPolygon([[X(q.u0), Y(q.lo0)], [X(q.u1), Y(q.lo1)], [X(q.u1), Y(q.hi1)], [X(q.u0), Y(q.hi0)]], -4, -4, w + 4, h + 4), key = q.winding > 1 ? 'overlap' : q.side ?? 'none';
      if (p.length < 3) continue;
      if (!regions.has(key)) regions.set(key, new Path2D());
      const path = regions.get(key);
      polyline(path, orient(p), true);
    }
    for (const [key, path] of regions) { ctx.fillStyle = key === 'overlap' ? classPattern(ctx, 'crossing') : CUT[key]; ctx.fill(path); }
    ctx.beginPath();
    for (let i = 0; i < cut.tri.length; i++) {
      const c = clipSegment(X(cut.seg[4 * i]), Y(cut.seg[4 * i + 1]), X(cut.seg[4 * i + 2]), Y(cut.seg[4 * i + 3]), -4, -4, w + 4, h + 4);
      if (c) { ctx.moveTo(c[0], c[1]); ctx.lineTo(c[2], c[3]); }
    }
    ctx.strokeStyle = INK; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.textAlign = 'left';
    if (cut.tri.length === 0) { ctx.textAlign = 'center'; ctx.fillStyle = MUTED; ctx.fillText('no material at this station', w / 2, h / 2); }
    if (read) {
      const x = X(t), a = Y(read.a), b = Y(read.b), far = Math.abs(a - b);
      ctx.strokeStyle = INK; ctx.lineWidth = 1.2;
      if (far > 14) { ctx.beginPath(); ctx.moveTo(x, a); ctx.lineTo(x, b); for (const [y, q] of [[a, Math.sign(b - a)], [b, Math.sign(a - b)]]) { ctx.moveTo(x - 4, y + 6 * q); ctx.lineTo(x, y); ctx.lineTo(x + 4, y + 6 * q); } ctx.stroke(); }
      else { ctx.beginPath(); ctx.moveTo(x, Math.min(a, b) - 16); ctx.lineTo(x, Math.min(a, b) - 4); ctx.moveTo(x, Math.max(a, b) + 16); ctx.lineTo(x, Math.max(a, b) + 4); ctx.stroke(); }
    }
    haloText(ctx, 'A', 7, 11); haloText(ctx, 'B', 7, h - 26);
    scaleBar(ctx, k, w, h);
    this.reading = { s, t, gap: read?.gap ?? null, touching: !!touching, tolerance: tol };
    this.onReading?.(this.reading);
  }

  #bind() {
    const c = this.canvas, point = (e) => { const b = c.getBoundingClientRect(), v = this.#layout(); return { x: e.clientX - b.left, y: e.clientY - b.top, v }; };
    const inPlot = ({ x, y, v }) => x >= v.left && x <= v.x1 && y >= v.top && y <= v.y1;
    c.addEventListener('pointermove', (e) => {
      if (!this.data) return;
      const q = point(e);
      if (!inPlot(q)) { this.onHover(null); return; }
      const s = q.v.s(q.x), t = q.v.t(q.y);
      this.onHover({ s, t, cells: this.data.at(s, t) });
      if (!this.focus.pinned) this.setFocus(s, t);
    });
    c.addEventListener('pointerleave', () => this.onHover(null));
    c.addEventListener('click', (e) => {
      if (!this.data) return;
      const q = point(e);
      if (q.y > q.v.y1 + 14) { // coverage bar: jump to the nearest break
        const s = q.v.s(q.x), near = [...(this.data.report?.coverage?.interruptions ?? [])].sort((a, b) => Math.abs((a.s0 + a.s1) / 2 - s) - Math.abs((b.s0 + b.s1) / 2 - s))[0];
        if (near) this.setFocus((near.s0 + near.s1) / 2, this.focus.t, { pinned: true, window: Math.max(near.length * 4, 1e-9) });
        return;
      }
      if (inPlot(q)) this.pickAt(q.v.s(q.x), q.v.t(q.y), q.v);
    });
    c.addEventListener('keydown', (e) => {
      if (!this.data) return;
      const [t0, t1] = this.data.tRange, k = e.shiftKey ? 10 : 1, view = this.#scale() * this.lensZoom, step = (k * 4) / view;
      const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }, m = moves[e.key];
      if (m) { const s = clamp(this.focus.s + m[0], 0, this.data.length), t = clamp(this.focus.t + m[1], t0, t1); this.setFocus(s, t, { pinned: true }); this.onHover({ s, t, cells: this.data.at(s, t) }); }
      else if (e.key === 'Enter' || e.key === ' ') this.pickAt(this.focus.s, this.focus.t);
      else if (e.key === '+' || e.key === '=') this.setLensZoom(this.lensZoom * 1.5);
      else if (e.key === '-') this.setLensZoom(this.lensZoom / 1.5);
      else return;
      e.preventDefault();
    });
    c.addEventListener('focus', () => this.invalidate());
    c.addEventListener('blur', () => this.invalidate());
    this.lensCanvas.addEventListener('wheel', (e) => { e.preventDefault(); this.setLensZoom(this.lensZoom * Math.exp(-e.deltaY * 0.002)); }, { passive: false });
    this.sectionCanvas.addEventListener('wheel', (e) => { e.preventDefault(); this.sectionZoom = clamp(this.sectionZoom * Math.exp(-e.deltaY * 0.002), 1e-4, 1e6); this.invalidate(); }, { passive: false });
    let drag = null;
    this.lensCanvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; this.lensCanvas.setPointerCapture(e.pointerId); });
    this.lensCanvas.addEventListener('pointermove', (e) => {
      if (!drag || !this.data) return;
      const k = this.#scale() * this.lensZoom, dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag = { x: e.clientX, y: e.clientY, moved: true };
      this.setFocus(this.focus.s - dx / k, this.focus.t - dy / k, { pinned: true });
    });
    this.lensCanvas.addEventListener('pointerup', (e) => {
      if (drag && !drag.moved && this.data) {
        const b = this.lensCanvas.getBoundingClientRect(), k = this.#scale() * this.lensZoom;
        this.pickAt(this.focus.s + (e.clientX - b.left - b.width / 2) / k, this.focus.t + (e.clientY - b.top - b.height / 2) / k, null, false);
      }
      drag = null;
    });
  }

  /** Select what is under (s, t): a marked problem close by wins, then the worst cell. */
  pickAt(s, t, v = null, move = true) {
    let event = null;
    if (v) for (const e of this.data.problems) {
      const d = Math.hypot(v.sx((e.s[0] + e.s[1]) / 2) - v.sx(s), v.ty((e.t[0] + e.t[1]) / 2) - v.ty(t));
      if (d < 8 && (!event || severity(e.class) < severity(event.class))) event = e;
    }
    const cells = this.data.at(s, t);
    if (move) this.setFocus(s, t, { pinned: true });
    this.onSelect({ s, t, cells, event });
  }
}

function crosshair(ctx, x, y) { ctx.beginPath(); ctx.moveTo(x - 9, y); ctx.lineTo(x - 3, y); ctx.moveTo(x + 3, y); ctx.lineTo(x + 9, y); ctx.moveTo(x, y - 9); ctx.lineTo(x, y - 3); ctx.moveTo(x, y + 3); ctx.lineTo(x, y + 9); ctx.stroke(); }
function scaleBar(ctx, k, w, h) {
  const step = niceStep(w / k, 4), px = step * k, x = w - 10, y = h - 9;
  ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillRect(x - px - 5, y - 19, px + 10, 25);
  ctx.fillStyle = INK; ctx.fillRect(x - px, y - 1, px, 2); ctx.fillRect(x - px, y - 4, 1, 7); ctx.fillRect(x - 1, y - 4, 1, 7);
  ctx.textAlign = 'center'; ctx.fillText(`${num(step, 3).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/\.0*(e|$)/, '$1').replace(/(\.\d*?)0+e/, '$1e')}`, x - px / 2, y - 12);
}
