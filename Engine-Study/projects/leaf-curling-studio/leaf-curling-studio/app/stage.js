// The 3D stage: one canvas, one scene, three views (main, side, along the branch).
// Draws only when asked. Knows nothing about sliders or the session.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { createBranch } from '../core/index.js';
import { LeafMesh, BranchMesh, leafMaterial, ghostMaterial, branchMaterial, leafUniforms } from './leafmesh.js';
import { FatLine } from './lines.js';
import { cut, fill, planeFor, planeRange } from './section.js';
import { COLOR } from './theme.js';

const V = (p) => new THREE.Vector3(p[0], p[1], p[2]);
const OFF = 1e7, FOV = 32, TAN = Math.tan(FOV * Math.PI / 360);
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const outline = (m) => { const v = m.boundaryLoops[0].vertices, at = (i) => [m.positions[3 * v[i]], m.positions[3 * v[i] + 1], m.positions[3 * v[i] + 2]]; return v.map((_, i) => [at(i), at((i + 1) % v.length)]); };

export class Stage extends EventTarget {
  constructor({ canvas, root, main, side, axis }) {
    super();
    this.root = root; this.panes = { main, side, axis }; this.hold = false; this.look = 'matte'; this.pad = 0; this.toolbars = []; this.leafShown = true; this.dirty = true;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); this.renderer.autoClear = false; this.renderer.setClearColor(0x000000, 0);
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap; this.renderer.shadowMap.autoUpdate = false;
    this.renderer.localClippingEnabled = true;
    const scene = this.scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#ffffff', '#c9c4bc', 1.9));
    const key = this.key = new THREE.DirectionalLight('#fff8ee', 2.2); key.position.set(210, 190, 130); key.target.position.set(60, -30, 0); key.castShadow = true;
    Object.assign(key.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 20, far: 560 }); key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; key.shadow.normalBias = 0.35; key.shadow.bias = -0.0004;
    const rim = new THREE.DirectionalLight('#dfeaff', 0.55); rim.position.set(-120, 30, -140);
    scene.add(key, key.target, rim);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.ShadowMaterial({ opacity: 0.07, depthWrite: false })); this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = -118; this.ground.receiveShadow = true;
    scene.add(this.ground);

    this.clip = new THREE.Plane(new THREE.Vector3(1, 0, 0), OFF);
    this.leaf = new LeafMesh(leafMaterial()); this.ghost = new LeafMesh(ghostMaterial(), { shadows: false });
    this.branch = new BranchMesh(branchMaterial()); this.ghostBranch = new BranchMesh(new THREE.MeshLambertMaterial({ color: COLOR.bark, transparent: true, opacity: 0.34, depthWrite: false }), { shadows: false });
    this.ghost.mesh.renderOrder = 3; this.ghostBranch.mesh.renderOrder = 2;
    this.stem = this.#makeStem();
    scene.add(this.leaf.group, this.ghost.group, this.branch.group, this.ghostBranch.group, this.stem);
    this.lines = {
      route: new FatLine({ color: COLOR.route, width: 2.2, dashed: true, dash: 3.2, gap: 2, depthTest: false, order: 8 }),
      ghostRim: new FatLine({ color: COLOR.ghost, width: 1.7, capacity: 1024, depthTest: false, opacity: 0.85, order: 6 }),
      over: new FatLine({ color: COLOR.ghost, width: 4, dashed: true, dash: 2.4, gap: 1.6, depthTest: false, order: 9 }),
      trace: new FatLine({ color: COLOR.trace, width: 2, capacity: 2048, order: 5 }),
      guide: new FatLine({ color: COLOR.guide, width: 1.6, dashed: true, dash: 2, gap: 2, order: 5 }),
      spine: new FatLine({ color: COLOR.front, width: 2.4, order: 4 }), ghostSpine: new FatLine({ color: COLOR.ghost, width: 2.4, order: 4 }),
      cut: new FatLine({ color: '#12283d', width: 1.3, capacity: 1024, depthTest: false, order: 7 }),
      T: new FatLine({ color: '#1d2a33', width: 1.6, order: 5 }), N: new FatLine({ color: '#b8432f', width: 1.6, order: 5 }), B: new FatLine({ color: COLOR.left, width: 1.6, order: 5 }),
    };
    for (const l of Object.values(this.lines)) scene.add(l.object);
    this.caps = { leaf: this.#capMesh(COLOR.cutLeaf), branch: this.#capMesh(COLOR.cutBark) };

    this.persp = new THREE.PerspectiveCamera(FOV, 1, 1, 4000); this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 4000); this.camera = this.persp;
    this.insets = { side: { cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000) }, axis: { cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000) } };
    this.controls = new OrbitControls(this.camera, main); this.controls.enableDamping = false; this.controls.minDistance = 30; this.controls.maxDistance = 1500; this.controls.minZoom = 0.2; this.controls.maxZoom = 20;
    this.controls.addEventListener('change', () => this.invalidate());
    this.gizmo = new TransformControls(this.camera, main); this.gizmo.setSize(0.75); this.gizmo.setColors('#b8432f', '#3f7d4e', '#2b5f97', '#e09a2d');
    this.proxy = new THREE.Object3D(); this.proxy.rotation.order = 'YXZ'; scene.add(this.proxy, this.gizmo.getHelper());
    this.gizmo.addEventListener('dragging-changed', (e) => { this.controls.enabled = !e.value; this.dispatchEvent(new CustomEvent(e.value ? 'branchstart' : 'branchend')); });
    this.gizmo.addEventListener('change', () => this.invalidate());
    this.gizmo.addEventListener('objectChange', () => {
      const p = this.proxy.position, e = new THREE.Euler().setFromQuaternion(this.proxy.quaternion, 'YXZ'), deg = (v) => +(v * 180 / Math.PI).toFixed(2);
      this.dispatchEvent(new CustomEvent('branchmove', { detail: this.gizmo.mode === 'translate' ? { center: [p.x, p.y, p.z].map((v) => +v.toFixed(2)) } : { tilt: deg(e.x), yaw: deg(e.y), roll: deg(e.z) } }));
    });
    this.ray = new THREE.Raycaster(); this.section = null; this.sectionResult = null; this.size = [0, 0]; this.drawTimes = [];
    new ResizeObserver(() => this.resize()).observe(root); this.resize();
  }
  invalidate() { this.dirty = true; this.dispatchEvent(new Event('needsdraw')); }

  #makeStem() {
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.6, 0, 0], [-4, -0.1, 0], [-14, -1.8, 0], [-27, -7, 0]].map(V)), 24, 1, 14, false), p = g.attributes.position;
    const path = g.parameters.path; // widen from the leaf base to the cut end
    for (let i = 0; i <= 24; i++) { const c = path.getPointAt(i / 24), k = 1.15 + 0.95 * (i / 24) ** 1.4; for (let j = 0; j <= 14; j++) { const v = i * 15 + j; p.setXYZ(v, c.x + (p.getX(v) - c.x) * k, c.y + (p.getY(v) - c.y) * k, c.z + (p.getZ(v) - c.z) * k * (1 + 0.9 * Math.exp(-i / 3))); } }
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: COLOR.stem, roughness: 0.85 }), m = new THREE.Mesh(g, mat), end = new THREE.Mesh(new THREE.SphereGeometry(2.1, 16, 12), mat); end.position.set(-27, -7, 0);
    const group = new THREE.Group(); group.add(m, end); m.castShadow = m.receiveShadow = end.castShadow = true; group.matrixAutoUpdate = false; m.frustumCulled = end.frustumCulled = false; return group;
  }
  #capMesh(color) { const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })); m.visible = false; m.frustumCulled = false; m.renderOrder = 1; this.scene.add(m); return m; }

  // ---- content -----------------------------------------------------------------
  /** solid: last valid result. ghost: rejected result or null. asked: the fixture being edited. */
  show({ solid, ghost, asked, route, contact, frames, heat }) {
    this.solid = solid; this.ghostResult = ghost; const main = solid || ghost;
    const heatOn = heat ? 1 : 0, turned = leafUniforms.uHeat.value !== heatOn; leafUniforms.uHeat.value = heatOn;
    this.leaf.update(solid); if (turned && heat) this.leaf.stretch();
    if (solid) leafUniforms.uHeatMax.value = Math.max(0.01, solid.request.limits.maxStretch);
    this.ghost.update(ghost?.mesh ? ghost : null);
    this.lines.ghostRim.segments(ghost?.mesh ? outline(ghost.mesh) : []); // drawn through everything, so a request is never hidden
    this.solidBranch = createBranch((solid || { fixture: asked }).fixture.branch); this.branch.update(this.solidBranch);
    const moved = solid && !same(solid.fixture.branch, asked.branch); this.ghostBranch.group.visible = !!moved; if (moved) this.ghostBranch.update(createBranch(asked.branch));
    this.askedBranch = asked.branch; if (!this.gizmo.dragging) this.#placeProxy();
    const own = this.leaf.mesh.material.userData.own.uContact.value; if (contact && solid?.route) own.set(solid.route.contactStart, solid.route.contactEnd); else own.set(0, 0);

    const shape = main?.mesh ? main : null, f = shape?.spine.frames;
    this.stem.visible = !!f; if (f) { const { P, T, N, B } = f[0]; this.stem.matrix.makeBasis(V(T), V(N), V(B).negate()).setPosition(V(P)); this.stem.matrixWorldNeedsUpdate = true; }
    const spine = (r) => (r?.mesh ? r.spine.frames.filter((_, i) => i % 2 === 0).map((q) => q.P) : []);
    this.lines.spine.polyline(spine(solid)); this.lines.ghostSpine.polyline(spine(ghost));
    const asks = ghost || solid, L = asks?.fixture.blade.length, way = asks?.route?.intended;
    this.lines.route.polyline(route && way ? way.map((q) => q.p) : []);
    const past = way && asks.budget?.shortage > 0 ? way.filter((q) => q.s > L).map((q) => q.p) : [];
    this.shortage = past.length ? { points: past, tip: asks.tip.position, by: asks.budget.shortage } : null;
    this.lines.over.polyline(past.length ? [asks.tip.position, ...past] : []);
    for (const [k, key] of [['T', 'T'], ['N', 'N'], ['B', 'B']]) this.lines[key].segments(frames && f ? f.filter((_, i) => i % 5 === 0).map((q) => [q.P, q.P.map((v, d) => v + 5 * q[k][d])]) : []);
    this.leafShown = !(route === 'only'); this.#look(); this.updateSection(); this.renderer.shadowMap.needsUpdate = true; this.invalidate();
  }
  #placeProxy() { const b = this.askedBranch; if (!b) return; const D = Math.PI / 180; this.proxy.position.set(...b.center); this.proxy.rotation.set(b.tilt * D, b.yaw * D, b.roll * D, 'YXZ'); this.proxy.updateMatrixWorld(); }
  setLook(look) { this.look = look; this.#look(); this.invalidate(); }
  #look() {
    const wire = this.look === 'wire'; leafUniforms.uPaper.value = wire ? 1 : 0;
    for (const m of [this.leaf, this.branch]) m.wire.visible = wire;
    this.branch.mesh.material.color.set(wire ? '#e2ddd6' : COLOR.bark);
    const mat = this.leaf.mesh.material, faint = !this.leafShown; if (mat.transparent !== faint) { mat.transparent = faint; mat.needsUpdate = true; } mat.opacity = faint ? 0.16 : 1; mat.depthWrite = !faint; this.leaf.mesh.castShadow = !faint; if (faint) this.leaf.wire.visible = false;
  }
  setBranchTool(mode) { if (mode === 'none') this.gizmo.detach(); else { this.#placeProxy(); this.gizmo.setMode(mode === 'move' ? 'translate' : 'rotate'); this.gizmo.attach(this.proxy); } this.branchTool = mode; this.invalidate(); }
  setRegion(region) { // { kind: 'bump' | 'left' | 'right' | 'all', from, to } or null
    leafUniforms.uRegionKind.value = region ? { bump: 1, left: 2, right: 3, all: 4 }[region.kind] : 0; if (region) leafUniforms.uRegion.value.set(region.from, region.to); this.invalidate();
  }
  setHover(s) { const v = s == null ? -1 : s; if (leafUniforms.uHover.value !== v) { leafUniforms.uHover.value = v; this.invalidate(); } }
  setTrace(paths) { const seg = []; for (const p of paths) for (let i = 0; i + 1 < p.length; i++) seg.push([p[i], p[i + 1]]); this.lines.trace.segments(seg.slice(-2048), true); this.invalidate(); }
  setGuide(from, to) { this.guide = to; this.lines.guide.polyline(from && to ? [from, to] : []); this.invalidate(); }

  // ---- section -------------------------------------------------------------------
  setSection(section) { // { kind, at, flip } or null
    const on = !!section; this.section = section;
    for (const m of [this.leaf.mesh, this.leaf.wire, this.branch.mesh, this.branch.wire, this.ghost.mesh]) { const planes = on ? [this.clip] : null; if (!!m.material.clippingPlanes !== on) { m.material.clippingPlanes = planes; m.material.clipShadows = false; m.material.needsUpdate = true; } }
    this.updateSection(); this.invalidate();
  }
  /** Which side to keep so that the cut faces the camera. */
  sideFacing(kind, at) { const p = planeFor(kind, at, this.solid || this.ghostResult, this.solidBranch); return V(p.normal).dot(this.camera.position) - p.offset > 0; }
  updateSection() {
    const r = this.solid || this.ghostResult; this.sectionResult = null; this.caps.leaf.visible = this.caps.branch.visible = false;
    if (!this.section || !r?.mesh) { this.lines.cut.clear(); this.clipConstant = OFF; return; }
    const { kind, flip } = this.section, range = planeRange(kind, r), at = Math.max(range.min, Math.min(range.max, this.section.at)), plane = planeFor(kind, at, r, this.solidBranch), s = flip ? 1 : -1;
    this.clip.normal.set(...plane.normal).multiplyScalar(s); this.clipConstant = -s * plane.offset;
    const leaf = cut(r.mesh, plane), branch = cut(this.branch.core, plane);
    for (const [k, c] of [['leaf', leaf], ['branch', branch]]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(fill(c, plane), 3)); this.caps[k].geometry.dispose(); this.caps[k].geometry = g; this.caps[k].visible = c.loops.length > 0; }
    this.lines.cut.segments([...leaf.segments, ...branch.segments]);
    this.sectionResult = { plane, leaf, branch, at };
  }

  // ---- cameras --------------------------------------------------------------------
  #points() { // centres with a radius, enough to frame the subject
    const o = [], r = this.solid || this.ghostResult;
    for (const q of [this.solid, this.ghostResult]) if (q?.mesh) { const pad = q.fixture.blade.maxWidth / 2; q.spine.frames.forEach((f, i) => { if (i % 4 === 0) o.push([V(f.P), Math.min(pad, 4 + i / 4)]); }); }
    for (const d of [r?.fixture.branch, this.ghostBranch.group.visible ? this.askedBranch : null]) if (d) { const b = createBranch(d), h = Math.min(b.half, 42); for (const u of [-h, 0, h]) o.push([V(b.frameAt(u).c), d.radius]); }
    if (this.shortage) for (const p of this.shortage.points) o.push([V(p), 2]);
    if (this.guide) o.push([V(this.guide), 5]);
    if (r?.mesh) { const { P, T, N } = r.spine.frames[0]; o.push([V(P).addScaledVector(V(T), -27).addScaledVector(V(N), -7), 3]); }
    return o;
  }
  axisDirection() { const a = V((this.solidBranch || createBranch({})).axis); return a.z < 0 ? a.negate() : a; }
  directions() {
    const a = this.axisDirection(), across = new THREE.Vector3(0, 1, 0).cross(a); if (across.length() < 1e-3) across.set(1, 0, 0);
    return { home: this.#homeDirection(), front: new THREE.Vector3(0, 0, 1), side: new THREE.Vector3(1, 0, 0), top: new THREE.Vector3(0, 1, 0.0001).normalize(), axis: a, branchside: across.normalize() };
  }
  // Home is a three-quarter view. Of a few fixed angles it takes the one where most
  // of the blade is in front of the branch and turned toward the viewer.
  #homeDirection() {
    if (this.homeView) return V(this.homeView).normalize();
    const rows = [this.solid, this.ghostResult].filter((q) => q?.mesh); let best = null;
    for (const [i, d] of [[0.62, 0.42, 0.9], [0.5, 0.1, 0.9], [-0.42, 0.16, 0.92], [0.45, -0.28, 0.9], [-0.42, -0.26, 0.92], [0.14, 0.36, 0.92], [-0.25, 0.36, 0.9]].entries()) {
      const dir = V(d).normalize(), D = dir.toArray(); let sum = 0, all = 0;
      for (const r of rows) for (let k = 4; k < r.spine.frames.length; k += 8) { const { P, N } = r.spine.frames[k], facing = Math.abs(N[0] * D[0] + N[1] * D[1] + N[2] * D[2]); let open = 1; for (let t = 3; t < 75 && open; t += 6) if (this.solidBranch.clearance(P.map((v, j) => v + (t + 1) * D[j])) < 0) open = 0; sum += open * (0.35 + facing); all++; }
      const score = sum / Math.max(1, all) + (i ? 0 : 0.12); if (!best || score > best.score) best = { score, dir };
    }
    return best.dir;
  }
  #basis(dir) { const upHint = Math.abs(dir.y) > 0.98 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0), x = new THREE.Vector3().crossVectors(upHint, dir).normalize(); return { x, y: new THREE.Vector3().crossVectors(dir, x), z: dir }; }
  frame(name = 'home', { instant = false } = {}) {
    const dir = this.directions()[name] || this.directions().home, { x, y, z } = this.#basis(dir), pts = this.#points(); if (!pts.length) return;
    const { width: w, height: h } = this.mainRect(), tv = TAN * Math.max(0.5, (h - this.toolbars.reduce((a, e) => a + e.offsetHeight + 10, 34)) / h), th = TAN * (w - this.pad - 36) / h; // room for the toolbars
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const [p, r] of pts) [x, y, z].forEach((e, k) => { const v = p.dot(e); lo[k] = Math.min(lo[k], v - r); hi[k] = Math.max(hi[k], v + r); });
    const c = lo.map((v, k) => (v + hi[k]) / 2), target = new THREE.Vector3().addScaledVector(x, c[0]).addScaledVector(y, c[1]).addScaledVector(z, c[2]); let dist = 60;
    for (const [p, r] of pts) { const q = p.clone().sub(target), depth = q.dot(z); dist = Math.max(dist, (Math.abs(q.dot(x)) + r) / th + depth, (Math.abs(q.dot(y)) + r) / tv + depth); }
    this.moveCamera(target, dir, dist, instant);
  }
  moveCamera(target, dir, dist, instant) {
    const from = { t: this.controls.target.clone(), d: this.camera.position.clone().sub(this.controls.target).normalize(), r: this.distance() };
    const put = (t, d, r) => { this.controls.target.copy(t); this.camera.position.copy(t).addScaledVector(d, this.camera === this.ortho ? 900 : r); this.camera.up.set(0, 1, 0); if (this.camera === this.ortho) { this.orthoHeight = 2 * r * TAN; this.ortho.zoom = 1; this.#lens(); } this.controls.update(); this.invalidate(); };
    cancelAnimationFrame(this.tween);
    if (instant || reducedMotion()) { put(target, dir, dist); return; }
    const t0 = performance.now(), step = (now) => { const k = Math.min(1, (now - t0) / 260), e = 1 - (1 - k) ** 3; put(from.t.clone().lerp(target, e), from.d.clone().lerp(dir, e).normalize(), from.r + (dist - from.r) * e); if (k < 1) this.tween = requestAnimationFrame(step); else put(target, dir, dist); };
    this.tween = requestAnimationFrame(step);
  }
  distance() { return this.camera === this.ortho ? this.orthoHeight / this.ortho.zoom / (2 * TAN) : this.persp.position.distanceTo(this.controls.target); }
  setProjection(kind) {
    const next = kind === 'orthographic' ? this.ortho : this.persp; if (next === this.camera) return;
    const r = this.distance(), dir = this.camera.position.clone().sub(this.controls.target).normalize(); this.camera = next; this.controls.object = next; this.gizmo.camera = next; this.moveCamera(this.controls.target.clone(), dir, r, true);
  }
  get projection() { return this.camera === this.ortho ? 'orthographic' : 'perspective'; }
  cameraState() { const c = this.camera; return { projection: this.projection, position: c.position.toArray(), target: this.controls.target.toArray(), zoom: c.zoom, height: this.camera === this.ortho ? this.orthoHeight : null }; }
  mainRect() { return this.#rect('main'); }
  #rect(k) { const a = this.root.getBoundingClientRect(), b = this.panes[k].getBoundingClientRect(); return { left: b.left - a.left, top: b.top - a.top, width: b.width, height: b.height }; }
  #lens() { const { width: w, height: h } = this.mainRect(), a = w / Math.max(1, h); this.persp.aspect = a; this.persp.updateProjectionMatrix(); const H = (this.orthoHeight ||= 200) / 2; for (const c of [this.persp, this.ortho]) if (this.pad) c.setViewOffset(w, h, this.pad / 2, 0, w, h); else c.clearViewOffset(); Object.assign(this.ortho, { left: -H * a, right: H * a, top: H, bottom: -H }); this.ortho.updateProjectionMatrix(); }
  /** Keeps the subject centred in the space left of a floating pane. */
  setPad(px) { this.pad = px; this.#lens(); this.invalidate(); }
  resize() { const w = Math.max(1, this.root.clientWidth), h = Math.max(1, this.root.clientHeight); if (w !== this.size[0] || h !== this.size[1]) { this.size = [w, h]; this.renderer.setSize(w, h, false); } this.#lens(); this.invalidate(); }
  #inset(k) {
    const pane = this.insets[k], cam = pane.cam, r = this.#rect(k); if (!r.width || !r.height) return r;
    const d = this.directions(), dir = k === 'side' ? d.branchside : d.axis;
    const { x, y, z } = this.#basis(dir), lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]; let deep = 0;
    for (const [p, rad] of this.#points()) { [x, y].forEach((e, i) => { const v = p.dot(e); lo[i] = Math.min(lo[i], v - rad); hi[i] = Math.max(hi[i], v + rad); }); deep = p.dot(z); }
    if (lo[0] === Infinity) return r;
    const aspect = r.width / r.height, need = Math.max((hi[1] - lo[1]) / 2 * r.height / (r.height - 34), (hi[0] - lo[0]) / 2 / aspect) * 1.12, c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], f = pane.fit;
    // Keep the framing still while the subject fits, so small edits do not make it breathe.
    if (!f || need > f.h * 1.02 || need < f.h * 0.72 || Math.abs(c[0] - f.c[0]) > f.h * 0.14 || Math.abs(c[1] - f.c[1]) > f.h * 0.14) pane.fit = { h: need * 1.04, c };
    const H = pane.fit.h; Object.assign(cam, { left: -H * aspect, right: H * aspect, top: H, bottom: -H }); cam.updateProjectionMatrix();
    cam.position.set(0, 0, 0).addScaledVector(x, pane.fit.c[0]).addScaledVector(y, pane.fit.c[1] + 8 * 2 * H / r.height).addScaledVector(z, deep + 900); cam.up.copy(y); cam.lookAt(cam.position.clone().sub(z)); cam.updateMatrixWorld();
    pane.mmPerPx = 2 * H / r.height; return r;
  }

  // ---- drawing --------------------------------------------------------------------
  draw() {
    const t0 = performance.now(), R = this.renderer, H = this.size[1]; this.dirty = false;
    R.setScissorTest(false); R.setViewport(0, 0, ...this.size); R.clear(); R.setScissorTest(true); R.info.autoReset = false; R.info.reset();
    const pass = (rect, cam) => { const y = H - rect.top - rect.height; R.setViewport(rect.left, y, rect.width, rect.height); R.setScissor(rect.left, y, rect.width, rect.height); R.clearDepth(); R.render(this.scene, cam); };
    const L = this.lines, caps = [this.caps.leaf.visible, this.caps.branch.visible], bm = this.branch.mesh.material, helper = this.gizmo.getHelper(), clipOn = this.section && this.sectionResult;
    L.spine.object.visible = L.ghostSpine.object.visible = false; this.ground.visible = this.camera.position.y > this.ground.position.y + 2; this.clip.constant = clipOn ? this.clipConstant : OFF; helper.visible = !!this.branchTool && this.branchTool !== 'none';
    this.branch.mesh.receiveShadow = true; pass(this.mainRect(), this.camera);
    // Insets: no clipping, no gizmo, and a spine line because the blade is edge-on here.
    this.ground.visible = false; helper.visible = false; this.clip.constant = OFF; this.caps.leaf.visible = this.caps.branch.visible = false;
    L.spine.object.visible = L.spine.count > 0 && this.leafShown; L.ghostSpine.object.visible = L.ghostSpine.count > 0;
    for (const k of ['side', 'axis']) {
      const rect = this.#inset(k); if (!rect.width || !rect.height) continue;
      if (k === 'axis') { bm.transparent = true; bm.opacity = 0.45; }
      pass(rect, this.insets[k].cam);
      if (k === 'axis') { bm.transparent = false; bm.opacity = 1; }
    }
    [this.caps.leaf.visible, this.caps.branch.visible] = caps;
    this.lastDraw = performance.now() - t0; this.dispatchEvent(new Event('drawn'));
  }

  // ---- pointing ---------------------------------------------------------------------
  project(p) { const r = this.mainRect(), v = V(p).project(this.camera); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, visible: v.z < 1 && v.z > -1 }; }
  #aim(e) { const b = this.panes.main.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), this.camera); return this.ray.ray; }
  pick(e) {
    this.#aim(e); const target = this.solid?.mesh && this.leafShown ? this.leaf : this.ghostResult?.mesh ? this.ghost : null; if (!target) return null;
    const hits = this.ray.intersectObject(target.mesh, false).filter((h) => !this.sectionResult || this.clip.normal.dot(h.point) + this.clipConstant >= 0), hit = hits[0]; if (!hit) return null;
    const block = this.ray.intersectObject(this.branch.mesh, false).find((h) => !this.sectionResult || this.clip.normal.dot(h.point) + this.clipConstant >= 0); if (block && block.distance < hit.distance - 0.5) return null;
    const a = target.geometry.attributes.aSurf, p = target.geometry.attributes.position, tri = new THREE.Triangle(new THREE.Vector3().fromBufferAttribute(p, hit.face.a), new THREE.Vector3().fromBufferAttribute(p, hit.face.b), new THREE.Vector3().fromBufferAttribute(p, hit.face.c)), b = tri.getBarycoord(hit.point, new THREE.Vector3()) || new THREE.Vector3(1, 0, 0);
    const at = (k) => b.x * a.getComponent(hit.face.a, k) + b.y * a.getComponent(hit.face.b, k) + b.z * a.getComponent(hit.face.c, k);
    return { s: at(0), w: at(1), part: Math.round(a.getW(hit.face.a)), point: hit.point.toArray() };
  }
  /** Pointer position on the plane through `point`; falls back to a screen-parallel plane when seen edge-on. */
  onPlane(e, point, normal) {
    const ray = this.#aim(e), view = this.camera.getWorldDirection(new THREE.Vector3()), n = Math.abs(ray.direction.dot(V(normal))) > 0.2 ? V(normal) : view;
    return ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, V(point)), new THREE.Vector3())?.toArray() ?? null;
  }
}
