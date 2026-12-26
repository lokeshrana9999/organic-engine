// One canvas, two scissored views, one shared camera. Draws only when something changed.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { SampleView } from './sample-view.js';

const FOV = 28;
const DIRECTIONS = {
  perspective: [0.52, -0.78, 0.5],
  top: [0, -1e-5, 1],
  front: [0, -1, 0],
  side: [1, 0, 0],
};

export class Viewport {
  #frame = 0;
  #lastPerspective = null;

  constructor(host, { onSectionDrag, onCamera, onDrawn }) {
    this.host = host;
    this.onSectionDrag = onSectionDrag;
    this.onCamera = onCamera;
    this.onDrawn = onDrawn;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.localClippingEnabled = true;
    this.renderer.autoClear = false;
    this.canvas = this.renderer.domElement;
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('aria-label', '3D view of the samples. Arrow keys orbit, plus and minus zoom, F fits the view.');
    this.canvas.setAttribute('role', 'application');
    host.prepend(this.canvas);

    this.views = { A: new SampleView(), B: new SampleView() };
    this.layout = 'both';
    this.perspective = new THREE.PerspectiveCamera(FOV, 1, 5, 4000);
    this.orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 4000);
    for (const camera of [this.perspective, this.orthographic]) camera.up.set(0, 0, 1);
    this.camera = this.perspective;
    this.viewName = 'perspective';
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = false;
    this.controls.target.set(0, 0, 14);
    this.controls.addEventListener('change', () => this.#cameraMoved());

    this.#sectionDragging();
    this.canvas.addEventListener('keydown', (event) => this.#key(event));
    new ResizeObserver(() => this.#resize()).observe(host);
    this.#resize();
  }

  get visibleSamples() {
    return this.layout === 'both' ? ['A', 'B'] : [this.layout];
  }

  setLayout(layout) {
    this.layout = layout;
    this.#resize();
  }

  invalidate() {
    if (!this.#frame) this.#frame = requestAnimationFrame(() => this.render());
  }

  #cell() {
    const width = this.host.clientWidth / this.visibleSamples.length;
    return { width, height: this.host.clientHeight };
  }

  #resize() {
    const { clientWidth, clientHeight } = this.host;
    if (!clientWidth || !clientHeight) return;
    this.renderer.setSize(clientWidth, clientHeight);
    this.#project();
    this.render();
  }

  /** Keep the vertical extent and widen or narrow with the cell, so resizing never re-frames. */
  #project() {
    const { width, height } = this.#cell();
    this.perspective.aspect = width / height;
    this.perspective.updateProjectionMatrix();
    const half = this.halfHeight ?? 60;
    Object.assign(this.orthographic, { left: (-half * width) / height, right: (half * width) / height, top: half, bottom: -half });
    this.orthographic.updateProjectionMatrix();
  }

  render() {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    const started = performance.now();
    const { width, height } = this.#cell();
    this.renderer.setScissorTest(false);
    this.renderer.clear();
    this.renderer.setScissorTest(true);
    let drawn = 0;
    this.visibleSamples.forEach((name, i) => {
      const view = this.views[name];
      if (!view.shown) return;
      view.followCamera(this.camera);
      this.renderer.setViewport(i * width, 0, width, height);
      this.renderer.setScissor(i * width, 0, width, height);
      this.renderer.render(view.scene, this.camera);
      drawn++;
    });
    if (drawn) this.onDrawn(performance.now() - started);
  }

