// The 3D view: scene, cameras, lights and everything drawn in it. Renders only when asked.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { createLeafMaterial, detailTexture, flatDetail, LOOKS } from './leafMaterial.js';

const FOV = 24;
const COMPARE_SCALE = 1.22; // each pane shows a little more than half of the full view
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

export const VIEWS = {
  perspective: { ortho: false, dir: [-0.24, -0.9, 1.15] },
  top: { ortho: true, dir: [0, -1e-4, 1] },
  side: { ortho: true, dir: [0, -1, 0] },
  front: { ortho: true, dir: [1, 0, 0] },
};

function sheetTexture() {
  // A sheet of mounting paper with a ruled border, drawn locally.
  const c = document.createElement('canvas');
  const px = 10, w = 210, h = 130; // 10 px per mm
  c.width = w * px; c.height = h * px;
  const g = c.getContext('2d');
  g.fillStyle = '#f6f5ee'; g.fillRect(0, 0, c.width, c.height);
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    g.strokeStyle = `rgba(${rnd() > 0.5 ? '120,115,90' : '255,255,250'},${0.03 + rnd() * 0.07})`;
    const x = rnd() * c.width, y = rnd() * c.height, a = rnd() * 6.3, l = 8 + rnd() * 30;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  g.strokeStyle = '#b9bcae'; g.lineWidth = 3; g.strokeRect(45, 45, c.width - 90, c.height - 90);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return { texture: t, width: w, height: h };
}

