// The 3D view: scene objects, cameras, the section cut and on-demand rendering.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { boxCorners } from '../core/index.js';
import { sliceTriangles, nearestLoop } from './section-cut.js';
import { DEFAULT_LOOK } from './steps.js';
import { clearanceWitness } from './drawing.js';
import { fmt, h, stationText } from './dom.js';

const COLOR = { ground: 0xe6eaed, duct: 0x2a62cc, cover: 0x6b93dd, inside: 0xb4c6e8, seam: 0xe4ecfb, wire: 0x1d4da8, beam: 0xb99346, beamEdge: 0x74591f, flange: 0x8b959e, ink: 0x14191f, right: 0x7b8791, shell: 0x5d6b78, conflict: 0xc4261d };
const VIEWS = {
  perspective: { dir: DEFAULT_LOOK, ortho: false },
  side: { dir: [0, -1, 0], ortho: true },
  top: { dir: [0, -1e-5, 1], ortho: true },
  end: { dir: [-1, 0, 0], ortho: true },
};
const BASE_HEIGHT = 10, FAR = 60;
const V = (a) => new THREE.Vector3(...a);

export function createView3d(app, host) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(COLOR.ground);
  renderer.localClippingEnabled = true;
  const canvas = renderer.domElement, labels = h('div', { class: 'labels', 'aria-hidden': 'true' });
  canvas.setAttribute('role', 'img');
  host.append(canvas, labels);

  const scene = new THREE.Scene(), model = new THREE.Group();
  scene.add(model, new THREE.HemisphereLight(0xffffff, 0x9aa6b2, 2.3));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(-4, -6, 9);
  scene.add(key);

  const lens = new THREE.PerspectiveCamera(28, 1, 0.1, 1000), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  for (const c of [lens, flat]) c.up.set(0, 0, 1);
  const controls = new OrbitControls(lens, canvas);
  controls.enableDamping = false;
  let camera = lens, view = 'perspective';

  const plane = new THREE.Plane(), behindLines = { polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 };
  const mat = {
    outside: new THREE.MeshLambertMaterial({ color: COLOR.duct, ...behindLines }),
    cover: new THREE.MeshLambertMaterial({ color: COLOR.cover, ...behindLines }),
    inside: new THREE.MeshLambertMaterial({ color: COLOR.inside, side: THREE.BackSide, ...behindLines }),
    paper: new THREE.MeshBasicMaterial({ color: COLOR.ground, side: THREE.DoubleSide, ...behindLines }),
    wire: new THREE.LineBasicMaterial({ color: COLOR.wire, transparent: true, opacity: 0.6 }),
    shell: new THREE.MeshLambertMaterial({ color: COLOR.shell, transparent: true, opacity: 0.22, depthWrite: false }),
    seam: new THREE.MeshBasicMaterial({ color: COLOR.seam, side: THREE.DoubleSide }),
    ghost: new THREE.LineBasicMaterial({ color: COLOR.conflict, transparent: true, opacity: 0.75 }),
    ink: new THREE.MeshBasicMaterial({ color: COLOR.ink, side: THREE.DoubleSide }),
    station: new THREE.MeshBasicMaterial({ color: COLOR.ink, side: THREE.DoubleSide }),
    inkLine: new THREE.LineBasicMaterial({ color: COLOR.ink }),
    rightLine: new THREE.LineBasicMaterial({ color: COLOR.right }),
    flange: new THREE.MeshLambertMaterial({ color: COLOR.flange, side: THREE.DoubleSide }),
    beam: new THREE.MeshLambertMaterial({ color: COLOR.beam }),
    beamEdge: new THREE.LineBasicMaterial({ color: COLOR.beamEdge }),
    conflict: new THREE.MeshBasicMaterial({ color: COLOR.conflict, depthTest: false, transparent: true }),
    witness: new THREE.MeshBasicMaterial({ color: COLOR.ink, depthTest: false, transparent: true }),
    conflictLine: new THREE.LineBasicMaterial({ color: COLOR.conflict, depthTest: false, transparent: true }),
    witnessLine: new THREE.LineBasicMaterial({ color: COLOR.ink, depthTest: false, transparent: true }),
  };
  const clipped = [mat.outside, mat.cover, mat.inside, mat.paper, mat.wire, mat.shell, mat.seam, mat.station, mat.conflict, mat.witness, mat.conflictLine, mat.witnessLine];
  for (const m of clipped) m.clippingPlanes = [];

  const surface = new THREE.BufferGeometry(), wireGeometry = new THREE.BufferGeometry(), shellGeometry = new THREE.BufferGeometry();
  const outside = new THREE.Mesh(surface, [mat.outside, mat.cover]), inside = new THREE.Mesh(surface, mat.inside), wire = new THREE.LineSegments(wireGeometry, mat.wire);
  const shell = new THREE.Mesh(shellGeometry, mat.shell);
  const layer = Object.fromEntries(['seam', 'flanges', 'beam', 'stations', 'frames', 'diagnostics', 'cut'].map((n) => [n, new THREE.Group()]));
  for (const o of [outside, inside, wire, shell]) o.frustumCulled = false;
  model.add(outside, inside, wire, shell, ...Object.values(layer));

  const show = { surface: 'surface', seam: true, flanges: true, beam: true, envelope: false, stations: true, frames: false, diagnostics: true };
  let origin = [0, 0, 0], shownIndices = null, held = false, tags = [], drawFrame = 0, cutReading = null, axes = null;

  const local = (p) => p.map((v, k) => v - origin[k]);
  const empty = (group) => { for (const c of [...group.children]) { c.geometry?.dispose(); group.remove(c); } };
  const lineOf = (points, material, Kind = THREE.Line) => new Kind(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3)), material);
  const ringOf = (mesh, i) => { const { nM } = mesh.topology; return Array.from({ length: nM }, (_, j) => local([...mesh.positions.subarray(3 * (i * nM + j), 3 * (i * nM + j) + 3)])); };

  /** Shaded copy of the core mesh: Float64 positions become Float32 around a local origin, in place. */
  function writeSurface(result, fixture) {
    const { positions, indices, topology } = result.mesh, n = positions.length / 3;
    origin = fixture.flanges.inlet.origin.map((v, k) => (v + fixture.flanges.outlet.origin[k]) / 2);
    model.position.set(...origin);
    if (indices !== shownIndices) {
      shownIndices = indices;
      for (const g of [surface, wireGeometry, shellGeometry]) g.dispose();
      const index = new THREE.BufferAttribute(indices, 1), attr = () => new THREE.BufferAttribute(new Float32Array(3 * n), 3);
      surface.setAttribute('position', attr()).setAttribute('normal', attr()).setIndex(index);
      wireGeometry.setAttribute('position', surface.attributes.position).setIndex(new THREE.BufferAttribute(edgesOf(indices, n), 1));
      shellGeometry.setAttribute('position', attr()).setAttribute('normal', surface.attributes.normal).setIndex(index);
      const wall = 3 * topology.patches[0].triangleCount;
      shellGeometry.setDrawRange(0, wall);
      surface.clearGroups();
      surface.addGroup(0, wall, 0);
      if (indices.length > wall) surface.addGroup(wall, indices.length - wall, 1);
    }
    const x = surface.attributes.position, normal = surface.attributes.normal, out = shellGeometry.attributes.position, gap = result.requested.requirements.clearance;
    for (let i = 0; i < positions.length; i++) x.array[i] = positions[i] - origin[i % 3];
    smoothNormals(x.array, indices, normal.array);
    for (let i = 0; i < positions.length; i++) out.array[i] = x.array[i] + gap * normal.array[i];
    for (const a of [x, normal, out]) a.needsUpdate = true;
  }

  function writeDetails() {
    const { result, fixture } = app.valid, { mesh } = result, { nS, nM } = mesh.topology, { frames } = mesh;
    for (const g of Object.values(layer)) if (g !== layer.cut) empty(g);
    tags = [];

    layer.seam.add(new THREE.Mesh(seamStrip(surface.attributes.position.array, surface.attributes.normal.array, nS, nM), mat.seam));

    for (const [i, name] of [[0, 'inlet'], [nS, 'outlet']]) {
      layer.flanges.add(new THREE.Mesh(band(ringOf(mesh, i), frames[i].tangent, 0.13, 0.05), mat.flange));
      const loop = app.doc.fixture.flanges[name].loop.map(local);
      layer.flanges.add(lineOf(loop, mat.inkLine, THREE.LineLoop));
    }

    const box = app.doc.fixture.obstacle;
    if (box) {
      const g = new THREE.BoxGeometry(...box.size), edges = new THREE.LineSegments(new THREE.EdgesGeometry(g), mat.beamEdge), solid = new THREE.Mesh(g, mat.beam);
      for (const o of [solid, edges]) { o.position.set(...local(box.center)); o.rotation.z = ((box.yawDeg ?? 0) * Math.PI) / 180; layer.beam.add(o); }
      const end = boxCorners(box).reduce((a, b) => (b[1] < a[1] || (b[1] === a[1] && b[2] > a[2]) ? b : a));
      tags.push({ text: box.name, at: end, on: 'beam' });
    }

    result.requested.stations.forEach((st, k) => {
      const i = Math.round(st.s * nS), chosen = k === app.selected, ring = ringOf(mesh, i);
      layer.stations.add(new THREE.Mesh(band(ring, frames[i].tangent, chosen ? 0.045 : 0.018, chosen ? 0.045 : 0.018), mat.station));
      const crown = frames[i].position.map((v, a) => v + frames[i].normal[a] * (mesh.radii[i] + 0.28));
      tags.push({ text: stationText(st.s), at: crown, on: 'stations', strong: chosen });
    });

    const crowns = [], rights = [];
    for (let i = 0; i <= nS; i += nS / 20) {
      const f = frames[i], c = local(f.position), tip = (axis) => c.map((v, a) => v + axis[a] * (mesh.radii[i] + 0.3));
      crowns.push(c, tip(f.normal)); rights.push(c, tip(f.binormal));
    }
    layer.frames.add(lineOf(crowns, mat.inkLine, THREE.LineSegments), lineOf(rights, mat.rightLine, THREE.LineSegments));

    const { attempt } = app.session;
    if (attempt !== result && attempt.mesh) {
      layer.diagnostics.add(ghostLines(attempt.mesh));
      for (const issue of attempt.issues) if (issue.witness?.position) mark(issue.witness.position, true, issue.unit === 'du' ? `overlap ${fmt(issue.achieved)} du` : 'refused here');
    }
    const w = clearanceWitness(app);
    if (w) {
      layer.diagnostics.add(lineOf([local(w.from), local(w.to)], w.failed ? mat.conflictLine : mat.witnessLine));
      mark(w.from, w.failed, `${fmt(w.value)} du`);
    }
  }

  function mark(at, failed, text) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), failed ? mat.conflict : mat.witness);
    dot.position.set(...local(at)); dot.renderOrder = 2;
    layer.diagnostics.add(dot);
    tags.push({ text, at, on: 'diagnostics', failed, strong: true });
  }

  const ghostLines = (mesh) => {
    const { nS, nM } = mesh.topology, { positions: x } = mesh, out = [], P = (i, j) => { const o = 3 * (i * nM + (j % nM)); return local([x[o], x[o + 1], x[o + 2]]); };
    const ringStep = Math.max(1, nS / 40), lineStep = nM / 16;
    for (let i = 0; i <= nS; i += ringStep) for (let j = 0; j < nM; j++) out.push(P(i, j), P(i, j + 1));
    for (let j = 0; j < nM; j += lineStep) for (let i = 0; i < nS; i++) out.push(P(i, j), P(i + 1, j));
    return lineOf(out, mat.ghost, THREE.LineSegments);
  };

  /** Cut the triangles on screen at the chosen station and measure what the plane really hits. */
  function writeCut() {
    empty(layer.cut);
    cutReading = null;
    const { on, s, keep } = app.cut, planes = on ? [plane] : [];
    for (const m of clipped) if (m.clippingPlanes.length !== planes.length) { m.clippingPlanes = planes; m.needsUpdate = true; }
    if (!on) return;
    const f = app.valid.result.evaluator.path(s), point = local(f.position), sign = keep === 'downstream' ? 1 : -1;
    plane.setFromNormalAndCoplanarPoint(V(f.tangent).multiplyScalar(sign), V(f.position));
    const cut = sliceTriangles(surface.attributes.position.array, shownIndices, { point, normal: f.tangent }), main = nearestLoop(cut.loops, point);
    for (const loop of cut.loops) if (loop.closed) layer.cut.add(new THREE.Mesh(band(orient(loop.points, f.tangent), f.tangent, 0.035, 0.02), mat.ink));
    cutReading = { s, perimeter: main?.perimeter ?? null, area: main?.area ?? null, loops: cut.loops.length, triangles: cut.triangles, points: main?.points.length ?? 0, closed: Boolean(main?.closed) };
  }

  function applyVisibility() {
    const wires = show.surface === 'wire';
    outside.material = wires ? [mat.paper, mat.paper] : [mat.outside, mat.cover];
    inside.visible = !wires; wire.visible = wires; shell.visible = show.envelope;
    layer.seam.visible = show.seam; layer.flanges.visible = show.flanges; layer.beam.visible = show.beam;
    layer.stations.visible = show.stations; layer.frames.visible = show.frames; layer.diagnostics.visible = show.diagnostics;
  }

  // Camera
  const size = () => [Math.max(host.clientWidth, 1), Math.max(host.clientHeight, 1)];
  function resize() {
    const [w, hgt] = size();
    renderer.setSize(w, hgt);
    lens.aspect = w / hgt; lens.updateProjectionMatrix();
    flat.top = BASE_HEIGHT / 2; flat.bottom = -flat.top; flat.right = (flat.top * w) / hgt; flat.left = -flat.right; flat.updateProjectionMatrix();
    requestDraw();
  }
  function content() {
    const points = [], take = (x, step) => { for (let i = 0; i < x.length; i += 3 * step) points.push([x[i], x[i + 1], x[i + 2]]); };
    take(app.valid.result.mesh.positions, 5);
    if (app.session.attempt.mesh && app.stale && show.diagnostics) take(app.session.attempt.mesh.positions, 5);
    if (app.doc.fixture.obstacle && show.beam) points.push(...boxCorners(app.doc.fixture.obstacle));
    return points;
  }
  /** Frame everything along `dir` (world vector from the target to the eye). */
  function frameAll(dir) {
    const [w, hgt] = size(), back = V(dir).normalize(), right = new THREE.Vector3().crossVectors(camera.up, back).normalize(), up = new THREE.Vector3().crossVectors(back, right);
    const pts = content().map(V), pad = { x: 1 - 44 / w, y: 1 - 76 / hgt }, target = new THREE.Vector3();
    for (const p of pts) target.addScaledVector(p, 1 / pts.length);
    const centre = (project) => {
      for (const [axis, i] of [[right, 0], [up, 1]]) {
        const v = pts.map((p) => project(p)[i]);
        target.addScaledVector(axis, (Math.min(...v) + Math.max(...v)) / 2);
      }
    };
    const rel = (p) => { const r = p.clone().sub(target); return [r.dot(right), r.dot(up), r.dot(back)]; };
    if (camera === flat) {
      centre(rel);
      const half = [0, 1].map((i) => Math.max(...pts.map((p) => Math.abs(rel(p)[i]))));
      flat.zoom = Math.min((flat.right * pad.x) / half[0], (flat.top * pad.y) / half[1]);
      flat.updateProjectionMatrix();
      camera.position.copy(target).addScaledVector(back, FAR);
    } else {
      const ty = Math.tan((lens.fov * Math.PI) / 360) * pad.y, tx = (Math.tan((lens.fov * Math.PI) / 360) * lens.aspect) * pad.x;
      let d = 1;
      for (let pass = 0; pass < 6; pass++) {
        d = Math.max(...pts.map((p) => { const [a, b, c] = rel(p); return c + Math.max(Math.abs(a) / tx, Math.abs(b) / ty); }));
        const eye = d;
        centre((p) => { const [a, b, c] = rel(p), k = eye / (eye - c); return [a * k, b * k]; });
      }
      d = Math.max(...pts.map((p) => { const [a, b, c] = rel(p); return c + Math.max(Math.abs(a) / tx, Math.abs(b) / ty); }));
      camera.position.copy(target).addScaledVector(back, d);
    }
    controls.target.copy(target);
    controls.update();
    requestDraw();
  }
  function setView(name) {
    view = name;
    camera = VIEWS[name].ortho ? flat : lens;
    controls.object = camera;
    frameAll(VIEWS[name].dir);
  }
  const fit = () => frameAll(camera.position.clone().sub(controls.target).toArray());
  const onAxis = () => camera.position.clone().sub(controls.target).normalize().angleTo(V(VIEWS[view].dir).normalize()) < 0.005 || view === 'perspective';

  // Drawing happens only when something changed.
  function requestDraw() { drawFrame ||= requestAnimationFrame(draw); }
  function flush() { if (drawFrame) { cancelAnimationFrame(drawFrame); draw(); } }
  function draw() {
    drawFrame = 0;
    const t = performance.now(), started = app.editStarted;
    renderer.render(scene, camera);
    app.stats.drawMs.push(performance.now() - t);
    placeLabels();
    axes?.(camera);
    if (started !== null) {
      app.editStarted = null;
      requestAnimationFrame(() => app.stats.presentMs.push(performance.now() - started));
    }
  }
  function placeLabels() {
    const [w, hgt] = size(), taken = [], nodes = [], rank = (t) => (t.failed ? 3 : t.on === 'diagnostics' ? 2 : t.strong ? 1 : 0);
    for (const tag of [...tags].sort((a, b) => rank(b) - rank(a))) {
      if (!show[tag.on] || (app.cut.on && ['stations', 'diagnostics'].includes(tag.on) && plane.distanceToPoint(V(tag.at)) < -1e-6)) continue;
      const p = V(tag.at).project(camera), X = ((p.x + 1) / 2) * w, Y = ((1 - p.y) / 2) * hgt, half = tag.text.length * 3.6 + 6;
      const lift = tag.on === 'stations' ? 0 : 18;
      if (p.z > 1 || X < half || X > w - half || Y - lift < 12 || Y > hgt - 12) continue;
      if (taken.some((o) => Math.abs(o.X - X) < o.half + half && Math.abs(o.Y - (Y - lift)) < 18)) continue;
      taken.push({ X, Y: Y - lift, half });
      nodes.push(h('span', { class: `tag ${tag.on}${tag.strong ? ' strong' : ''}${tag.failed ? ' failed' : ''}`, style: `transform:translate(${X.toFixed(1)}px,${(Y - lift).toFixed(1)}px) translate(-50%,-50%)` }, tag.text));
    }
    labels.replaceChildren(...nodes);
  }

  function update(change) {
    if (change.kind === 'design') {
      writeSurface(app.valid.result, app.valid.fixture);
      writeDetails(); writeCut(); applyVisibility();
      canvas.setAttribute('aria-label', `3D view of the duct, ${fmt(app.valid.result.achieved.length.smooth)} du long${app.stale ? ', showing the last valid result' : ''}`);
      if (change.fit && !held) { if (change.look && camera === lens) frameAll(change.look); else fit(); }
    } else if (change.kind === 'select') writeDetails();
    else if (change.kind === 'cut') writeCut();
    else return;
    requestDraw();
  }

  controls.addEventListener('change', requestDraw);
  new ResizeObserver(resize).observe(host);
  app.subscribe(update);
  app.flushView = flush;
  resize();
  update({ kind: 'design' });
  setView('perspective');

  return {
    setView, fit, flush, requestDraw,
    get view() { return onAxis() ? view : null; },
    onCamera(fn) { controls.addEventListener('change', fn); },
    set axes(fn) { axes = fn; },
    get held() { return held; }, set held(v) { held = v; },
    get cut() { return cutReading; },
    layers: show,
    setLayer(name, value) { show[name] = value; applyVisibility(); requestDraw(); },
    displayedPositions: () => Array.from(surface.attributes.position.array),
    camera: () => ({ kind: camera === flat ? 'orthographic' : 'perspective', position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), target: controls.target.toArray(), zoom: camera.zoom }),
  };
}