  #cameraMoved() {
    this.onCamera(this.camera);
    this.invalidate();
  }

  /** Switch to a named view. The perspective pose is remembered when leaving it. */
  setView(name) {
    const { target } = this.controls;
    if (this.viewName === 'perspective') this.#lastPerspective = { position: this.perspective.position.clone(), target: target.clone() };
    const distance = this.camera.position.distanceTo(target);
    const halfHeight = this.camera === this.perspective ? distance * Math.tan((FOV * Math.PI) / 360) : this.halfHeight / this.orthographic.zoom;
    this.viewName = name;
    if (name === 'perspective') {
      this.camera = this.perspective;
      target.copy(this.#lastPerspective.target);
      this.camera.position.copy(this.#lastPerspective.position);
    } else {
      this.camera = this.orthographic;
      this.halfHeight = halfHeight;
      this.orthographic.zoom = 1;
      this.camera.position.copy(target).addScaledVector(new THREE.Vector3(...DIRECTIONS[name]), 400);
    }
    this.controls.object = this.camera;
    this.#project();
    this.controls.update();
    this.#cameraMoved();
  }

  /** Frame both samples and their presses. Only ever runs on request and once at start. */
  fit() {
    const box = new THREE.Box3();
    for (const view of Object.values(this.views)) {
      if (!view.shown) continue;
      const { min, max } = view.restBounds;
      box.expandByPoint(new THREE.Vector3(min[0] - 12, min[1] - 12, 0));
      box.expandByPoint(new THREE.Vector3(max[0] + 12, max[1] + 12, max[2] + 10));
    }
    if (box.isEmpty()) return;
    const { width, height } = this.#cell();
    const aspect = width / height;
    const target = box.getCenter(new THREE.Vector3());
    const back = this.controls.target.clone().sub(this.camera.position).normalize().negate();
    if (!Number.isFinite(back.x) || back.lengthSq() < 0.5 || !this.fitted) back.fromArray(DIRECTIONS[this.viewName]).normalize();
    this.fitted = true;
    const right = new THREE.Vector3(0, 0, 1).cross(back).normalize();
    const up = back.clone().cross(right);
    const tan = Math.tan((FOV * Math.PI) / 360);
    let distance = 0;
    let half = 0;
    for (let i = 0; i < 8; i++) {
      const corner = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
      const reach = Math.max(Math.abs(corner.dot(up)), Math.abs(corner.dot(right)) / aspect);
      half = Math.max(half, reach);
      distance = Math.max(distance, corner.dot(back) + reach / tan);
    }
    this.controls.target.copy(target);
    this.halfHeight = half * 1.06;
    this.orthographic.zoom = 1;
    this.camera.position.copy(target).addScaledVector(back, this.camera === this.perspective ? distance * 1.04 : 400);
    this.#project();
    this.controls.update();
    this.#cameraMoved();
  }

  cameraState() {
    return {
      view: this.viewName,
      position: this.camera.position.toArray(),
      target: this.controls.target.toArray(),
      zoom: this.camera.zoom,
    };
  }

  #key(event) {
    const turn = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    const zoom = { '+': 1 / 1.12, '=': 1 / 1.12, '-': 1.12 }[event.key];
    if (event.ctrlKey || event.metaKey || (!turn && !zoom && event.key.toLowerCase() !== 'f')) return;
    event.preventDefault();
    if (event.key.toLowerCase() === 'f') {
      this.fit();
      return;
    }
    const offset = this.camera.position.clone().sub(this.controls.target);
    if (turn) {
      const flat = Math.hypot(offset.x, offset.y);
      const azimuth = Math.atan2(offset.y, offset.x) + turn[0] * 0.09;
      const polar = Math.min(Math.PI - 1e-4, Math.max(1e-4, Math.atan2(flat, offset.z) + turn[1] * 0.09));
      const r = offset.length();
      offset.set(r * Math.sin(polar) * Math.cos(azimuth), r * Math.sin(polar) * Math.sin(azimuth), r * Math.cos(polar));
    } else if (this.camera === this.perspective) offset.multiplyScalar(zoom);
    else this.orthographic.zoom /= zoom;
    this.camera.position.copy(this.controls.target).add(offset);
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.#cameraMoved();
  }

  /** Ray through a pointer position, with the sample whose cell it falls in. */
  #ray(event) {
    const box = this.canvas.getBoundingClientRect();
    const { width, height } = this.#cell();
    const x = event.clientX - box.left;
    const index = Math.min(this.visibleSamples.length - 1, Math.max(0, Math.floor(x / width)));
    const pointer = new THREE.Vector2(((x - index * width) / width) * 2 - 1, 1 - ((event.clientY - box.top) / height) * 2);
    const caster = new THREE.Raycaster();
    caster.setFromCamera(pointer, this.camera);
    return { caster, view: this.views[this.visibleSamples[index]], index, width, box };
  }

  /** Page position of a sample's section handle. */
  sectionHandleOnScreen(name) {
    const box = this.canvas.getBoundingClientRect();
    const { width, height } = this.#cell();
    const { x, y } = this.views[name].sectionHandle.position.clone().project(this.camera);
    return [box.left + (this.visibleSamples.indexOf(name) + (x + 1) / 2) * width, box.top + ((1 - y) / 2) * height];
  }

  #sectionDragging() {
    let drag = null;
    const hit = (event) => {
      const { caster, view, index } = this.#ray(event);
      if (!view.shown || !view.sectionHandle.visible) return null;
      const reach = new THREE.Box3().setFromObject(view.sectionHandle).expandByScalar(3);
      return caster.ray.intersectsBox(reach) ? { view, index, origin: view.sectionHandle.position.clone() } : null;
    };
    // Offset along the section axis at the point closest to the pointer ray.
    const offsetAt = (event) => {
      const { box, width } = this.#ray(event);
      const { height } = this.#cell();
      const pointer = new THREE.Vector2(((event.clientX - box.left - drag.index * width) / width) * 2 - 1, 1 - ((event.clientY - box.top) / height) * 2);
      const caster = new THREE.Raycaster();
      caster.setFromCamera(pointer, this.camera);
      const axis = drag.axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const { origin, direction } = caster.ray;
      const w = drag.origin.clone().sub(origin);
      const b = axis.dot(direction);
      const spread = 1 - b * b;
      return spread < 1e-3 ? null : (b * direction.dot(w) - axis.dot(w)) / spread;
    };
    this.canvas.addEventListener('pointerdown', (event) => {
      const found = event.button === 0 && hit(event);
      if (!found) return;
      event.stopImmediatePropagation();
      this.canvas.setPointerCapture(event.pointerId);
      const { section } = found.view.view;
      drag = { ...found, axis: section.axis };
      drag.start = section.offset - (offsetAt(event) ?? 0);
    }, { capture: true });
    this.canvas.addEventListener('pointermove', (event) => {
      if (drag) {
        const offset = offsetAt(event);
        if (offset !== null) this.onSectionDrag(drag.start + offset);
      } else if (!event.buttons) this.canvas.style.cursor = hit(event) ? 'grab' : '';
    });
    const release = () => {
      drag = null;
    };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
  }
}
