// Three.js viewport: draws meshes, overlays and the section triangle. Renders on demand only.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { smoothNormals, creasedGeometry, uniqueEdges, boundsOf, normalize } from './geometry.js';

const FOV = 32;

// Camera directions (from target towards the eye). x right, y back, z up.
export const VIEWS = {
  iso: [-0.62, -0.95, 0.72],
  top: [0, -1e-5, 1],
  front: [0, -1, 0],
  right: [1, 0, 0],
  under: [-0.6, -0.95, -0.55],
  cutaway: [-0.1, -1, 0.42], // front, raised enough to see across a cut
};

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Pulls overlay geometry slightly towards the camera so it does not fight the surface it lies on. */
function biasDepth(material, amount) {
  material.onBeforeCompile = (shader) => {
    const nudge = `gl_Position.z -= ${amount.toFixed(6)} * gl_Position.w;`;
    shader.vertexShader = shader.vertexShader.includes('gl_Position = clip;')
      ? shader.vertexShader.replace('gl_Position = clip;', `gl_Position = clip; ${nudge}`)
      : shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n${nudge}`);
  };
  material.customProgramCacheKey = () => `bias${amount}`;
  return material;
}

function disposeTree(object) {
  object.traverse((o) => {
    o.geometry?.dispose();
    for (const m of [o.material].flat()) { m?.map?.dispose(); m?.dispose(); }
  });
}

export class Viewer {
  constructor(host, { onCameraChange, onSectionDrag } = {}) {
    this.host = host;
    this.onCameraChange = onCameraChange;
    this.onSectionDrag = onSectionDrag;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.localClippingEnabled = true;
    this.canvas = this.renderer.domElement;
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'img');
    host.append(this.canvas);
    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'view-labels';
    host.append(this.labelLayer);

    this.scene = new THREE.Scene();
    this.perspective = new THREE.PerspectiveCamera(FOV, 1, 1, 1000);
    this.orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
    for (const cam of [this.perspective, this.orthographic]) { cam.up.set(0, 0, 1); this.scene.add(cam); }
    this.camera = this.perspective;
    this.orthoHeight = 200;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a93a0, 1.5));
    this.key = new THREE.DirectionalLight(0xffffff, 1.9);
    this.scene.add(this.key, this.key.target);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = false;
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener('change', () => { this.view = 'custom'; this.onCameraChange?.(); this.requestRender(); });

    this.clipping = [];
    this.display = 'clean';
    this.part = new THREE.Group();
    this.scene.add(this.part);
    this.overlays = new Map();
    this.bounds = { center: [0, 0, 0], radius: 100 };
    this.view = 'iso';
    this.stats = { frames: 0 };

    this.makeMaterials();
    this.makeSectionHandles();
    this.applyTheme();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.applyTheme());
    new MutationObserver(() => this.applyTheme()).observe(document.documentElement, { attributeFilter: ['data-theme'] });
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  // ---- materials and theme -------------------------------------------------

  makeMaterials() {
    const surface = (side) => new THREE.MeshStandardMaterial({
      side, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
    this.frontMaterial = surface(THREE.FrontSide);
    this.backMaterial = surface(THREE.BackSide);
    this.hiddenLine = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    this.wireMaterial = biasDepth(new THREE.LineBasicMaterial(), 0.0001);
  }

  applyTheme() {
    this.scene.background = new THREE.Color(css('--view-bg'));
    this.frontMaterial.color.set(css('--part-front'));
    this.backMaterial.color.set(css('--part-back'));
    this.hiddenLine.color.set(css('--view-bg'));
    this.wireMaterial.color.set(css('--part-wire'));
    this.onTheme?.();
    this.requestRender();
  }

  setClipping(planes) {
    this.clipping = planes.map(({ point, normal }) =>
      new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(...normal), new THREE.Vector3(...point)));
    for (const m of [this.frontMaterial, this.backMaterial, this.hiddenLine, this.wireMaterial]) m.clippingPlanes = this.clipping;
    for (const { group, clip } of this.overlays.values()) if (clip) this.clipGroup(group);
    this.requestRender();
  }

  clipGroup(group) {
    group.traverse((o) => { if (o.material) o.material.clippingPlanes = this.clipping; });
  }

  // ---- part ----------------------------------------------------------------

  /** Shows a list of meshes. Reuses GPU buffers when only positions changed (same key). */
  setMeshes(meshes, key) {
    if (key && key === this.partKey && meshes.length === 1 && !meshes[0].creased) {
      const { positions, triangles } = meshes[0], { geometry } = this.surface;
      geometry.attributes.position.array.set(positions);
      smoothNormals(positions, triangles, geometry.attributes.normal.array);
      geometry.attributes.position.needsUpdate = geometry.attributes.normal.needsUpdate = true;
      geometry.computeBoundingSphere();
      if (this.wire) this.wire.geometry.computeBoundingSphere();
    } else {
      this.part.traverse((o) => o.geometry?.dispose());
      this.part.clear();
      this.surface = this.wire = null;
      for (const { positions, triangles, creased } of meshes) {
        let geometry;
        if (creased) geometry = creasedGeometry(positions, triangles);
        else {
          geometry = new THREE.BufferGeometry();
          geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
          geometry.setAttribute('normal', new THREE.BufferAttribute(smoothNormals(positions, triangles), 3));
          geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(triangles), 1));
        }
        const front = new THREE.Mesh(geometry, this.frontMaterial), back = new THREE.Mesh(geometry, this.backMaterial);
        front.userData.role = 'front'; back.userData.role = 'back';
        this.part.add(front, back);
        this.surface ??= front;

        const lines = new THREE.BufferGeometry();
        lines.setAttribute('position', creased ? new THREE.BufferAttribute(new Float32Array(positions), 3) : geometry.attributes.position);
        lines.setIndex(uniqueEdges(triangles, positions.length / 3));
        const wire = new THREE.LineSegments(lines, this.wireMaterial);
        wire.userData.role = 'wire';
        this.part.add(wire);
        this.wire ??= wire;
      }
      this.partKey = key ?? null;
    }
    this.displayed = meshes.length > 1 ? meshes.flatMap((m) => Array.from(m.positions)) : meshes[0]?.positions ?? null;
    if (meshes.length) {
      const all = meshes.map((m) => boundsOf(m.positions));
      const min = [0, 1, 2].map((k) => Math.min(...all.map((b) => b.min[k])));
      const max = [0, 1, 2].map((k) => Math.max(...all.map((b) => b.max[k])));
      this.bounds = boundsOf([...min, ...max]);
    }
    this.applyDisplay();
  }

  setDisplay(mode) { this.display = mode; this.applyDisplay(); }

  applyDisplay() {
    const wire = this.display === 'wire';
    for (const o of this.part.children) {
      if (o.userData.role === 'wire') o.visible = wire;
      if (o.userData.role === 'front') o.material = wire ? this.hiddenLine : this.frontMaterial;
      if (o.userData.role === 'back') o.visible = !wire;
    }
    this.requestRender();
  }

  /** Positions actually held by the drawn geometry (Float32, what the GPU gets). */
  displayedPositions() { return this.surface ? this.surface.geometry.attributes.position.array : new Float32Array(); }

  // ---- overlays --------------------------------------------------------------

  setOverlay(name, group, { clip = true } = {}) {
    const old = this.overlays.get(name);
    if (old) { this.scene.remove(old.group); disposeTree(old.group); this.overlays.delete(name); }
    if (group) {
      this.overlays.set(name, { group, clip });
      if (clip) this.clipGroup(group);
      this.scene.add(group);
    }
    this.syncLabels();
    this.requestRender();
  }

  /** Thick line segments. segments: flat xyz pairs. */
  lines(segments, color, { width = 2, onTop = false, dashed = false, opacity = 1, bias = 0.0006, order = 1 } = {}) {
    const geometry = new LineSegmentsGeometry();
    geometry.setPositions(segments);
    const material = biasDepth(new LineMaterial({
      color, linewidth: width, transparent: opacity < 1 || onTop, opacity, depthTest: !onTop,
      dashed, dashSize: 4, gapSize: 3,
    }), onTop ? 0 : bias);
    const object = new LineSegments2(geometry, material);
    if (dashed) object.computeLineDistances();
    object.renderOrder = onTop ? 10 + order : order;
    object.frustumCulled = false;
    return object;
  }

  polyline(points, color, { closed = false, ...options } = {}) {
    const flat = [];
    const n = closed ? points.length : points.length - 1;
    for (let i = 0; i < n; i++) flat.push(...points[i], ...points[(i + 1) % points.length]);
    return this.lines(flat, color, options);
  }

  /** Round markers with a contrasting ring, constant size on screen. */
  dots(points, color, { size = 10, onTop = false, ring = '#ffffff' } = {}) {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    g.beginPath(); g.arc(16, 16, 15, 0, 7); g.fillStyle = ring; g.fill();
    g.beginPath(); g.arc(16, 16, 10.5, 0, 7); g.fillStyle = color; g.fill();
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
    const material = biasDepth(new THREE.PointsMaterial({
      map, size: size * this.renderer.getPixelRatio(), sizeAttenuation: false, alphaTest: 0.4, transparent: onTop, depthTest: !onTop,
    }), onTop ? 0 : 0.0025);
    const object = new THREE.Points(geometry, material);
    object.renderOrder = onTop ? 20 : 3;
    object.frustumCulled = false;
    return object;
  }

  fill(positions, color, { opacity = 1, onTop = false, bias = 0.0004 } = {}) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = biasDepth(new THREE.MeshBasicMaterial({
      color, side: THREE.DoubleSide, transparent: opacity < 1 || onTop, opacity, depthWrite: opacity === 1, depthTest: !onTop,
    }), onTop ? 0 : bias);
    const object = new THREE.Mesh(geometry, material);
    object.renderOrder = onTop ? 12 : 2;
    return object;
  }

  /** Arrow with constant world size, drawn on top. */
  arrow(from, direction, len, color) {
    const d = new THREE.Vector3(...direction).normalize();
    const group = new THREE.Group(), tip = new THREE.Vector3(...from).addScaledVector(d, len);
    group.add(this.lines([...from, ...tip.clone().addScaledVector(d, -len * 0.2).toArray()], color, { width: 2.5, onTop: true }));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(len * 0.09, len * 0.24, 16),
      new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true }));
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    cone.position.copy(tip).addScaledVector(d, -len * 0.12);
    cone.renderOrder = 12;
    group.add(cone);
    return group;
  }

  /** A group may carry userData.labels = [{point, text, tone}] shown as HTML. */
  syncLabels() {
    this.labels = [];
    this.labelLayer.replaceChildren();
    for (const { group } of this.overlays.values()) {
      for (const { point, text, tone } of group.userData.labels ?? []) {
        const el = document.createElement('span');
        el.textContent = text;
        if (tone) el.dataset.tone = tone;
        this.labelLayer.append(el);
        this.labels.push({ el, point: new THREE.Vector3(...point) });
      }
    }
  }

  placeLabels() {
    const { clientWidth: w, clientHeight: h } = this.host, edge = w - (this.insetRight?.() ?? 0), v = new THREE.Vector3(), placed = [];
    for (const { el, point } of this.labels ?? []) {
      v.copy(point).project(this.camera);
      const visible = v.z > -1 && v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
      el.hidden = !visible;
      if (!visible) continue;
      el._w ??= el.offsetWidth; el._h ??= el.offsetHeight;
      let x = Math.min(((v.x + 1) / 2) * w + 10, edge - el._w - 6), y = Math.max(((1 - v.y) / 2) * h - 20, 4);
      // Push a label down until it no longer covers one placed before it.
      for (let k = 0; k < placed.length; k++) {
        const p = placed[k];
        if (x < p.x + p.w + 4 && x + el._w + 4 > p.x && y < p.y + p.h + 2 && y + el._h + 2 > p.y) { y = p.y + p.h + 3; k = -1; }
      }
      placed.push({ x, y, w: el._w, h: el._h });
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
  }

  // ---- section triangle --------------------------------------------------------

  makeSectionHandles() {
    this.section = new THREE.Group();
    this.section.visible = false;
    this.sheetGeometry = new THREE.BufferGeometry();
    this.sheetGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.sheet = new THREE.Mesh(this.sheetGeometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0.05, depthWrite: false }));
    this.sheet.renderOrder = 5;
    this.outline = new THREE.LineLoop(this.sheetGeometry, new THREE.LineBasicMaterial({ transparent: true, opacity: 0.6 }));
    this.outline.frustumCulled = false;
    this.section.add(this.sheet, this.outline);
    this.handles = ['A', 'B', 'C', 'move'].map((name) => {
      const mesh = new THREE.Mesh(name === 'move' ? new THREE.OctahedronGeometry(1.25) : new THREE.SphereGeometry(1, 20, 14),
        new THREE.MeshBasicMaterial({ depthTest: false, transparent: true }));
      mesh.name = name; mesh.renderOrder = 30;
      this.section.add(mesh);
      return mesh;
    });
    this.scene.add(this.section);

    const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), hit = new THREE.Vector3(), plane = new THREE.Plane();
    const aim = (e) => {
      const r = this.canvas.getBoundingClientRect();
      mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
      ray.setFromCamera(mouse, this.camera);
    };
    let active = null, grab = null;
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.section.visible || e.button !== 0) return;
      aim(e);
      active = ray.intersectObjects(this.handles, false)[0]?.object ?? null;
      if (!active) return;
      e.stopImmediatePropagation();
      this.canvas.setPointerCapture(e.pointerId);
      grab = { start: active.position.clone(), points: this.sectionPoints.map((p) => [...p]) };
      const facing = this.camera.getWorldDirection(new THREE.Vector3());
      if (active.name === 'move') {
        // Slide along the plane normal: use the plane through that line which best faces the viewer.
        const n = new THREE.Vector3(...this.sectionNormal);
        const face = facing.clone().addScaledVector(n, -facing.dot(n));
        grab.axis = n;
        plane.setFromNormalAndCoplanarPoint(face.lengthSq() > 1e-4 ? face.normalize() : facing, active.position);
      } else plane.setFromNormalAndCoplanarPoint(facing, active.position);
    }, { capture: true });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.section.visible) return;
      aim(e);
      if (!active) {
        this.canvas.style.cursor = e.buttons === 0 && ray.intersectObjects(this.handles, false).length ? 'grab' : '';
        return;
      }
      if (!ray.ray.intersectPlane(plane, hit)) return;
      const delta = hit.clone().sub(grab.start);
      if (active.name === 'move') {
        const d = delta.dot(grab.axis);
        this.onSectionDrag?.(grab.points.map((p) => p.map((x, k) => x + grab.axis.getComponent(k) * d)));
      } else {
        const next = grab.points.map((p) => [...p]);
        next['ABC'.indexOf(active.name)] = hit.toArray();
        this.onSectionDrag?.(next);
      }
    });
    const release = () => { active = null; };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
  }

  setSection(points, normal, visible) {
    this.sectionPoints = points;
    this.sectionNormal = normal;
    this.section.visible = visible;
    if (points) {
      this.sheetGeometry.attributes.position.array.set(points.flat());
      this.sheetGeometry.attributes.position.needsUpdate = true;
      this.sheetGeometry.computeBoundingSphere();
      points.forEach((p, i) => this.handles[i].position.set(...p));
      this.handles[3].position.set(...[0, 1, 2].map((k) => (points[0][k] + points[1][k] + points[2][k]) / 3));
      const color = css('--ov-section');
      this.sheet.material.color.set(color);
      this.outline.material.color.set(color);
      for (const h of this.handles) h.material.color.set(color);
    }
    this.requestRender();
  }

  // ---- camera ----------------------------------------------------------------------

  setProjection(kind) {
    const next = kind === 'orthographic' ? this.orthographic : this.perspective;
    if (next === this.camera) return;
    const target = this.controls.target, dir = this.camera.position.clone().sub(target), tan = Math.tan((FOV * Math.PI) / 360);
    if (next === this.orthographic) {
      this.orthoHeight = 2 * dir.length() * tan;
      this.orthographic.zoom = 1;
      this.orthographic.position.copy(this.camera.position);
    } else {
      const height = this.orthoHeight / this.orthographic.zoom;
      this.perspective.position.copy(target).addScaledVector(dir.normalize(), height / (2 * tan));
    }
    this.camera = next;
    this.controls.object = next;
    const { view } = this;
    this.resize();
    this.controls.update();
    this.view = view;
    this.onCameraChange?.();
  }

  get projection() { return this.camera === this.orthographic ? 'orthographic' : 'perspective'; }

  /** Fits the camera to a point cloud (the whole part by default), looking from the named or current direction. */
  frame(view = null, points = this.displayed ?? []) {
    const target = this.controls.target;
    const dir = view ? new THREE.Vector3(...VIEWS[view]) : this.camera.position.clone().sub(target);
    if (dir.lengthSq() < 1e-12) dir.set(...VIEWS.iso);
    dir.normalize();
    // Leave the space under the overlay menu and the guide free, by shifting the picture and not the target.
    const width = Math.max(1, this.host.clientWidth), height = Math.max(1, this.host.clientHeight);
    const inset = this.insetRight?.() ?? 0, below = this.insetBottom?.() ?? 0;
    this.shift = [inset / 2, below / 2];
    const basis = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), new THREE.Vector3(0, 0, 1));
    const right = new THREE.Vector3().setFromMatrixColumn(basis, 0), up = new THREE.Vector3().setFromMatrixColumn(basis, 1);
    const tan = Math.tan((FOV * Math.PI) / 360), fx = (width - inset) / height, fy = (height - below) / height, p = new THREE.Vector3();
    const { center } = points.length ? boundsOf(points) : this.bounds;
    target.set(...center);
    let distance = 1;
    for (let i = 0; i < points.length; i += 3) {
      p.set(points[i], points[i + 1], points[i + 2]).sub(target);
      distance = Math.max(distance, p.dot(dir) + Math.max(Math.abs(p.dot(right)) / (tan * fx), Math.abs(p.dot(up)) / (tan * fy)));
    }
    distance *= 1.1;
    this.camera.position.copy(target).addScaledVector(dir, distance);
    this.orthoHeight = 2 * distance * tan;
    this.orthographic.zoom = 1;
    this.resize();
    this.controls.update();
    this.view = view ?? this.view;
    this.onCameraChange?.();
    this.requestRender();
  }

  cameraState() {
    return { projection: this.projection, view: this.view, position: this.camera.position.toArray(), target: this.controls.target.toArray(), zoom: this.camera.zoom };
  }

  resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.perspective.aspect = w / h;
    const half = this.orthoHeight / 2;
    Object.assign(this.orthographic, { left: -half * (w / h), right: half * (w / h), top: half, bottom: -half });
    for (const cam of [this.perspective, this.orthographic]) {
      if (this.shift?.some(Boolean)) cam.setViewOffset(w, h, ...this.shift, w, h); else cam.clearViewOffset();
      cam.updateProjectionMatrix();
    }
    this.requestRender();
  }

  // ---- drawing -----------------------------------------------------------------------

  requestRender() {
    this.pending ??= requestAnimationFrame(() => { this.pending = null; this.render(); });
  }

  /** Draws now. Returns the start time, for drawn(). */
  render() {
    if (this.pending) { cancelAnimationFrame(this.pending); this.pending = null; }
    const start = performance.now(), { camera } = this;
    const offset = camera.position.clone().sub(new THREE.Vector3(...this.bounds.center));
    const facing = camera.getWorldDirection(new THREE.Vector3()), depth = -offset.dot(facing), r = this.bounds.radius * 1.7;
    camera.near = camera.isPerspectiveCamera ? Math.max(depth - r, r / 150) : depth - r;
    camera.far = Math.max(depth + r, camera.near + r);
    camera.updateProjectionMatrix();

    // Key light rides with the camera, above and to the left, so shading reads the same from every side.
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    this.key.target.position.copy(this.controls.target);
    this.key.position.copy(this.controls.target).addScaledVector(facing, -1).addScaledVector(up, 0.75).addScaledVector(right, -0.6);

    if (this.section.visible) {
      for (const h of this.handles) {
        const perPixel = camera.isPerspectiveCamera
          ? (2 * camera.position.distanceTo(h.position) * Math.tan((FOV * Math.PI) / 360)) / this.host.clientHeight
          : this.orthoHeight / camera.zoom / this.host.clientHeight;
        h.scale.setScalar(perPixel * 7);
      }
    }
    this.renderer.render(this.scene, camera);
    this.stats.frames++;
    this.placeLabels();
    return start;
  }

  /**
   * Resolves with the milliseconds from `start` until the GPU reports the last draw finished.
   * Polls a fence: gl.finish() returns early in Chrome and readPixels() logs a driver warning.
   */
  async drawn(start, timeoutMs = 2000) {
    const gl = this.renderer.getContext(), fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!fence) return null;
    const { port1, port2 } = new MessageChannel(), turn = () => new Promise((resolve) => { port1.onmessage = resolve; port2.postMessage(0); });
    let done = false;
    while (!done && performance.now() - start < timeoutMs) {
      await turn();
      done = [gl.ALREADY_SIGNALED, gl.CONDITION_SATISFIED].includes(gl.clientWaitSync(fence, 0, 0));
    }
    const elapsed = performance.now() - start;
    gl.deleteSync(fence);
    port1.close();
    return done ? elapsed : null;
  }

  rendererName() {
    const gl = this.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  }

  static normal(points) {
    const [a, b, c] = points.map((p) => new THREE.Vector3(...p));
    return normalize(b.sub(a).cross(c.sub(a)).toArray());
  }
}
