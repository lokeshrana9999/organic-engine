// Side elevation and plan: draggable handles, tangent grips and beam over the displayed duct.
import { boxCorners } from '../core/index.js';
import { button, fmt, h, redraw, segmented, sv } from './dom.js';
import { PLANES, beamPath, boundsOf, clearanceWitness, drawDuct, fitProjection, pathOf } from './drawing.js';
import { makeDraggable } from './drag.js';

const STEP = 0.05, PAD = { left: 34, right: 16, top: 14, bottom: 22 };
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

export function createElevation(app, host) {
  let plane = 'side', bounds = null, projection = null;
  const svg = sv('svg', { class: 'drawing', role: 'group', 'aria-label': 'Elevation with draggable route handles' });
  const planes = segmented({ label: 'Elevation plane', get: () => plane, set: (v) => { plane = v; planes.update(); refit(); draw(); }, options: [['side', 'Side x, z', 'Looking along +y'], ['plan', 'Plan x, y', 'Looking down']] });
  const legend = h('p', { class: 'legend' }, h('i', { class: 'key hollow' }), 'requested ', h('i', { class: 'key solid' }), 'achieved ', h('i', { class: 'key square' }), 'tangent length');
  host.append(h('div', { class: 'panel-head' }, h('h2', {}, 'Elevation'), planes.el, button('Fit', () => { refit(); draw(); }), legend), h('div', { class: 'panel-body' }, svg));
  planes.update();

  const inPlane = (p) => [projection.X(p[PLANES[plane].u]), projection.Y(p[PLANES[plane].v])];
  const world = (dx, dy) => { const d = [0, 0, 0], { u, v } = PLANES[plane]; d[u] = dx; d[v] = dy; return d; };
  /** A grip whose edit takes a world displacement within the drawing plane. */
  const grip = (key, label, at, edit) => ({ key, label, at,
    begin: () => { const apply = edit(), { k } = projection; return (dx, dy) => { const d = world(dx / k, -dy / k); return (doc) => apply(doc, d); }; },
    nudge: (dx, dy) => { const apply = edit(); return (doc) => apply(doc, world(dx * STEP, dy * STEP)); } });

  function grips() {
    const { request, fixture } = app.doc, out = [], { u, v } = PLANES[plane];
    if (fixture.obstacle) {
      const { center } = fixture.obstacle;
      out.push(grip('beam', `Beam at ${center.map((c) => fmt(c, 2)).join(', ')}`, center, () => (doc, d) => { doc.fixture.obstacle.center = add(center, d); }));
    }
    for (const [i, side] of ['inlet', 'outlet'].entries()) {
      const flange = fixture.flanges[side], T = unit(flange.tangent), flat = world(T[u], T[v]), reach = dot(flat, flat), sign = i ? -1 : 1, L = request.route.tangentLengths[i];
      if (reach < 0.05) continue;
      out.push({ ...grip(`tangent${i}`, `${side} tangent length ${fmt(L, 2)}`, add(flange.origin, T, sign * L), () => (doc, d) => { doc.request.route.tangentLengths[i] = L + (sign * dot(d, flat)) / reach; }), from: flange.origin });
    }
    request.route.handles.forEach((p, i) => out.push(grip(`handle${i}`, `Handle ${i + 1} at ${p.map((c) => fmt(c, 2)).join(', ')}`, p, () => (doc, d) => { doc.request.route.handles[i] = add(p, d); })));
    return out;
  }
  const drag = makeDraggable(app, svg, grips);

  function wanted() {
    const { result } = app.valid, { attempt } = app.session, { fixture, request } = app.doc, ax = PLANES[plane], points = [...request.route.handles];
    const take = (mesh) => { for (let i = 0; i < mesh.positions.length; i += 9) points.push([mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]]); };
    take(result.mesh);
    if (attempt !== result && attempt.mesh) take(attempt.mesh);
    if (fixture.obstacle) points.push(...boxCorners(fixture.obstacle));
    const b = boundsOf(points, ax);
    // Keep at least 3 du of height so a straight duct is not magnified to fill the panel.
    const spare = Math.max(0, 3 - (b[3] - b[1])) / 2;
    return [b[0] - 0.2, b[1] - spare - 0.15, b[2] + 0.2, b[3] + spare + 0.15];
  }
  const refit = () => { bounds = wanted(); };
  const outside = (b) => b[0] < bounds[0] || b[1] < bounds[1] || b[2] > bounds[2] || b[3] > bounds[3];

  function grid(width, height) {
    const out = [], { X, Y, k } = projection, every = k < 14 ? 5 : k < 30 ? 2 : 1;
    for (let u = Math.ceil((PAD.left - X(0)) / k); X(u) <= width - 4; u++) {
      out.push(sv('line', { class: u ? 'grid' : 'grid zero', x1: X(u), x2: X(u), y1: 0, y2: height - PAD.bottom + 4 }));
      if (u % every === 0 && X(u) > PAD.left + 7 && X(u) < width - 14) out.push(sv('text', { class: 'tick', x: X(u), y: height - 7, 'text-anchor': 'middle' }, fmt(u, 0)));
    }
    for (let v = Math.ceil((Y(0) - height + PAD.bottom) / k); Y(v) >= 4; v++) {
      out.push(sv('line', { class: v ? 'grid' : 'grid zero', x1: PAD.left - 4, x2: width, y1: Y(v), y2: Y(v) }));
      if (v % (every > 1 ? every : 1) === 0) out.push(sv('text', { class: 'tick', x: PAD.left - 8, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v, 0)));
    }
    out.push(sv('text', { class: 'tick axis', x: PAD.left - 8, y: height - 7, 'text-anchor': 'end' }, plane === 'side' ? 'z / x' : 'y / x'));
    return out;
  }

  function clearanceLine() {
    const w = clearanceWitness(app);
    if (!w) return [];
    const a = inPlane(w.from), b = inPlane(w.to), cls = w.failed ? 'dim missed' : 'dim', l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = l > 1 ? -(b[1] - a[1]) / l : 0, ny = l > 1 ? (b[0] - a[0]) / l : 1, bar = (p) => sv('line', { class: cls, x1: p[0] - nx * 5, y1: p[1] - ny * 5, x2: p[0] + nx * 5, y2: p[1] + ny * 5 });
    return [sv('line', { class: cls, x1: a[0], y1: a[1], x2: b[0], y2: b[1] }), bar(a), bar(b),
      // A missed goal sits inside the beam outline, so its value goes above the beam.
      w.failed ? sv('text', { class: `${cls} label`, x: (a[0] + b[0]) / 2, y: Math.min(...boxCorners(app.doc.fixture.obstacle).map((c) => inPlane(c)[1])) - 7, 'text-anchor': 'middle' }, `${fmt(w.value)} du`)
        : plane === 'plan' ? sv('text', { class: `${cls} label`, x: (a[0] + b[0]) / 2, y: Math.max(a[1], b[1]) + 32, 'text-anchor': 'middle' }, `${fmt(w.value)} du`)
        : sv('text', { class: `${cls} label`, x: Math.max(a[0], b[0]) + 9, y: (a[1] + b[1]) / 2 + 4 }, `${fmt(w.value)} du`)];
  }

  function draw() {
    const width = Math.max(svg.clientWidth, 50), height = Math.max(svg.clientHeight, 50), ax = PLANES[plane];
    projection = fitProjection(bounds, width, height, PAD);
    const { result } = app.valid, { attempt } = app.session, { request, fixture } = app.doc, ends = [fixture.flanges.inlet.origin, fixture.flanges.outlet.origin].map(inPlane);
    const along = (t) => [0, 1].map((k) => ends[0][k] + (ends[1][k] - ends[0][k]) * t), all = grips(), at = (key) => all.find((g) => g.key === key);
    const hit = (g, r, ...marks) => sv('g', { class: 'grip', 'data-grip': g.key, tabindex: 0, role: 'button', 'aria-label': `${g.label}. Arrow keys move it.` }, sv('circle', { class: 'hit', cx: inPlane(g.at)[0], cy: inPlane(g.at)[1], r }), marks);
    const beam = at('beam');
    redraw(svg, [
      grid(width, height),
      beam && sv('g', { class: 'grip', 'data-grip': 'beam', tabindex: 0, role: 'button', 'aria-label': `${beam.label}. Arrow keys move it.` }, sv('path', { class: 'beam', d: beamPath(fixture.obstacle, ax, projection) })),
      drawDuct(result.mesh, ax, projection, 'duct'),
      attempt !== result && attempt.mesh && drawDuct(attempt.mesh, ax, projection, 'ghost'),
      sv('path', { class: 'chord', d: pathOf(ends) }),
      ends[1][0] - ends[0][0] > 220 && sv('text', { class: 'chord-label', x: along(0.235)[0], y: along(0.235)[1] + 17, 'text-anchor': 'middle' }, `chord ${fmt(Math.hypot(...fixture.flanges.inlet.origin.map((v, k) => v - fixture.flanges.outlet.origin[k])))} du`),
      clearanceLine(),
      ['tangent0', 'tangent1'].map(at).filter(Boolean).map((g) => {
        const [x, y] = inPlane(g.at), [x0, y0] = inPlane(g.from);
        return [sv('line', { class: 'arm', x1: x0, y1: y0, x2: x, y2: y }), hit(g, 13, sv('rect', { class: 'mark square', x: x - 4.5, y: y - 4.5, width: 9, height: 9 }))];
      }),
      request.route.handles.map((p, i) => {
        const [x, y] = inPlane(p), done = inPlane(result.achieved.handles.achieved[i]), apart = Math.hypot(done[0] - x, done[1] - y) > 1.5;
        return [
          apart && sv('line', { class: 'shift', x1: x, y1: y, x2: done[0], y2: done[1] }),
          apart && sv('circle', { class: 'mark solid', cx: done[0], cy: done[1], r: 5 }),
          hit(at(`handle${i}`), 14, sv('circle', { class: `mark ${apart ? 'hollow' : 'solid'}`, cx: x, cy: y, r: apart ? 6.5 : 6 }), sv('text', { class: 'handle-label', x: x + 10, y: y + 18 }, `H${i + 1}`)),
        ];
      }),
    ]);
  }

  function update(change) {
    if (!['design', 'settled'].includes(change.kind)) return;
    if (change.fit || !bounds || (!drag.dragging && outside(wanted()))) refit();
    draw();
  }
  app.subscribe(update);
  new ResizeObserver(() => { if (bounds) draw(); }).observe(svg);
  update({ kind: 'design', fit: true });
}
