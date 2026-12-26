// 3D view. Renders on demand. The camera only moves on user input, Fit, a view button or an
// explicit "zoom to witness". Loading or editing a mesh never moves it.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/controls/OrbitControls.js';
import { BACKDROP, BODY, CLASSES, CUT, INK, materialColor, severity, traceMark } from './palette.js';
import { add, cross, cutTriangles, dot, fillCut, mul, norm, pick, sectionPlane, sub } from './geometry.js';

const FOV = 32;
const CREASE = Math.cos((38 * Math.PI) / 180);
const vec = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

/** Screen-space thick lines: `width` in CSS pixels at any zoom. */
class ThickLines {
  constructor(color, width, { order = 10, depthTest = false, opacity = 1 } = {}) {
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthTest, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { color: { value: new THREE.Color(color) }, width: { value: width }, size: { value: new THREE.Vector2(1, 1) }, near: { value: 1e-3 }, opacity: { value: opacity } },
      vertexShader: `attribute vec3 other; attribute float side; uniform vec2 size; uniform float width; uniform float near;
        void main() {
          vec4 a = modelViewMatrix * vec4(position, 1.0), b = modelViewMatrix * vec4(other, 1.0);
          if (a.z > -near && b.z < -near) a = mix(a, b, (a.z + near) / (a.z - b.z));
          else if (b.z > -near && a.z < -near) b = mix(b, a, (b.z + near) / (b.z - a.z));
          vec4 ca = projectionMatrix * a, cb = projectionMatrix * b;
          vec2 d = (cb.xy / cb.w - ca.xy / ca.w) * size;
          float n = length(d);
          d = n > 0.0 ? d / n : vec2(1.0, 0.0);
          ca.xy += (vec2(-d.y, d.x) * side - d) * 0.5 * width / size * ca.w;
          gl_Position = ca;
        }`,
      fragmentShader: `uniform vec3 color; uniform float opacity; void main() {
          gl_FragColor = vec4(color, opacity);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
  }

  /** `flat` holds x,y,z pairs of segment ends, already relative to the scene origin. */
  set(flat) {
    const n = flat.length / 6;
    const position = new Float32Array(n * 12), other = new Float32Array(n * 12), side = new Float32Array(n * 4), index = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const a = [flat[6 * i], flat[6 * i + 1], flat[6 * i + 2]], b = [flat[6 * i + 3], flat[6 * i + 4], flat[6 * i + 5]];
      [a, a, b, b].forEach((p, k) => position.set(p, 12 * i + 3 * k));
      [b, b, a, a].forEach((p, k) => other.set(p, 12 * i + 3 * k));
      side.set([1, -1, -1, 1], 4 * i);
      index.set([0, 1, 2, 2, 1, 3].map((k) => 4 * i + k), 6 * i);
    }
    this.mesh.geometry.dispose();
    const g = this.mesh.geometry = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('other', new THREE.BufferAttribute(other, 3));
    g.setAttribute('side', new THREE.BufferAttribute(side, 1));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.filled = n > 0;
    this.mesh.visible = this.filled;
  }
}

function markTexture(cls) {
  const n = 48, canvas = new OffscreenCanvas(n, n), c = canvas.getContext('2d');
  const { mark, color } = CLASSES[cls];
  c.lineJoin = c.lineCap = 'round';
  traceMark(c, mark, n / 2, n / 2, 15);
  c.strokeStyle = '#fff'; c.lineWidth = mark === 'x' ? 16 : 10; c.stroke();
  c.strokeStyle = c.fillStyle = color; c.lineWidth = 9;
  if (mark === 'x') c.stroke(); else c.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Viewer {
  constructor(host, { onPick, onChange } = {}) {
    this.host = host;
    this.onPick = onPick ?? (() => {});
    this.onChange = onChange ?? (() => {});
    this.options = { mode: 'clean', half: 'both', overlays: { events: true, witnesses: true, contact: false, route: true, loops: false, stations: true }, section: { on: false, axis: 's', value: 0, flip: false, cap: true } };
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.localClippingEnabled = true;
    this.renderer.setClearColor(BACKDROP);
    this.canvas = this.renderer.domElement;
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'application');
    this.canvas.setAttribute('aria-label', '3D view of the mesh. Drag to orbit, right drag or arrow keys to pan, wheel or plus and minus to zoom, click a triangle to select it.');
    this.labels = document.createElement('div');
    this.labels.className = 'scene-labels';
    this.labels.setAttribute('aria-hidden', 'true');
    host.append(this.canvas, this.labels);

    this.scene = new THREE.Scene();
    this.perspective = new THREE.PerspectiveCamera(FOV, 1, 0.01, 100);
    this.orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
    this.camera = this.perspective;
    this.scene.add(this.perspective, this.orthographic);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xa9b4bf, 1.9));
    this.key = new THREE.DirectionalLight(0xffffff, 1.7);
    this.scene.add(this.key, this.key.target);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.clip = new THREE.Plane();
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    this.body = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.body.frustumCulled = false;
    this.edges = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#2b5c8f' }));
    this.edges.frustumCulled = false;
    this.edges.visible = false;
    this.cap = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 0.5 }));
    this.cap.frustumCulled = false;
    this.contact = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: CLASSES['allowed-contact'].color, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    this.contact.frustumCulled = false;
    this.contact.renderOrder = 5;
    this.root.add(this.body, this.edges, this.cap, this.contact);
    this.lines = {
      cut: new ThickLines(INK, 2, { order: 6, depthTest: true }),
      loops: new ThickLines('#3a4753', 1.6, { order: 8 }),
      stations: new ThickLines('#5a6772', 1.6, { order: 7, opacity: 0.7 }),
      routeHalo: new ThickLines('#ffffff', 7, { order: 11 }),
      route: new ThickLines(INK, 3.5, { order: 12 }),
      pickHalo: new ThickLines('#ffffff', 6, { order: 13 }),
      pick: new ThickLines(INK, 2.5, { order: 14 }),
    };
    for (const l of Object.values(this.lines)) this.root.add(l.mesh);
    this.marks = {};
    for (const cls of ['crossing', 'invalid-coincidence', 'unresolved', 'separated']) {
      const m = this.marks[cls] = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ map: markTexture(cls), size: 13, sizeAttenuation: false, transparent: true, depthTest: false, depthWrite: false }));
      m.frustumCulled = false; m.renderOrder = 9; m.visible = false;
      this.root.add(m);
    }

    this.up = [0, 1, 0];
    this.#makeControls(new THREE.Vector3());
    this.timing = { draw: null, present: null };
    this.frames = 0;
    this.#bindPicking();
    new ResizeObserver(() => this.#resize()).observe(host);
    this.#resize();
  }

  // --- mesh and report -----------------------------------------------------------------

  setSnapshot(snapshot, frame) {
    const { positions, indices } = { positions: snapshot.arrays.positions.data, indices: snapshot.arrays.indices.data };
    const old = this.snapshot;
    const sameTopology = old && old.arrays.indices.data.length === indices.length && old.arrays.indices.data.every((x, i) => x === indices[i]);
    this.snapshot = snapshot;
    this.frame = frame;
    this.positions = positions;
    this.indices = indices;
    this.materials = new Map(snapshot.materials.map((m) => [m.id, m]));
    this.origin = frame.box.center;
    this.root.position.set(...this.origin);
    this.report = null;
    this.selected = [];
    const corners = indices.length;
    let g = this.body.geometry;
    if (!sameTopology) {
      g.dispose();
      g = this.body.geometry = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(corners * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(corners * 3), 3));
      this.edgeList = null;
    }
    const p = g.attributes.position.array, o = this.origin;
    for (let c = 0; c < corners; c++) for (let k = 0; k < 3; k++) p[3 * c + k] = positions[3 * indices[c] + k] - o[k];
    g.attributes.position.needsUpdate = true;
    this.#normals(g.attributes.normal.array);
    g.attributes.normal.needsUpdate = true;
    this.#half();
    this.#edges();
    this.#colors();
    this.#section();
    this.#loops();
    this.#stations();
    this.#clearReport();
    this.invalidate();
  }

  /** `route` is the leak route for drawing, as { s, t, h } points. */
  setReport(report, route = []) {
    this.report = report;
    this.#clearReport();
    if (report) {
      const worst = this.worst = new Map();
      for (const e of report.events ?? []) for (const t of e.triangles) if (!worst.has(t) || severity(e.class) < severity(worst.get(t))) worst.set(t, e.class);
      for (const c of report.map?.cells ?? []) if (!worst.has(c.tri) || severity(c.class) < severity(worst.get(c.tri))) worst.set(c.tri, c.class);
      this.#contactPatch(report);
      this.#marks(report);
      const line = route.map((q) => sub(add(this.frame.toPoint(q.s, q.t), mul(this.frame.at(q.s).normal, q.h)), this.origin)), flat = [];
      for (let i = 0; i + 1 < line.length; i++) flat.push(...line[i], ...line[i + 1]);
      this.lines.route.set(flat); this.lines.routeHalo.set(flat);
    }
    this.#colors();
    this.#visibility();
    this.invalidate();
  }

  /** Highlight up to two witness triangles, or a single point of interest. */
  select(triangles = []) {
    this.selected = triangles.filter((t) => t >= 0 && 3 * t < (this.indices?.length ?? 0));
    const flat = [];
    for (const t of this.selected) {
      const q = this.triangle(t).map((x) => sub(x, this.origin));
      for (let k = 0; k < 3; k++) flat.push(...q[k], ...q[(k + 1) % 3]);
    }
    this.lines.pick.set(flat); this.lines.pickHalo.set(flat);
    this.#visibility();
    this.invalidate();
  }

  triangle(t) { return [0, 1, 2].map((k) => { const i = 3 * this.indices[3 * t + k]; return [this.positions[i], this.positions[i + 1], this.positions[i + 2]]; }); }
  materialOf(t) { return this.materials.get(this.snapshot.arrays.materialIds.data[t]); }

  // --- display options -----------------------------------------------------------------

  setMode(mode) { this.options.mode = mode; this.#edges(); this.#colors(); this.invalidate(); }
  setHalf(half) { this.options.half = half; this.#half(); this.#edges(true); this.invalidate(); }
  setOverlay(name, on) { this.options.overlays[name] = on; this.#visibility(); this.invalidate(); }
  setSection(patch) { Object.assign(this.options.section, patch); this.#section(); this.invalidate(); }

  // --- camera --------------------------------------------------------------------------

  setProjection(kind) {
    const next = kind === 'orthographic' ? this.orthographic : this.perspective;
    if (next === this.camera) return;
    const target = this.controls.target, from = this.camera;
    const height = this.#viewHeight();
    const dir = from.position.clone().sub(target).normalize();
    this.camera = next;
    this.#place(target.clone(), dir, height);
  }

  /** Show the whole mesh from the current direction. */
  fit() {
    if (!this.frame) return;
    const { center, radius } = this.frame.box;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.#place(vec(center), dir, this.#heightFor(radius * 1.04));
  }

  view(name) {
    const f = this.frame;
    if (!f) return;
    const mid = f.at(f.length / 2), box = f.box;
    let at = box.center, radius = box.radius * 1.04, frame = mid, kind = 'orthographic', dir;
    if (name === 'start' || name === 'end') {
      const s = name === 'start' ? 0 : f.length;
      frame = f.at(s); at = frame.p; radius = f.length * 0.16; dir = frame.across;
    } else if (name === 'top') dir = add(mid.normal, mul(mid.across, 1e-5));
    else if (name === 'front') dir = mid.across;
    else if (name === 'side') dir = mul(mid.tangent, -1);
    else { kind = 'perspective'; dir = add(add(mul(mid.tangent, -0.55), mul(mid.normal, 0.75)), mul(mid.across, 1)); }
    this.#setUp(frame.normal);
    this.camera = kind === 'orthographic' ? this.orthographic : this.perspective;
    this.#place(vec(at), vec(norm(dir)), this.#heightFor(radius));
  }

  /** Frame a few points without changing the viewing direction. */
  zoomTo(points, atLeast = 0, pad = 2.2) {
    if (!points.length) return;
    const center = mul(points.reduce(add, [0, 0, 0]), 1 / points.length);
    const r = Math.max(...points.map((p) => Math.hypot(...sub(p, center))), atLeast, this.frame.box.radius * 1e-5);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.#place(vec(center), dir, this.#heightFor(r * pad));
  }

  zoomBy(k) { this.#place(this.controls.target.clone(), this.camera.position.clone().sub(this.controls.target).normalize(), this.#viewHeight() / k); }

  cameraState() {
    return { projection: this.camera === this.orthographic ? 'orthographic' : 'perspective', position: this.camera.position.toArray(), target: this.controls.target.toArray(), zoom: this.camera.zoom, up: [...this.up] };
  }

  /** Is the mesh in view and larger than a few pixels? */
  meshInView() {
    if (!this.frame) return true;
    const { center, radius } = this.frame.box;
    const c = vec(center).applyMatrix4(this.camera.matrixWorldInverse);
    const height = this.camera === this.orthographic ? this.#viewHeight() : 2 * Math.tan((FOV * Math.PI) / 360) * Math.max(-c.z, 1e-12);
    const half = height / 2, aspect = this.width / this.height;
    if ((radius / height) * this.height < 12) return false;
    if (radius > half * 60 && this.lastFitRadius !== undefined && Math.abs(Math.log10(radius / this.lastFitRadius)) > 1) return false;
    return Math.abs(c.x) < half * aspect + radius && Math.abs(c.y) < half + radius;
  }

  #viewHeight() {
    if (this.camera === this.orthographic) return (this.camera.top - this.camera.bottom) / this.camera.zoom;
    return 2 * Math.tan((FOV * Math.PI) / 360) * this.camera.position.distanceTo(this.controls.target);
  }

  #heightFor(radius) { return (2 * radius) / Math.min(1, this.width / this.height); }

  #place(target, dir, height) {
    const distance = height / (2 * Math.tan((FOV * Math.PI) / 360));
    this.camera.up.set(...this.up);
    this.camera.position.copy(target).addScaledVector(dir, distance);
    if (this.camera === this.orthographic) { this.camera.zoom = 1; this.#ortho(height); }
    this.lastFitRadius = this.frame?.box.radius;
    this.#makeControls(target);
    this.invalidate();
  }

  #ortho(height) {
    const c = this.orthographic, a = this.width / this.height;
    c.top = height / 2; c.bottom = -height / 2; c.left = (-height / 2) * a; c.right = (height / 2) * a;
    c.updateProjectionMatrix();
  }

  #setUp(up) { this.up = [...up]; }

  // OrbitControls fixes its up axis when constructed, so it is rebuilt when the camera is placed.
  #makeControls(target) {
    this.controls?.dispose();
    this.camera.up.set(...this.up);
    const c = this.controls = new OrbitControls(this.camera, this.canvas);
    c.enableDamping = false;
    c.zoomToCursor = true;
    c.keyPanSpeed = 18;
    c.target.copy(target);
    c.update();
    c.listenToKeyEvents(this.canvas);
    c.addEventListener('change', () => this.invalidate());
  }

  #resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    if (w === this.width && h === this.height) return;
    const height = this.width ? this.orthographic.top - this.orthographic.bottom : 2;
    this.width = w; this.height = h;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.perspective.aspect = w / h;
    this.perspective.updateProjectionMatrix();
    this.#ortho(height);
    this.invalidate();
  }

  // --- drawing -------------------------------------------------------------------------

  invalidate() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(() => { this.pending = 0; this.draw(); });
  }

  draw() {
    const t0 = performance.now();
    const cam = this.camera, target = this.controls.target;
    const box = this.frame?.box;
    if (box) {
      const d = cam.position.distanceTo(vec(box.center)), focus = cam.position.distanceTo(target);
      cam.far = d + box.radius * 1.6;
      cam.near = Math.max(d - box.radius * 1.6, Math.min(focus, cam.far) * 0.02);
      cam.updateProjectionMatrix();
    }
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const back = cam.position.clone().sub(target).normalize();
    this.key.position.copy(target).add(back).addScaledVector(right, -0.45).addScaledVector(up, 0.6);
    this.key.target.position.copy(target);
    for (const l of Object.values(this.lines)) { l.material.uniforms.size.value.set(this.width / 2, this.height / 2); l.material.uniforms.near.value = cam.near; }
    this.#labels();
    this.renderer.render(this.scene, cam);
    this.frames++;
    this.timing.draw = performance.now() - t0;
    requestAnimationFrame(() => { this.timing.present = performance.now() - t0; });
    this.onChange();
  }

  #visibility() {
    const o = this.options.overlays;
    this.contact.visible = o.contact && !!this.contact.geometry.attributes.position;
    for (const m of Object.values(this.marks)) m.visible = o.events && !!m.userData.count;
    for (const [name, on] of [['loops', o.loops], ['stations', o.stations], ['route', o.route], ['routeHalo', o.route], ['pick', o.witnesses], ['pickHalo', o.witnesses]]) this.lines[name].mesh.visible = on && !!this.lines[name].filled;
  }

  #normals(out) {
    const { positions: P, indices: I } = this;
    const nt = I.length / 3, face = new Float64Array(I.length), unit = new Float64Array(I.length);
    const head = new Int32Array(P.length / 3).fill(-1), next = new Int32Array(I.length);
    for (let f = 0; f < nt; f++) {
      const a = 3 * I[3 * f], b = 3 * I[3 * f + 1], c = 3 * I[3 * f + 2];
      const n = cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
      const l = Math.hypot(...n) || 1;
      for (let k = 0; k < 3; k++) { face[3 * f + k] = n[k]; unit[3 * f + k] = n[k] / l; const v = I[3 * f + k]; next[3 * f + k] = head[v]; head[v] = 3 * f + k; }
    }
    for (let c = 0; c < I.length; c++) {
      const f = 3 * Math.floor(c / 3);
      let x = 0, y = 0, z = 0;
      for (let q = head[I[c]]; q >= 0; q = next[q]) {
        const g = 3 * Math.floor(q / 3);
        if (unit[f] * unit[g] + unit[f + 1] * unit[g + 1] + unit[f + 2] * unit[g + 2] < CREASE) continue;
        x += face[g]; y += face[g + 1]; z += face[g + 2];
      }
      const l = Math.hypot(x, y, z);
      out[3 * c] = l ? x / l : unit[f]; out[3 * c + 1] = l ? y / l : unit[f + 1]; out[3 * c + 2] = l ? z / l : unit[f + 2];
    }
  }

  #shown(t) { const h = this.options.half; return h === 'both' || (this.materialOf(t)?.side ?? '') !== (h === 'A' ? 'B' : 'A'); }

  #half() {
    if (!this.indices) return;
    const g = this.body.geometry;
    if (this.options.half === 'both') { g.setIndex(null); return; }
    const keep = [];
    for (let t = 0; 3 * t < this.indices.length; t++) if (this.#shown(t)) keep.push(3 * t, 3 * t + 1, 3 * t + 2);
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(keep), 1));
  }

  #edges(rebuild = false) {
    this.edges.visible = this.options.mode === 'wire';
    if (!this.edges.visible || !this.indices) return;
    const I = this.indices, o = this.origin;
    if (!this.edgeList || rebuild) {
      const seen = new Set(), list = [], n = this.positions.length / 3;
      for (let t = 0; 3 * t < I.length; t++) if (this.#shown(t)) for (let k = 0; k < 3; k++) {
        const a = I[3 * t + k], b = I[3 * t + ((k + 1) % 3)], key = Math.min(a, b) * n + Math.max(a, b);
        if (!seen.has(key)) { seen.add(key); list.push(a, b); }
      }
      this.edgeList = Uint32Array.from(list);
    }
    const flat = new Float32Array(this.edgeList.length * 3);
    this.edgeList.forEach((v, i) => { for (let k = 0; k < 3; k++) flat[3 * i + k] = this.positions[3 * v + k] - o[k]; });
    this.edges.geometry.dispose();
    this.edges.geometry = new THREE.BufferGeometry();
    this.edges.geometry.setAttribute('position', new THREE.BufferAttribute(flat, 3));
  }

  #colors() {
    if (!this.indices) return;
    const { mode } = this.options, out = this.body.geometry.attributes.color;
    const body = rgb(BODY), wire = rgb('#f7f9fa'), rest = rgb('#dfe3e6');
    const mats = new Map([...this.materials].map(([id, m]) => [id, rgb(materialColor(m))]));
    const classes = Object.fromEntries(Object.entries(CLASSES).map(([k, v]) => [k, rgb(k === 'separated' ? '#b4bdc5' : v.color)]));
    const ids = this.snapshot.arrays.materialIds.data;
    for (let t = 0; t < ids.length; t++) {
      const c = mode === 'wire' ? wire : mode === 'material' ? mats.get(ids[t]) ?? rest : mode === 'events' ? classes[this.worst?.get(t)] ?? rest : body;
      for (let k = 0; k < 3; k++) out.array.set(c, 9 * t + 3 * k);
    }
    out.needsUpdate = true;
  }

  #section() {
    const sec = this.options.section;
    const planes = sec.on && this.frame ? [this.clip] : null;
    for (const m of [this.material, this.edges.material]) if (!!m.clippingPlanes !== !!planes) { m.clippingPlanes = planes; m.needsUpdate = true; }
    this.cap.visible = !!planes && sec.cap;
    if (!planes) { this.lines.cut.set([]); this.plane = null; return; }
    const plane = this.plane = sectionPlane(this.frame, sec.axis, sec.value);
    const keep = mul(plane.n, sec.flip ? 1 : -1);
    this.clip.setFromNormalAndCoplanarPoint(vec(keep), vec(plane.origin));
    const cut = this.cut = cutTriangles(this.positions, this.indices, plane);
    const place = (u, v) => sub(add(add(plane.origin, mul(plane.u, u)), mul(plane.v, v)), this.origin);
    const flat = [];
    for (let i = 0; i < cut.tri.length; i++) if (this.#shown(cut.tri[i])) flat.push(...place(cut.seg[4 * i], cut.seg[4 * i + 1]), ...place(cut.seg[4 * i + 2], cut.seg[4 * i + 3]));
    this.lines.cut.set(flat);
    const pos = [], col = [];
    if (sec.cap) for (const q of fillCut(cut, (t) => this.materialOf(t)?.side)) {
      if (this.options.half !== 'both' && q.side && q.side !== this.options.half) continue;
      const c = rgb(q.winding > 1 ? CUT.overlap : CUT[q.side ?? 'none']);
      const a = place(q.u0, q.lo0), b = place(q.u1, q.lo1), d = place(q.u1, q.hi1), e = place(q.u0, q.hi0);
      pos.push(...a, ...b, ...d, ...a, ...d, ...e);
      for (let k = 0; k < 6; k++) col.push(...c);
    }
    this.cap.geometry.dispose();
    this.cap.geometry = new THREE.BufferGeometry();
    this.cap.geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(pos), 3));
    this.cap.geometry.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(col), 3));
  }

  #loops() {
    const flat = [];
    for (const l of this.snapshot.loops) for (let i = 0; i < l.vertices.length - (l.closed === false ? 1 : 0); i++) {
      for (const v of [l.vertices[i], l.vertices[(i + 1) % l.vertices.length]]) for (let k = 0; k < 3; k++) flat.push(this.positions[3 * v + k] - this.origin[k]);
    }
    this.lines.loops.set(flat);
    this.#visibility();
  }

  #stations() {
    const flat = [];
    if (this.frame.declared) {
      const st = this.frame.stations, w = this.frame.length * 0.16;
      const every = Math.max(1, Math.round(st.length / 8)); // a tick now and then, not one per mesh row
      st.forEach((q, i) => {
        const ends = i === 0 || i === st.length - 1, r = ends ? w : i % every ? 0 : w * 0.25;
        flat.push(...sub(add(q.p, mul(q.across, -r)), this.origin), ...sub(add(q.p, mul(q.across, r)), this.origin));
        if (ends) flat.push(...sub(add(q.p, mul(q.normal, -r)), this.origin), ...sub(add(q.p, mul(q.normal, r)), this.origin));
        if (i) flat.push(...sub(st[i - 1].p, this.origin), ...sub(q.p, this.origin));
      });
    }
    this.lines.stations.set(flat);
    this.#visibility();
  }

  #clearReport() {
    this.worst = null;
    this.contact.geometry.dispose();
    this.contact.geometry = new THREE.BufferGeometry();
    for (const m of Object.values(this.marks)) { m.userData.count = 0; m.visible = false; }
    this.lines.route.set([]); this.lines.routeHalo.set([]); this.lines.pick.set([]); this.lines.pickHalo.set([]);
    this.selected = [];
    this.#visibility();
  }

  #contactPatch(report) {
    const polygons = (report.events ?? []).filter((e) => e.class === 'allowed-contact' && e.points?.length >= 3).map((e) => e.points);
    if (!polygons.length) for (const c of report.map?.contacts ?? []) if (c.poly.length >= 3) polygons.push(c.poly.map(([s, t]) => this.frame.toPoint(s, t)));
    const pos = [];
    for (const p of polygons) for (let i = 1; i + 1 < p.length; i++) pos.push(...sub(p[0], this.origin), ...sub(p[i], this.origin), ...sub(p[i + 1], this.origin));
    if (pos.length) this.contact.geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(pos), 3));
  }

  #marks(report) {
    const lists = {}, taken = new Set(), cell = this.frame.box.radius / 22; // one symbol per class and neighbourhood
    for (const e of report.events ?? []) {
      if (!this.marks[e.class] || !e.points?.length || (e.class === 'separated' && e.code !== 'sub-tolerance-gap')) continue;
      const at = sub(mul(e.points.reduce(add, [0, 0, 0]), 1 / e.points.length), this.origin), key = `${e.class}${at.map((x) => Math.round(x / cell))}`;
      if (taken.has(key)) continue;
      taken.add(key);
      (lists[e.class] ??= []).push(...at);
    }
    for (const [cls, m] of Object.entries(this.marks)) {
      m.geometry.dispose();
      m.geometry = new THREE.BufferGeometry();
      m.geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(lists[cls] ?? []), 3));
      m.material.size = 13 * this.renderer.getPixelRatio();
      m.userData.count = lists[cls]?.length ?? 0;
    }
  }

  #labels() {
    const items = [];
    const o = this.options.overlays, f = this.frame;
    if (f && o.witnesses) this.selected.forEach((t, i) => { const q = this.triangle(t); items.push({ text: String(i + 1), at: mul(add(add(q[0], q[1]), q[2]), 1 / 3), cls: 'pick', drop: i ? 15 : -15 }); });
    if (f?.declared && o.stations) {
      const r = f.length * 0.2, mid = f.at(f.length / 2);
      items.push({ text: 'start', at: add(f.at(0).p, mul(f.at(0).normal, r)) }, { text: 'end', at: add(f.at(f.length).p, mul(f.at(f.length).normal, r)) });
      items.push({ text: 'inside', at: add(mid.p, mul(mid.across, -r)) }, { text: 'outside', at: add(mid.p, mul(mid.across, r)) });
    }
    const placed = [];
    const nodes = [];
    this.camera.updateMatrixWorld();
    for (const it of items) {
      const v = vec(it.at).project(this.camera);
      if (v.z > 1 || v.z < -1) continue;
      const w = it.text.length * 6.5 + 12, x = ((v.x + 1) / 2) * this.width, y = ((1 - v.y) / 2) * this.height + (it.drop ?? 0);
      if (x < w / 2 || x > this.width - w / 2 || y < 10 || y > this.height - 10) continue;
      if (placed.some((p) => Math.abs(p.x - x) < (p.w + w) / 2 && Math.abs(p.y - y) < 18)) continue;
      placed.push({ x, y, w });
      const n = document.createElement('span');
      n.textContent = it.text; n.className = it.cls ?? '';
      n.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      nodes.push(n);
    }
    this.labels.replaceChildren(...nodes);
  }

  #bindPicking() {
    let down = null;
    this.canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!down || e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || !this.snapshot) return;
      const box = this.canvas.getBoundingClientRect();
      const hit = this.pickAt(e.clientX - box.left, e.clientY - box.top);
      this.onPick(hit);
    });
    this.canvas.addEventListener('keydown', (e) => {
      if (e.key === '+' || e.key === '=') this.zoomBy(1.25);
      else if (e.key === '-') this.zoomBy(0.8);
      else return;
      e.preventDefault();
    });
  }

  pickAt(x, y) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / this.width) * 2 - 1, 1 - (y / this.height) * 2), this.camera);
    const sec = this.options.section.on ? this.plane : null, sign = this.options.section.flip ? 1 : -1;
    return pick(this.positions, this.indices, ray.ray.origin.toArray(), ray.ray.direction.toArray(),
      (t, p) => this.#shown(t) && (!sec || sign * dot(sub(p, sec.origin), sec.n) >= 0));
  }

  /** FNV-1a over the position buffer that is actually drawn. */
  meshHash() {
    const a = this.body.geometry.attributes.position?.array;
    if (!a) return null;
    const w = new Uint32Array(a.buffer, a.byteOffset, a.length);
    let h = 0x811c9dc5;
    for (let i = 0; i < w.length; i++) { h ^= w[i]; h = Math.imul(h, 0x01000193); }
    for (const k of this.origin) h = Math.imul(h ^ Math.round(k * 1e9), 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
  }
}
