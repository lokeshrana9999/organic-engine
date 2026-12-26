import * as THREE from 'three';
import { LineSegments2 } from '../../vendor/three/lines/LineSegments2.js';
import { LineSegmentsGeometry } from '../../vendor/three/lines/LineSegmentsGeometry.js';
import { LineMaterial } from '../../vendor/three/lines/LineMaterial.js';
import { CameraRig } from './camera-rig.js';
import { createClayMaterial, sharedUniforms, COLOR } from './clay-material.js';
import { createPending } from './pending.js';
import { hexToBytes, materialTints } from './ramp.js';
import { h, icon } from './ui/dom.js';

const INK = { A: '#1d3557', B: '#157067' };
const AXIS = { x: 0, y: 1, z: 2 };

export class Viewport {
  constructor(root, on) {
    this.on = on;
    this.root = root;
    this.canvas = h('canvas', { class: 'gl', tabindex: '0', 'aria-label': '3D clay view. Drag to use the active tool, right-drag to orbit, wheel to zoom.' });
    this.guide = h('div', { class: 'frame-guide', hidden: true }, h('span', { text: 'Measured frame 1440 \u00d7 1000' }));
    this.wipeBar = h('div', { class: 'wipe', hidden: true, role: 'slider', tabindex: '0', 'aria-label': 'Wipe between display A and display B', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('span', { class: 'wipe-grip' }, icon('grip', 14)));
    this.tagA = h('div', { class: 'view-tag a' });
    this.tagB = h('div', { class: 'view-tag b' });
    this.handle = h('button', { type: 'button', class: 'plane-handle', hidden: true, 'aria-label': 'Move the section plane. Arrow keys nudge it.' }, h('span'));
    root.append(this.canvas, this.guide, this.wipeBar, this.tagA, this.tagB, this.handle);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0, 0);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.localClippingEnabled = true;
    this.renderer.autoClear = false;

    this.scene = new THREE.Scene();
    this.rig = new CameraRig();
    this.uniforms = sharedUniforms();
    this.material = createClayMaterial(this.uniforms);
    this.showPending = createPending(this.uniforms);
    this.displays = { A: null, B: null };
    this.objects = { A: this.makeObject(this.material), B: this.makeObject(this.material) };
    this.reference = { A: null, B: null };
    this.settings = { view: 'A', wipe: 0.5, color: 'clay', wire: false, light: 'studio' };
    this.clip = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
    this.section = null;
    this.stats = { draw: [] };
    this.addLights();
    this.addFloor();
    this.lines = { cutA: this.makeLine(INK.A, 2.6), cutB: this.makeLine(INK.B, 2.6), stroke: this.makeLine('#b5482a', 2.4), border: this.makeLine('#16253b', 1.8), seam: this.makeLine('#16253b', 1.4) };
    this.strokeDots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: '#b5482a', size: 7, sizeAttenuation: false, depthTest: false, transparent: true }));
    this.strokeDots.renderOrder = 5;
    this.strokeDots.visible = false;
    this.scene.add(this.strokeDots);
    this.addPlane();
    this.bindPointer();
    new ResizeObserver(() => this.resize()).observe(root);
    this.resize();
  }

  makeObject(material) {
    const o = new THREE.Mesh(new THREE.BufferGeometry(), material);
    o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.visible = false;
    this.scene.add(o);
    return o;
  }

  setSeam(points) {
    const visible = this.settings.borders && points?.length;
    if (visible) Object.assign(this.lines.seam.material, { dashed: true, dashSize: 0.035, gapSize: 0.025 });
    this.setLine('seam', visible ? points : null);
    if (visible) this.lines.seam.computeLineDistances();
  }

  makeLine(color, width) {
    const material = new LineMaterial({ color, linewidth: width, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -60 });
    const line = new LineSegments2(new LineSegmentsGeometry(), material);
    line.frustumCulled = false; line.visible = false; line.renderOrder = 3;
    this.scene.add(line);
    return line;
  }

  addLights() {
    this.hemi = new THREE.HemisphereLight(0xf4f8ff, 0x8d8f98, 1);
    this.key = new THREE.DirectionalLight(0xfff4e8, 1);
    this.fill = new THREE.DirectionalLight(0xdce8fb, 1);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.normalBias = 0.012;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.radius = 4;
    this.scene.add(this.hemi, this.key, this.fill, this.key.target, this.fill.target);
  }

  setLight(kind) {
    this.settings.light = kind;
    this.lightYaw = this.shadowFit = null;
    this.key.intensity = kind === 'grazing' ? 4.4 : 4.1;
    this.fill.intensity = kind === 'grazing' ? 0.3 : 0.42;
    this.hemi.intensity = kind === 'grazing' ? 0.5 : 0.8;
    this.invalidate();
  }

  // Lights are fixed to the piece, so orbiting shows the relief instead of dragging the shading along. Past a corner
  // the rig steps round by a quarter turn; otherwise the back of every sheet would sit in its own shadow.
  aimLights() {
    const c = this.center, r = this.radius, yaw = this.rig.yaw;
    this.fill.position.copy(this.rig.camera.position); this.fill.target.position.copy(this.rig.target); this.fill.target.updateMatrixWorld();
    // The shadow map covers what is in view, so grooves keep crisp shadows up close. It is refitted in steps, not on
    // every frame of a zoom.
    const span = Math.min(r * 1.05, this.rig.halfV * this.rig.distance * Math.max(1, this.width / this.height) * 1.5);
    const focus = span > r ? c : new THREE.Vector3().copy(this.rig.target), f = this.shadowFit;
    const turned = this.lightYaw === null || Math.abs(yaw - this.lightYaw) > 58;
    if (!turned && f && span < f.span * 1.05 && span > f.span * 0.6 && focus.distanceTo(f.focus) < f.span * 0.22) return;
    this.shadowFit = { span: span * (span > r ? 1 : 1.25), focus };
    if (turned) this.lightYaw = 90 * Math.round(yaw / 90);
    const dir = this.settings.light === 'grazing' ? [-1, 0.32, 0.2] : [-1, 0.72, 0.5], size = this.shadowFit.span;
    const axis = new THREE.Vector3(...dir).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.lightYaw * Math.PI / 180).normalize();
    this.key.position.copy(axis).multiplyScalar(4 * r).add(focus);
    this.key.target.position.copy(focus); this.key.target.updateMatrixWorld();
    const s = this.key.shadow.camera;
    s.left = s.bottom = -size; s.right = s.top = size; s.near = r * 0.5; s.far = r * 8;
    s.updateProjectionMatrix();
    this.key.shadow.normalBias = Math.max(0.0025, 0.012 * size / (r * 1.05));
    this.key.shadow.bias = -0.0002;
    this.uniforms.uKeyDir.value.copy(axis);
    this.shadowDirty = true;
  }

  addFloor() {
    this.floorCanvas = document.createElement('canvas');
    this.floorCanvas.width = this.floorCanvas.height = 512;
    this.floorTexture = new THREE.CanvasTexture(this.floorCanvas);
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.floorTexture, transparent: true, depthWrite: false, toneMapped: false }));
    // Alpha this low bands visibly in 8 bits, so it is dithered by about one step.
    this.floor.material.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `diffuseColor.a = max(0.0, diffuseColor.a + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.009 * smoothstep(0.0, 0.01, diffuseColor.a));
        outgoingLight = vec3(0.025, 0.047, 0.089); // the canvas stores premultiplied 8-bit colour, useless at low alpha
        #include <opaque_fragment>`);
    };
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.renderOrder = -1;
    this.scene.add(this.floor);
  }

  // A soft footprint of the piece itself instead of a generic blob, so it stays under the panel, fold and sheets.
  paintFloor(mesh) {
    const g = this.floorCanvas.getContext('2d'), size = 512, span = this.radius * 3.2;
    g.clearRect(0, 0, size, size);
    const dots = document.createElement('canvas');
    dots.width = dots.height = size;
    const d = dots.getContext('2d');
    d.fillStyle = '#2c3d54';
    const step = Math.max(1, Math.floor(mesh.positions.length / 3 / 5000));
    for (let v = 0; v < mesh.positions.length / 3; v += step) {
      const x = (mesh.positions[3 * v] - this.center.x) / span + 0.5, z = (mesh.positions[3 * v + 2] - this.center.z) / span + 0.5;
      d.fillRect(x * size - 4, z * size - 4, 8, 8);
    }
    if ('filter' in g) {
      for (const [blur, alpha] of [[40, 0.34], [15, 0.26]]) { g.filter = `blur(${blur}px)`; g.globalAlpha = alpha; g.drawImage(dots, 0, 0); }
      g.filter = 'none';
    } else {
      // Safari has no canvas filters; shrinking and enlarging gives a similar soft edge.
      const small = document.createElement('canvas');
      small.width = small.height = 24;
      small.getContext('2d').drawImage(dots, 0, 0, 24, 24);
      g.globalAlpha = 0.5; g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, size, size);
    }
    g.globalAlpha = 1;
    this.floorTexture.needsUpdate = true;
    this.floor.scale.set(span, span, 1);
    this.floor.position.set(this.center.x, this.min.y - this.radius * 0.07, this.center.z);
  }

  addPlane() {
    const g = new THREE.PlaneGeometry(1, 1);
    this.planeMesh = new THREE.Group();
    this.planeFill = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x1d3557, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
    this.planeEdge = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0x1d3557, transparent: true, opacity: 0.5 }));
    this.planeMesh.add(this.planeFill, this.planeEdge);
    this.planeMesh.visible = false;
    this.planeMesh.renderOrder = 2;
    this.scene.add(this.planeMesh);
  }

  // ---- content

  setScene(mesh, camera) {
    const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = min.clone().negate(), p = new THREE.Vector3();
    for (let i = 0; i < mesh.positions.length; i += 3) { p.fromArray(mesh.positions, i); min.min(p); max.max(p); }
    this.min = min; this.max = max;
    this.center = min.clone().add(max).multiplyScalar(0.5);
    this.radius = max.distanceTo(min) / 2;
    this.requestCamera = camera;
    this.paintFloor(mesh);
    this.setLight(this.settings.light);
  }

  // Distance at which the whole bounding box fits, for the view direction given.
  fitDistance(yaw, pitch) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch * Math.PI / 180, yaw * Math.PI / 180, 0, 'YXZ')).invert();
    let w = 0, hgt = 0;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? this.max.x : this.min.x, i & 2 ? this.max.y : this.min.y, i & 4 ? this.max.z : this.min.z).sub(this.center).applyQuaternion(q);
      w = Math.max(w, Math.abs(p.x)); hgt = Math.max(hgt, Math.abs(p.y));
    }
    return 1.14 * Math.max(hgt, w * this.height / this.width) / this.rig.halfV;
  }

  resetCamera() {
    this.rig.fromRequest(this.requestCamera);
    this.invalidate();
  }

  setMesh(which, mesh) {
    const f = mesh.indices.length / 3, old = this.displays[which];
    const d = { mesh, faces: f, pos: new Float32Array(9 * f), nor: new Float32Array(9 * f), scalar: new Float32Array(3 * f) };
    this.displays[which] = d;
    if (old) this.objects[which].geometry.dispose();
    const g = this.objects[which].geometry = new THREE.BufferGeometry();
    const attr = (a, n, dynamic, norm) => { const b = new THREE.BufferAttribute(a, n, norm); if (dynamic) b.setUsage(THREE.DynamicDrawUsage); return b; };
    const comp = new Float32Array(3 * f), tint = new Uint8Array(9 * f);
    const palette = materialTints.map((c) => new THREE.Color(c).toArray().map((v) => Math.round(255 * v)));
    for (let t = 0; t < f; t++) {
      const c = palette[mesh.faceMaterial[t] % palette.length];
      for (let k = 0; k < 3; k++) { comp[3 * t + k] = mesh.faceComponent[t]; tint.set(c, 9 * t + 3 * k); }
    }
    g.setAttribute('position', attr(d.pos, 3, true));
    g.setAttribute('normal', attr(d.nor, 3, true));
    g.setAttribute('aScalar', attr(d.scalar, 1, true));
    g.setAttribute('aTint', attr(tint, 3, false, true));
    g.setAttribute('aComp', attr(comp, 1));
    this.setPositions(which, mesh.positions, mesh.normals);
    this.setBorders();
  }

  // Connectivity is fixed here: a drag only rewrites the corner positions and normals of the existing triangles.
  setPositions(which, positions, normals, live = false) {
    const d = this.displays[which], { indices } = d.mesh, { pos, nor } = d;
    for (let c = 0, o = 0; c < indices.length; c++, o += 3) {
      const v = 3 * indices[c];
      pos[o] = positions[v]; pos[o + 1] = positions[v + 1]; pos[o + 2] = positions[v + 2];
      nor[o] = normals[v]; nor[o + 1] = normals[v + 1]; nor[o + 2] = normals[v + 2];
    }
    d.live = positions;
    const g = this.objects[which].geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.normal.needsUpdate = true;
    // Redrawing the shadow map doubles the vertex work, so while a drag streams in it follows a moment later.
    clearTimeout(this.shadowTimer);
    if (live) this.shadowTimer = setTimeout(() => { this.shadowDirty = true; this.invalidate(); }, 140); else this.shadowDirty = true;
    this.invalidate();
  }

  setScalars(which, faceValues) {
    const d = this.displays[which];
    for (let t = 0; t < d.faces; t++) d.scalar[3 * t] = d.scalar[3 * t + 1] = d.scalar[3 * t + 2] = faceValues[t];
    this.objects[which].geometry.attributes.aScalar.needsUpdate = true;
    this.invalidate();
  }

  // Dense reference surface coloured by its signed distance to a display.
  setReference(which, data) {
    if (this.reference[which]) { this.reference[which].geometry.dispose(); this.scene.remove(this.reference[which]); this.reference[which] = null; }
    if (data) {
      const o = this.makeObject(this.material), n = data.positions.length / 3;
      const g = o.geometry;
      g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
      g.setAttribute('aScalar', new THREE.BufferAttribute(data.scalar, 1));
      g.setAttribute('aTint', new THREE.BufferAttribute(new Uint8Array(3 * n), 3, true));
      g.setAttribute('aComp', new THREE.BufferAttribute(new Float32Array(n).fill(-9), 1));
      g.setIndex(new THREE.BufferAttribute(data.indices, 1));
      this.reference[which] = o;
    }
    this.invalidate();
  }

  setBorders() {
    const d = this.displays[this.settings.view === 'B' ? 'B' : 'A'];
    if (!d || !this.settings.borders) { this.lines.border.visible = false; this.invalidate(); return; }
    const e = d.mesh.protectedEdges, p = d.live, out = new Float32Array(3 * e.length);
    for (let i = 0; i < e.length; i++) out.set([p[3 * e[i]], p[3 * e[i] + 1], p[3 * e[i] + 2]], 3 * i);
    this.setLine('border', out);
  }

  setLine(name, segments) {
    const line = this.lines[name];
    line.visible = Boolean(segments?.length);
    if (line.visible) {
      line.geometry.dispose();
      line.geometry = new LineSegmentsGeometry();
      line.geometry.setPositions(segments);
    }
    this.invalidate();
  }

  setStrokePath(points, dots = false) {
    if (!points || points.length < 3) { this.setLine('stroke', null); this.strokeDots.visible = false; this.invalidate(); return; }
    const n = points.length / 3, seg = new Float32Array(Math.max(0, n - 1) * 6);
    for (let i = 0; i + 1 < n; i++) seg.set(points.subarray(3 * i, 3 * i + 6), 6 * i);
    this.setLine('stroke', seg);
    this.strokeDots.visible = dots || n === 1;
    if (this.strokeDots.visible) {
      const ends = n === 1 ? points : new Float32Array([...points.slice(0, 3), ...points.slice(-3)]);
      this.strokeDots.geometry.dispose();
      this.strokeDots.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(ends), 3));
      this.strokeDots.frustumCulled = false;
    }
  }

  set(patch) {
    Object.assign(this.settings, patch);
    if ('view' in patch || 'borders' in patch) this.setBorders();
    if (patch.light) this.setLight(patch.light);
    this.invalidate();
  }

  setBrush(hit, radius = 0, inner = 0) {
    const u = this.uniforms;
    if (!hit) { if (u.uBrush.value.w === 0) return; u.uBrush.value.w = 0; } else {
      u.uBrush.value.set(hit.point.x, hit.point.y, hit.point.z, radius);
      u.uBrushInner.value = inner; u.uBrushComp.value = hit.component; u.uBrushN.value.copy(hit.normal);
    }
    this.invalidate();
  }

  // Strokes being painted or built, shaded over the mesh on screen until their own mesh arrives.
  setPending(list) { this.showPending(list); this.invalidate(); }

  setSection(section, cuts) {
    this.section = section;
    this.planeMesh.visible = Boolean(section);
    this.setLine('cutA', cuts?.A); this.setLine('cutB', cuts?.B);
    this.material.clippingPlanes = null;
    if (section) {
      const a = AXIS[section.axis], size = new THREE.Vector3().subVectors(this.max, this.min);
      const [w, hgt] = [[size.z, size.y], [size.x, size.z], [size.x, size.y]][a];
      this.planeMesh.rotation.set(a === 1 ? -Math.PI / 2 : 0, a === 0 ? Math.PI / 2 : 0, 0);
      this.planeMesh.scale.set(Math.max(w, this.radius * 0.5) * 1.12, Math.max(hgt, this.radius * 0.5) * 1.12, 1);
      this.planeMesh.position.copy(this.center).setComponent(a, section.offset);
      if (section.cutaway) {
        // Remove the side facing the viewer, so the exposed profile is visible from the current camera.
        const toward = Math.sign(new THREE.Vector3(0, 0, 1).applyQuaternion(this.rig.camera.quaternion).getComponent(a)) || 1;
        this.clip.normal.set(0, 0, 0).setComponent(a, -toward);
        this.clip.constant = toward * section.offset;
        this.material.clippingPlanes = [this.clip];
      }
    }
    this.material.needsUpdate = true;
    this.shadowDirty = true;
    this.invalidate();
  }

  // ---- drawing

  resize() {
    const w = this.root.clientWidth, hgt = this.root.clientHeight;
    if (!w || !hgt) return;
    this.width = w; this.height = hgt;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, hgt, false);
    this.uniforms.uPixel.value = ratio;
    this.invalidate();
  }

  invalidate() {
    if (this.frame) return;
    this.frame = requestAnimationFrame((t) => { this.frame = 0; this.draw(t); });
  }

  drawOne(which, x, w) {
    const { color, wire } = this.settings, useRef = color === 'limit' && !wire && this.reference[which];
    for (const k of ['A', 'B']) {
      this.objects[k].visible = k === which && !useRef && Boolean(this.displays[k]);
      if (this.reference[k]) this.reference[k].visible = k === which && Boolean(useRef);
    }
    this.uniforms.uColor.value = color === 'limit' ? (useRef ? 2 : 0) : COLOR[color];
    this.uniforms.uWire.value = wire ? 1 : 0;
    const cut = [this.lines.cutA, this.lines.cutB], had = cut.map((l) => l.visible);
    cut[which === 'A' ? 1 : 0].visible = false;
    if (this.shadowDirty) this.renderer.shadowMap.needsUpdate = true;
    if (w !== null) { this.renderer.setScissorTest(true); this.renderer.setScissor(x, 0, w, this.height); }
    this.renderer.render(this.scene, this.rig.camera);
    this.renderer.setScissorTest(false);
    cut.forEach((l, i) => { l.visible = had[i]; });
  }

  draw(t) {
    const t0 = performance.now(), s = this.settings;
    if (s.view === 'wipe' && s.wipe !== this.wipeShown) this.shadowDirty = true;
    this.rig.apply(this.width, this.height);
    if (this.center) this.aimLights();
    this.renderer.setScissorTest(false);
    this.renderer.clear();
    if (this.displays.A) {
      if (s.view === 'wipe') {
        const x = Math.round(s.wipe * this.width);
        this.drawOne('A', 0, x);
        this.shadowDirty = true;
        this.drawOne('B', x, this.width - x);
      } else this.drawOne(s.view, 0, null);
    }
    this.shadowDirty = false;
    this.stats.draw.push(performance.now() - t0);
    if (this.stats.draw.length > 600) this.stats.draw.shift();
    this.placeOverlays();
    this.on.frame?.(t, performance.now() - t0);
  }

  // Submission returns long before the picture exists. A fence, polled from the event loop, gives the time until the
  // renderer has really finished; only the measuring hook uses it.
  async drawAndWait() {
    const gl = this.renderer.getContext(), t0 = performance.now();
    this.draw(t0);
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), channel = new MessageChannel();
    gl.flush();
    while (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) await new Promise((r) => { channel.port1.onmessage = r; channel.port2.postMessage(0); });
    gl.deleteSync(fence); channel.port1.close();
    return performance.now() - t0;
  }

  placeOverlays() {
    const s = this.settings, held = Boolean(this.rig.held);
    this.guide.hidden = !held;
    if (held) { const r = this.rig.frameRect(); Object.assign(this.guide.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); }
    this.wipeBar.hidden = s.view !== 'wipe';
    this.wipeBar.style.left = `${s.wipe * 100}%`;
    this.wipeBar.setAttribute('aria-valuenow', Math.round(s.wipe * 100));
    this.tagA.hidden = s.view === 'B'; this.tagB.hidden = s.view === 'A';
    this.root.dataset.view = s.view;
    this.tagA.style.right = s.view === 'wipe' ? `${(1 - s.wipe) * this.width + 14}px` : '';
    this.tagB.style.left = s.view === 'wipe' ? `${s.wipe * this.width + 14}px` : '';
    this.handle.hidden = !this.section;
    if (this.section) {
      const p = this.handlePoint(), q = this.rig.project(p), r = this.rig.project(p.clone().setComponent(AXIS[this.section.axis], p.getComponent(AXIS[this.section.axis]) + 0.1));
      const angle = Math.hypot(r.x - q.x, r.y - q.y) < 1 ? 0 : Math.atan2(r.y - q.y, r.x - q.x);
      Object.assign(this.handle.style, {
        left: `${Math.max(22, Math.min(this.width - 22, q.x))}px`, top: `${Math.max(this.topInset ?? 22, Math.min(this.height - 22, q.y))}px`,
        transform: `translate(-50%,-50%) rotate(${angle}rad)`,
      });
    }
  }

  handlePoint() {
    const a = AXIS[this.section.axis], p = this.center.clone().setComponent(a, this.section.offset);
    const sign = [1, 0, 1][a];
    if (sign) p.y += this.planeMesh.scale.y / 2; else p.x -= this.planeMesh.scale.x / 2;
    return p;
  }

  // ---- picking

  sideAt(x) { return this.settings.view === 'wipe' ? (x < this.settings.wipe * this.width ? 'A' : 'B') : this.settings.view; }

  near({ x, y }, reach = 30) {
    for (const r of [reach / 2, reach]) for (let k = 0; k < 8; k++) if (this.pick(x + r * Math.cos(k * Math.PI / 4), y + r * Math.sin(k * Math.PI / 4))) return true;
    return false;
  }

  pick(x, y) {
    const which = this.sideAt(x), d = this.displays[which];
    if (!d) return null;
    this.rig.apply(this.width, this.height);
    const { origin: o, direction: v } = this.rig.ray(x, y), p = d.pos;
    const ox = o.x, oy = o.y, oz = o.z, vx = v.x, vy = v.y, vz = v.z;
    const clip = this.section?.cutaway ? this.clip : null;
    let best = Infinity, face = -1, bu = 0, bv = 0;
    for (let i = 0, t = 0; t < d.faces; t++, i += 9) {
      const ax = p[i], ay = p[i + 1], az = p[i + 2];
      const e1x = p[i + 3] - ax, e1y = p[i + 4] - ay, e1z = p[i + 5] - az, e2x = p[i + 6] - ax, e2y = p[i + 7] - ay, e2z = p[i + 8] - az;
      const px = vy * e2z - vz * e2y, py = vz * e2x - vx * e2z, pz = vx * e2y - vy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (det === 0) continue;
      const inv = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az;
      const u = (sx * px + sy * py + sz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const w = (vx * qx + vy * qy + vz * qz) * inv;
      if (w < 0 || u + w > 1) continue;
      const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (dist <= 0 || dist >= best) continue;
      if (clip && clip.normal.x * (ox + vx * dist) + clip.normal.y * (oy + vy * dist) + clip.normal.z * (oz + vz * dist) + clip.constant < 0) continue;
      best = dist; face = t; bu = u; bv = w;
    }
    if (face < 0) return null;
    const n = new THREE.Vector3(), b = [1 - bu - bv, bu, bv];
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) n.setComponent(j, n.getComponent(j) + b[k] * d.nor[9 * face + 3 * k + j]);
    return { which, face, bary: b, point: o.clone().addScaledVector(v, best), normal: n.normalize(), component: d.mesh.faceComponent[face], x, y };
  }

  // ---- input

  bindPointer() {
    const el = this.canvas, pointers = new Map();
    let mode = null, last = null, pinch = null, painted = null;
    const at = (e) => { const r = this.root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const locked = () => Boolean(this.rig.held);
    this.space = false;

    window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !/INPUT|BUTTON|SELECT|TEXTAREA|SUMMARY/.test(e.target.tagName)) { this.space = true; this.root.classList.add('grabbing'); e.preventDefault(); } });
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') { this.space = false; this.root.classList.remove('grabbing'); } });
    window.addEventListener('blur', () => { this.space = false; this.root.classList.remove('grabbing'); });

    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      const p = at(e);
      pointers.set(e.pointerId, p);
      el.setPointerCapture(e.pointerId);
      if (pointers.size === 2) {
        if (mode === 'paint') this.on.paintEnd?.(true);
        const [a, b] = [...pointers.values()];
        mode = 'pinch'; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        return;
      }
      last = painted = p;
      if (e.button === 1 || (e.button === 0 && e.shiftKey && !this.space) || (e.button === 2 && e.shiftKey)) mode = 'pan';
      else if (e.button === 2 || this.space) mode = 'orbit';
      else {
        const hit = this.pick(p.x, p.y), tool = this.on.tool();
        if (tool === 'orbit') mode = 'orbit';
        else if (tool === 'select') { mode = 'select'; this.on.select?.(hit); }
        // Dragging the empty bench turns the piece, whichever tool is active. A press that just misses the edge of the
        // piece is meant as painting; the stroke begins where the pointer reaches the surface.
        else mode = (hit || this.near(p)) && this.on.paintStart?.(hit, p) ? 'paint' : 'orbit';
      }
      if ((mode === 'orbit' || mode === 'pan') && locked()) { mode = null; this.on.lockedNotice?.(); }
    });
    el.addEventListener('pointermove', (e) => {
      const p = at(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
      if (mode === 'pinch' && pointers.size >= 2) {
        if (locked()) return;
        const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
        this.rig.zoom(pinch.d / Math.max(10, d), x / this.width * 2 - 1, 1 - y / this.height * 2);
        this.rig.pan(x - pinch.x, y - pinch.y);
        pinch = { d, x, y };
        this.invalidate();
      } else if (mode === 'orbit') { this.rig.orbit(p.x - last.x, p.y - last.y); this.invalidate(); this.on.camera?.(); }
      else if (mode === 'pan') { this.rig.pan(p.x - last.x, p.y - last.y); this.invalidate(); this.on.camera?.(); }
      else if (mode === 'paint') {
        // A fast mouse reports many points per frame. Ones closer than the path can use are not worth a search.
        for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents().map(at) : [p]) {
          if (Math.hypot(q.x - painted.x, q.y - painted.y) < 2.5) continue;
          painted = q; this.on.paintMove?.(this.pick(q.x, q.y), q);
        }
      }
      else if (!mode && !pointers.size) this.on.hover?.(e.pointerType === 'touch' ? null : p);
      last = p;
    });
    const up = (e) => {
      if (!pointers.delete(e.pointerId)) return;
      if (mode === 'paint') this.on.paintEnd?.(e.type === 'pointercancel');
      if (pointers.size === 0) mode = null;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { if (!pointers.size) this.on.hover?.(null); });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (locked()) { this.on.lockedNotice?.(); return; }
      const p = at(e);
      this.rig.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 16 : 1))) * 0.0016), p.x / this.width * 2 - 1, 1 - p.y / this.height * 2);
      this.invalidate();
      this.on.camera?.();
    }, { passive: false });

    const drag = (node, move, end) => node.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault(); node.focus({ preventScroll: true }); node.setPointerCapture(e.pointerId);
      let prev = at(e);
      const m = (ev) => { const p = at(ev); move(p, prev); prev = p; };
      const u = () => { node.removeEventListener('pointermove', m); node.removeEventListener('pointerup', u); node.removeEventListener('pointercancel', u); end?.(); };
      node.addEventListener('pointermove', m); node.addEventListener('pointerup', u); node.addEventListener('pointercancel', u);
    });
    drag(this.wipeBar, (p) => this.on.wipe?.(Math.max(0.02, Math.min(0.98, p.x / this.width))));
    this.wipeBar.addEventListener('keydown', (e) => {
      const k = { ArrowLeft: -0.02, ArrowRight: 0.02 }[e.key];
      if (k) { e.preventDefault(); e.stopPropagation(); this.on.wipe?.(Math.max(0.02, Math.min(0.98, this.settings.wipe + k))); }
    });
    drag(this.handle, (p, prev) => {
      const a = AXIS[this.section.axis], q0 = this.handlePoint(), q1 = q0.clone().setComponent(a, q0.getComponent(a) + 0.1);
      const s0 = this.rig.project(q0), s1 = this.rig.project(q1), dx = (s1.x - s0.x) / 0.1, dy = (s1.y - s0.y) / 0.1, len = dx * dx + dy * dy;
      // Seen end-on the axis has no usable screen direction, so vertical motion drives it at the local scale.
      const delta = len > 100 ? ((p.x - prev.x) * dx + (p.y - prev.y) * dy) / len : (prev.y - p.y) / this.rig.pixelsPerUnit(q0);
      this.on.sectionMove?.(this.section.offset + delta);
    });
    this.handle.addEventListener('keydown', (e) => {
      const k = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
      if (k) { e.preventDefault(); e.stopPropagation(); this.on.sectionMove?.(this.section.offset + k * (e.shiftKey ? 0.1 : 0.01)); }
    });
  }
}