export class Viewport {
  stats = { renders: 0, geometriesCreated: 0, geometriesDisposed: 0, texturesDisposed: 0, lastDrawMs: 0 };
  static direction(name) { return V(VIEWS[name].dir).normalize(); }
  mesh = null;           // core mesh currently shown
  surface = 'geometry';  // base | geometry | detail
  comparing = false;
  paneList = [];
  #listeners = [];
  #frame = 0;
  #detail = null;
  #flat = flatDetail();

  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x000000, 0);
    r.localClippingEnabled = true;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;
    this.canvas = r.domElement;
    container.prepend(this.canvas);

    this.scene = new THREE.Scene();
    this.perspective = new THREE.PerspectiveCamera(FOV, 1, 5, 3000);
    this.ortho = new THREE.OrthographicCamera(-50, 50, 50, -50, -2000, 4000);
    for (const c of [this.perspective, this.ortho]) c.up.set(0, 0, 1);
    this.camera = this.perspective;
    this.orthoHeight = 100;
    this.#addLights();
    this.#addSheet();

    this.material = createLeafMaterial();
    this.compareMaterial = createLeafMaterial();
    this.compareMaterial.userData.uniforms.uVeinColor.value = 0;
    this.leaf = null; this.compareLeaf = null; this.wire = null; this.compareWire = null;
    this.wireMaterial = new THREE.MeshBasicMaterial({ wireframe: true, color: 0x1f3a2c, transparent: true, opacity: 0.36 });
    this.#addSectionObjects();
    this.#addBrushObjects();
    this.rejected = null;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = false;
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 15; this.controls.maxDistance = 1500;
    this.controls.minZoom = 0.2; this.controls.maxZoom = 60;
    this.controls.addEventListener('change', () => { this.viewName = null; this.framed = false; this.requestRender(); });
    this.setPainting(false);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.onContextLost?.(true); });
    this.canvas.addEventListener('webglcontextrestored', () => { this.onContextLost?.(false); this.requestRender(); });
    this.resize();
  }

  // ---- scene -------------------------------------------------------------

  #addLights() {
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xb9c2a8, 1.5);
    this.hemi.position.set(0, 0, 1);
    this.key = new THREE.DirectionalLight(0xfff6e6, 2.6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    Object.assign(this.key.shadow.camera, { left: -100, right: 100, top: 80, bottom: -80, near: 1, far: 700 });
    this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.35; this.key.shadow.radius = 5;
    this.under = new THREE.DirectionalLight(0xdfe8ff, 0.55);
    this.under.position.set(40, 60, -200);
    this.scene.add(this.hemi, this.key, this.key.target, this.under);
    this.setLight({ grazing: false, azimuth: 125 });
  }

  setLight({ grazing, azimuth }) {
    const el = THREE.MathUtils.degToRad(grazing ? 11 : 60), az = THREE.MathUtils.degToRad(azimuth);
    this.key.target.position.set(48, 0, 0);
    this.key.position.set(48 + 300 * Math.cos(el) * Math.cos(az), 300 * Math.cos(el) * Math.sin(az), 300 * Math.sin(el));
    this.key.intensity = grazing ? 5.2 : 3.1;
    this.hemi.intensity = grazing ? 0.6 : 1.25;
    this.key.shadow.intensity = grazing ? 0.6 : 0.85;
    this.requestRender();
  }

  #addSheet() {
    const { texture, width, height } = sheetTexture();
    // Unlit, so the paper keeps its printed colour; a separate plane catches the shadow.
    const plane = new THREE.PlaneGeometry(width, height);
    this.sheet = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: texture }));
    this.shade = new THREE.Mesh(plane, new THREE.ShadowMaterial({ color: 0x26331f, opacity: 0.24 }));
    this.shade.receiveShadow = true;
    this.shade.position.z = 0.05;
    this.shade.renderOrder = 1;
    this.sheet.add(this.shade);
    this.scene.add(this.sheet);
  }

  #lines(color, width, options = {}) {
    const m = new LineMaterial({ color, linewidth: width, worldUnits: false, ...options });
    const line = new LineSegments2(new LineSegmentsGeometry(), m);
    line.visible = false; line.frustumCulled = false;
    this.scene.add(line);
    return line;
  }

  #setLine(line, polylines) {
    const out = [];
    for (const p of polylines) for (let i = 0; i + 5 < p.length; i += 3) out.push(p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5]);
    line.geometry.dispose();
    line.geometry = new LineSegmentsGeometry();
    line.visible = out.length > 0;
    if (out.length) line.geometry.setPositions(out);
  }

  #addSectionObjects() {
    this.sectionPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
    // Drawn slightly in front of the surface it lies on.
    this.sectionLine = this.#lines(0x9c2b1f, 3.2, { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -900 });
    this.sectionLine.renderOrder = 5;
    this.sectionGroup = new THREE.Group();
    const w = 78, h = 44;
    this.sectionQuad = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0x9c2b1f, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
    const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-w / 2, -h / 2, 0], [w / 2, -h / 2, 0], [w / 2, h / 2, 0], [-w / 2, h / 2, 0]].map(V)), new THREE.LineBasicMaterial({ color: 0x9c2b1f, transparent: true, opacity: 0.65 }));
    this.sectionGroup.add(this.sectionQuad, edge);
    this.sectionHandleLocal = new THREE.Vector3(0, h / 2, 0);
    this.sectionGroup.visible = false;
    this.scene.add(this.sectionGroup);
  }

  #addBrushObjects() {
    const ring = Array.from({ length: 64 }, (_, i) => new THREE.Vector3(Math.cos((i / 64) * 2 * Math.PI), Math.sin((i / 64) * 2 * Math.PI), 0));
    const geometry = new THREE.BufferGeometry().setFromPoints(ring);
    const mk = (color, scale) => { const l = new THREE.LineLoop(geometry, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true })); l.scale.setScalar(scale); l.renderOrder = 20; return l; };
    this.cursor = new THREE.Group();
    this.cursor.add(mk(0x1f1a10, 1.0), mk(0xffffff, 0.965), mk(0xffffff, 0.5));
    this.cursor.children[2].material.opacity = 0.55;
    this.cursor.visible = false;
    this.scene.add(this.cursor);
    this.trail = this.#lines(0xffffff, 3, { depthTest: false });
    this.trail.renderOrder = 19;
  }

  // ---- leaf --------------------------------------------------------------

  /** Show a core mesh. `veinHeights` tints raised veins in the natural look. */
  setMesh(mesh) {
    this.mesh = mesh;
    this.#syncGeometry();
    this.#placeSheet();
    this.requestRender();
  }

  #placeSheet() {
    const b = this.leaf.geometry.boundingBox;
    let low = b.min.z;
    if (this.compareLeaf) low = Math.min(low, this.compareLeaf.geometry.boundingBox.min.z);
    this.sheet.position.set((b.min.x + b.max.x) / 2 + 5, (b.min.y + b.max.y) / 2, low - 1);
    const span = Math.max(b.max.x - b.min.x, (b.max.y - b.min.y) * 1.3) / 125;
    this.sheet.scale.setScalar(1);
    const cam = this.key.shadow.camera, half = 100 * Math.max(1, span);
    if (cam.right !== half) { Object.assign(cam, { left: -half, right: half, top: half * 0.9, bottom: -half * 0.9 }); cam.updateProjectionMatrix(); }
  }

  #newGeometry(mesh) {
    const n = mesh.positions.length / 3;
    const g = new THREE.BufferGeometry();
    const attr = (name, size, dynamic) => {
      const a = new THREE.BufferAttribute(new Float32Array(n * size), size);
      if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    attr('position', 3, true); attr('normal', 3, true); attr('aVein', 1, true); attr('aMark', 2, true);
    const address = attr('aAddress', 2, false), uv = attr('uv', 2, false);
    address.array.set(mesh.addresses);
    for (let i = 0; i < n; i++) {
      uv.array[2 * i] = mesh.addresses[2 * i];
      uv.array[2 * i + 1] = mesh.addresses[2 * i + 1] * 0.5 + 0.5;
    }
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(mesh.indices), 1));
    g.userData.topologyId = mesh.topologyId;
    this.stats.geometriesCreated++;
    return g;
  }

  #dispose(object) {
    if (!object) return;
    this.scene.remove(object);
    object.geometry.dispose();
    this.stats.geometriesDisposed++;
  }

  #fill(geometry, positions, normals) {
    geometry.attributes.position.array.set(positions);
    geometry.attributes.normal.array.set(normals);
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.normal.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }

  #syncGeometry() {
    const { mesh } = this;
    if (!mesh) return;
    const make = (material) => {
      const m = new THREE.Mesh(this.#newGeometry(mesh), material);
      m.castShadow = true; m.receiveShadow = true;
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    };
    const stale = (o) => !o || o.geometry.userData.topologyId !== mesh.topologyId || o.geometry.attributes.position.count !== mesh.positions.length / 3;
    if (stale(this.leaf)) { this.#dispose(this.leaf); this.leaf = make(this.material); this.#wireFor('wire', this.leaf); }
    const base = this.surface === 'base';
    this.#fill(this.leaf.geometry, base ? mesh.basePositions : mesh.positions, base ? mesh.baseNormals : mesh.normals);
    if (this.comparing) {
      if (stale(this.compareLeaf)) { this.#dispose(this.compareLeaf); this.compareLeaf = make(this.compareMaterial); this.#wireFor('compareWire', this.compareLeaf); }
      this.#fill(this.compareLeaf.geometry, mesh.basePositions, mesh.baseNormals);
    } else if (this.compareLeaf) {
      this.#dispose(this.compareLeaf); this.compareLeaf = null;
      this.scene.remove(this.compareWire); this.compareWire = null;
    }
  }

  #wireFor(key, leaf) {
    if (this[key]) this.scene.remove(this[key]);
    this[key] = new THREE.Mesh(leaf.geometry, this.wireMaterial); // shares geometry; disposed with the leaf
    this[key].frustumCulled = false;
    this.scene.add(this[key]);
  }

  /** Per-vertex tints: vein pigment, selected branch, undersampled areas. */
  setTints({ vein, mark }) {
    if (!this.leaf) return;
    const a = this.leaf.geometry.attributes;
    if (vein) { a.aVein.array.set(vein); a.aVein.needsUpdate = true; }
    if (mark) { a.aMark.array.set(mark); a.aMark.needsUpdate = true; }
    this.requestRender();
  }

  setMarkVisibility({ under, selected }) {
    const u = this.material.userData.uniforms, smooth = this.surface === 'base';
    u.uVeinColor.value = smooth ? 0 : 1; // the smooth form carries no trace of the patterns
    u.uShowUnder.value = under ? 1 : 0; u.uShowSelected.value = selected && !smooth ? 1 : 0;
    this.requestRender();
  }

  setSurface(surface) {
    if (surface === this.surface) return;
    this.surface = surface;
    this.#syncGeometry();
    this.#applyDetail();
    this.requestRender();
  }

  setLook(look) {
    this.look = look;
    for (const m of [this.material, this.compareMaterial]) m.userData.uniforms.uLook.value = LOOKS[look];
    const flat = look === 'wire';
    for (const m of [this.material, this.compareMaterial]) {
      m.polygonOffset = flat; m.polygonOffsetFactor = flat ? 1 : 0; m.polygonOffsetUnits = flat ? 1 : 0;
      m.roughness = look === 'blue' ? 0.92 : 0.56;
    }
    this.requestRender();
  }

  setComparing(on) {
    this.comparing = on;
    this.#syncGeometry();
    this.requestRender();
  }

  /** `bake` is the core's baked shading heights, or null. */
  setDetail(bake) {
    if (this.#detail) { this.#detail.dispose(); this.stats.texturesDisposed++; }
    this.#detail = bake ? detailTexture(bake) : null;
    this.#applyDetail();
    this.requestRender();
  }

  #applyDetail() { this.material.bumpMap = this.surface === 'detail' && this.#detail ? this.#detail : this.#flat; }

  /** Actual contents of the position attribute that is uploaded to the GPU. */
  displayedPositions() { return this.leaf ? this.leaf.geometry.attributes.position.array : null; }

  // ---- overlays in the scene ---------------------------------------------

  /** Show folded or crossing triangles of a rejected mesh. */
  setRejected(mesh, triangles) {
    if (this.rejected) { for (const o of this.rejected.children) o.material.dispose(); this.rejected.children[0].geometry.dispose(); this.scene.remove(this.rejected); this.rejected = null; }
    if (mesh && triangles?.length) {
      const pos = new Float32Array(triangles.length * 9);
      triangles.forEach((t, n) => { for (let c = 0; c < 3; c++) { const k = mesh.indices[3 * t + c] * 3; for (let d = 0; d < 3; d++) pos[n * 9 + c * 3 + d] = mesh.positions[k + d]; } });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.computeBoundingSphere();
      const solid = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xc4261a, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      const ghost = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xc4261a, side: THREE.DoubleSide, transparent: true, opacity: 0.3, depthTest: false, depthWrite: false }));
      this.rejected = new THREE.Group();
      this.rejected.add(solid, ghost);
      this.rejected.renderOrder = 8;
      this.scene.add(this.rejected);
    }
    this.requestRender();
  }

  setRejectedVisible(on) { if (this.rejected) this.rejected.visible = on; this.requestRender(); }

  /** plane: {origin:[x,y,z], normal:[x,y,z], up:[x,y,z]} or null */
  setSection(plane, { polylines = [], cutAway = false } = {}) {
    const on = !!plane;
    this.sectionGroup.visible = on;
    this.sectionOn = on;
    if (on) {
      const n = V(plane.normal), o = V(plane.origin), up = V(plane.up);
      this.sectionPlane.setFromNormalAndCoplanarPoint(n, o);
      const x = new THREE.Vector3().crossVectors(up, n).normalize();
      this.sectionGroup.matrixAutoUpdate = false;
      this.sectionGroup.matrix.makeBasis(x, up, n).setPosition(o);
      this.sectionGroup.matrixWorldNeedsUpdate = true;
      this.sectionNormal = n; this.sectionOrigin = o;
      this.sectionHandle = o.clone().addScaledVector(up, this.sectionHandleLocal.y);
    }
    this.#setLine(this.sectionLine, polylines);
    const clip = on && cutAway ? [this.sectionPlane] : [];
    for (const m of [this.material, this.wireMaterial]) { if ((m.clippingPlanes?.length ?? 0) !== clip.length) m.needsUpdate = true; m.clippingPlanes = clip; m.clipShadows = true; }
    this.clipping = clip.length > 0;
    this.requestRender();
  }

  setCursor(position, normal, radius) {
    this.cursor.visible = !!position;
    if (position) {
      this.cursor.position.copy(V(position)).addScaledVector(V(normal), 0.15);
      this.cursor.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), V(normal).normalize());
      this.cursor.scale.setScalar(radius);
    }
    this.requestRender();
  }

  setTrail(points, recessed) {
    this.trail.material.color.set(recessed ? 0x2a4a7a : 0xffffff);
    this.#setLine(this.trail, points ? [points] : []);
    this.requestRender();
  }

  // ---- camera ------------------------------------------------------------

  setPainting(on) {
    const M = THREE.MOUSE;
    this.painting = on;
    this.controls.mouseButtons = on ? { LEFT: null, MIDDLE: M.ROTATE, RIGHT: M.ROTATE } : { LEFT: M.ROTATE, MIDDLE: M.PAN, RIGHT: M.PAN };
    this.controls.touches = on ? { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE } : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  }

  /** While painting, a held modifier hands the left button back to the camera. */
  setLeftOrbits(on) { this.controls.mouseButtons.LEFT = on || !this.painting ? THREE.MOUSE.ROTATE : null; }

  setHold(on) { this.hold = on; this.controls.enabled = !on; }

  size() { return { width: this.container.clientWidth || 1, height: this.container.clientHeight || 1 }; }

  resize() {
    const { width, height } = this.size();
    this.renderer.setSize(width, height, false);
    // A leaf that was fitted to the view stays fitted; a view the user chose is left alone.
    if (this.framed && this.fittedTo !== `${width}x${height}`) this.fit();
    this.requestRender();
  }

  panes() {
    const { width, height } = this.size();
    if (!this.comparing) return [{ x: 0, y: 0, width, height, scale: 1, kind: 'leaf' }];
    if (width / height > 2.1) {
      const w = width / 2;
      return [{ x: 0, y: 0, width: w, height, scale: COMPARE_SCALE, kind: 'leaf' }, { x: w, y: 0, width: w, height, scale: COMPARE_SCALE, kind: 'smooth' }];
    }
    const h = height / 2;
    return [{ x: 0, y: 0, width, height: h, scale: COMPARE_SCALE, kind: 'leaf' }, { x: 0, y: h, width, height: h, scale: COMPARE_SCALE, kind: 'smooth' }];
  }

  /** Point the camera's projection at a pane. Both panes share position, angle and scale. */
  #project(pane) {
    const { height } = this.size();
    const share = (pane.height / height) * pane.scale;
    const aspect = pane.width / pane.height;
    if (this.camera === this.perspective) {
      this.perspective.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * share));
      this.perspective.aspect = aspect;
    } else {
      const h = (this.orthoHeight / 2) * share;
      Object.assign(this.ortho, { left: -h * aspect, right: h * aspect, top: h, bottom: -h });
    }
    this.camera.updateProjectionMatrix();
  }

  /** Move to a named view and frame the leaf. Does nothing while the camera is held. */
  setView(name, { frame = true } = {}) {
    if (this.hold) return false;
    const view = VIEWS[name];
    const back = V(view.dir).normalize();
    this.camera = view.ortho ? this.ortho : this.perspective;
    this.controls.object = this.camera;
    if (frame) this.frame(back);
    this.viewName = name;
    return true;
  }

  fit() {
    if (this.hold) return;
    const name = this.viewName;
    this.frame(new THREE.Vector3().subVectors(this.camera.position, this.controls.target).normalize());
    this.viewName = name;
  }

  /** Frame `points` (default: the leaf) looking along -back. */
  frame(back, points = this.displayedPositions(), margin = 1.13) {
    if (!points || this.hold) return;
    const pane = this.panes()[0], { width, height } = this.size(), whole = points === this.displayedPositions();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, 1), back).normalize();
    const up = new THREE.Vector3().crossVectors(back, right);
    const tanV = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * (pane.height / height) * pane.scale / margin;
    const tanH = tanV * (pane.width / pane.height);
    const stride = 3 * Math.max(1, Math.floor(points.length / 3 / 6000));
    const p = new THREE.Vector3(), target = new THREE.Vector3();
    const box = new THREE.Box3();
    for (let i = 0; i < points.length; i += stride) box.expandByPoint(p.set(points[i], points[i + 1], points[i + 2]));
    box.getCenter(target);
    let distance = 100;
    if (this.camera === this.perspective) {
      for (let pass = 0; pass < 5; pass++) {
        distance = 1;
        for (let i = 0; i < points.length; i += stride) {
          p.set(points[i], points[i + 1], points[i + 2]).sub(target);
          distance = Math.max(distance, p.dot(back) + Math.max(Math.abs(p.dot(right)) / tanH, Math.abs(p.dot(up)) / tanV));
        }
        let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
        for (let i = 0; i < points.length; i += stride) {
          p.set(points[i], points[i + 1], points[i + 2]).sub(target);
          const d = distance - p.dot(back), x = p.dot(right) / d, y = p.dot(up) / d;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        target.addScaledVector(right, ((x0 + x1) / 2) * distance).addScaledVector(up, ((y0 + y1) / 2) * distance);
      }
    } else {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < points.length; i += stride) {
        p.set(points[i], points[i + 1], points[i + 2]).sub(target);
        const x = p.dot(right), y = p.dot(up);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      target.addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2);
      const share = (pane.height / height) * pane.scale;
      this.orthoHeight = Math.max((x1 - x0) / (pane.width / pane.height), y1 - y0, 1) * margin / share;
      this.ortho.zoom = 1;
      distance = 400;
    }
    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(back, distance);
    this.controls.update();
    this.framed = whole; this.fittedTo = `${width}x${height}`;
    this.requestRender();
  }

  /** Keyboard camera: turn by degrees or zoom by a factor. */
  nudge({ azimuth = 0, tilt = 0, zoom = 1 }) {
    if (this.hold) return;
    const offset = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const q = new THREE.Quaternion().setFromUnitVectors(this.camera.up, new THREE.Vector3(0, 1, 0));
    const s = new THREE.Spherical().setFromVector3(offset.applyQuaternion(q));
    s.theta += THREE.MathUtils.degToRad(azimuth);
    s.phi = Math.min(Math.PI - 1e-3, Math.max(1e-3, s.phi + THREE.MathUtils.degToRad(tilt)));
    if (this.camera === this.perspective) s.radius = Math.min(1500, Math.max(15, s.radius / zoom));
    else { this.ortho.zoom = Math.min(60, Math.max(0.2, this.ortho.zoom * zoom)); }
    offset.setFromSpherical(s).applyQuaternion(q.invert());
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
    this.viewName = azimuth || tilt ? null : this.viewName;
    this.framed = false;
    this.requestRender();
  }

  // ---- screen <-> leaf ---------------------------------------------------

  /** World point to CSS pixels in a pane. */
  toScreen(point, pane = this.panes()[0]) {
    this.#project(pane);
    this.camera.updateMatrixWorld();
    const p = V(point).project(this.camera);
    return { x: pane.x + ((p.x + 1) / 2) * pane.width, y: pane.y + ((1 - p.y) / 2) * pane.height, visible: p.z < 1 && p.z > -1 };
  }

  /** Is this point on the part hidden by the section? */
  cutOff(point) { return !!this.clipping && this.sectionPlane.distanceToPoint(V(point)) < -0.05; }

  /** Is a surface normal turned towards the viewer at this point? */
  facing(point, normal) {
    const view = this.camera === this.perspective ? new THREE.Vector3().subVectors(this.camera.position, V(point)) : new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    return view.normalize().dot(V(normal));
  }

  /** Millimetres to CSS pixels at the centre of the view. */
  pixelsPerMm() {
    const pane = this.panes()[0], { height } = this.size();
    const share = (pane.height / height) * pane.scale;
    if (this.camera === this.perspective) {
      const d = this.camera.position.distanceTo(this.controls.target);
      return pane.height / (2 * d * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * share);
    }
    return (pane.height * this.ortho.zoom) / (this.orthoHeight * share);
  }

  /** @returns {{triangle:number, weights:number[], point:number[], normal:number[]}|null} */
  pick(clientX, clientY) {
    if (!this.leaf) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    const pane = this.panes()[0];
    if (x < pane.x || y < pane.y || x > pane.x + pane.width || y > pane.y + pane.height) return null;
    this.#project(pane);
    this.camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - pane.x) / pane.width) * 2 - 1, 1 - ((y - pane.y) / pane.height) * 2), this.camera);
    const hits = ray.intersectObject(this.leaf, false);
    const hit = hits.find((h) => !this.clipping || this.sectionPlane.distanceToPoint(h.point) >= 0);
    if (!hit) return null;
    const pos = this.leaf.geometry.attributes.position;
    const [a, b, c] = [hit.face.a, hit.face.b, hit.face.c].map((i) => new THREE.Vector3().fromBufferAttribute(pos, i));
    const w = THREE.Triangle.getBarycoord(hit.point, a, b, c, new THREE.Vector3());
    if (!w) return null;
    return { triangle: hit.faceIndex, weights: [w.x, w.y, w.z], point: hit.point.toArray(), normal: hit.face.normal.toArray() };
  }

  /** Pointer within reach of the section plane's handle? */
  overSectionHandle(clientX, clientY) {
    if (!this.sectionOn) return false;
    const rect = this.canvas.getBoundingClientRect(), s = this.toScreen(this.sectionHandle.toArray());
    return Math.hypot(clientX - rect.left - s.x, clientY - rect.top - s.y) < 18;
  }

  /** Millimetres along the section normal for a pointer movement. */
  sectionDrag(dx, dy) {
    const a = this.toScreen(this.sectionHandle.toArray());
    const b = this.toScreen(this.sectionHandle.clone().add(this.sectionNormal).toArray());
    const x = b.x - a.x, y = b.y - a.y, l2 = x * x + y * y;
    return l2 < 0.05 ? 0 : (dx * x + dy * y) / l2;
  }

  // ---- drawing -----------------------------------------------------------

  onRender(fn) { this.#listeners.push(fn); }

  requestRender() {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(() => { this.#frame = 0; this.render(); });
  }

  render() {
    const t0 = performance.now(), r = this.renderer, { height } = this.size();
    const panes = this.panes();
    r.info.reset();
    r.setScissorTest(false);
    r.clear();
    r.setScissorTest(true);
    r.autoClear = false;
    const wire = this.look === 'wire';
    // Paper would hide a leaf seen from below or edge-on.
    this.sheet.visible = this.camera.position.z > this.sheet.position.z && this.viewName !== 'side' && this.viewName !== 'front';
    for (const pane of panes) {
      const smooth = pane.kind === 'smooth';
      if (this.leaf) this.leaf.visible = !smooth;
      if (this.wire) this.wire.visible = !smooth && wire;
      if (this.compareLeaf) this.compareLeaf.visible = smooth;
      if (this.compareWire) this.compareWire.visible = smooth && wire;
      const extras = [this.sectionGroup, this.sectionLine, this.cursor, this.trail, this.rejected].filter(Boolean);
      const shown = extras.map((o) => o.visible);
      if (smooth) extras.forEach((o) => { o.visible = false; });
      this.#project(pane);
      const y = height - pane.y - pane.height;
      r.setViewport(pane.x, y, pane.width, pane.height);
      r.setScissor(pane.x, y, pane.width, pane.height);
      r.clear();
      r.render(this.scene, this.camera);
      if (smooth) extras.forEach((o, i) => { o.visible = shown[i]; });
    }
    this.#project(panes[0]);
    this.stats.renders++;
    this.stats.lastDrawMs = performance.now() - t0;
    for (const fn of this.#listeners) fn();
  }

  gpuMemory() { return { ...this.renderer.info.memory }; }
}