function edgesOf(indices, n) {
  const seen = new Set(), out = [];
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = indices[t + k], b = indices[t + ((k + 1) % 3)], key = Math.min(a, b) * n + Math.max(a, b);
    if (!seen.has(key)) { seen.add(key); out.push(a, b); }
  }
  return new Uint32Array(out);
}

/** Area-weighted vertex normals. */
function smoothNormals(x, indices, out) {
  out.fill(0);
  for (let t = 0; t < indices.length; t += 3) {
    const a = 3 * indices[t], b = 3 * indices[t + 1], c = 3 * indices[t + 2];
    const ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2], vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { out[i] += nx; out[i + 1] += ny; out[i + 2] += nz; }
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    out[i] /= l; out[i + 1] /= l; out[i + 2] /= l;
  }
}

/** Narrow ribbon on the wall along material coordinate 0. */
function seamStrip(x, normal, nS, nM) {
  const out = new Float32Array(6 * (nS + 1)), index = [], width = 0.022, lift = 0.004;
  for (let i = 0; i <= nS; i++) {
    const a = 3 * i * nM;
    for (const [side, j] of [[0, 1], [1, nM - 1]]) {
      const b = 3 * (i * nM + j), d = Math.hypot(x[b] - x[a], x[b + 1] - x[a + 1], x[b + 2] - x[a + 2]);
      for (let k = 0; k < 3; k++) out[6 * i + 3 * side + k] = x[a + k] + ((x[b + k] - x[a + k]) * width) / d + normal[a + k] * lift;
    }
    if (i < nS) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(out, 3)).setIndex(index);
}

/** Loop points turned to run counterclockwise about `normal`. */
function orient(points, normal) {
  const a = new THREE.Vector3(), o = V(points[0]);
  points.forEach((p, i) => a.add(V(p).sub(o).cross(V(points[(i + 1) % points.length]).sub(o))));
  return a.dot(V(normal)) < 0 ? points.slice().reverse() : points;
}

/** A closed bar of rectangular section around a planar loop: `width` outward, `thick` along the normal. */
function band(points, normal, width, thick) {
  const n = points.length, T = V(normal), corner = [], out = [];
  for (let i = 0; i < n; i++) {
    const p = V(points[i]), along = V(points[(i + 1) % n]).sub(V(points[(i + n - 1) % n])).normalize(), away = along.cross(T).normalize();
    corner.push([[0, -0.5], [1, -0.5], [1, 0.5], [0, 0.5]].map(([a, b]) => p.clone().addScaledVector(away, a * width).addScaledVector(T, b * thick)));
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
    const a = corner[i][k], b = corner[(i + 1) % n][k], c = corner[(i + 1) % n][(k + 1) % 4], d = corner[i][(k + 1) % 4];
    for (const p of [a, b, c, a, c, d]) out.push(p.x, p.y, p.z);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}
