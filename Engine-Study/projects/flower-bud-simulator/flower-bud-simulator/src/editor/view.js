// The 3D viewport. Reads solved meshes and never writes to them: exploded, cut and isolated
// views are built into separate display buffers.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { cutMesh, planeFrom } from './section.js';
import { petalColour, naturalColours, stateColours, inspectionColours } from './palette.js';
import { el, bitwiseEqual } from './util.js';

const UP = new THREE.Vector3(0, 0, 1);
const FOV = 26;
const DEPTH_NUDGE = 0.3;           // mm by which outlines are drawn in front of their own surface

/** View directions, from the flower towards the camera. */
export const VIEWS = {
  exterior: { dir: [0.62, -1, 0.42], ortho: false },
  overhead: { dir: [0, -0.02, 1], ortho: false },
  front: { dir: [0, -1, 0], ortho: true },
  side: { dir: [1, 0, 0], ortho: true },
  top: { dir: [0, -0.0002, 1], ortho: true },
};

export class Viewport {
  constructor(host, { onPick, onHover, onCamera } = {}) {
    this.host = host;
    this.onPick = onPick; this.onCamera = onCamera; this.onHover = onHover;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    host.append(this.renderer.domElement);
    this.labels = el('div', { class: 'labels', 'aria-hidden': 'true' });
    host.append(this.labels);

    this.scene = new THREE.Scene();
    this.persp = new THREE.PerspectiveCamera(FOV, 1, 1, 1000);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
    for (const c of [this.persp, this.ortho]) c.up.copy(UP);
    this.camera = this.persp;
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: false, minDistance: 12, maxDistance: 700, minZoom: 0.2, maxZoom: 40, zoomToCursor: true, rotateSpeed: 0.8 });
    this.controls.addEventListener('change', () => this.invalidate());
    this.controls.addEventListener('start', () => { this.dragged = false; });
    this.controls.addEventListener('end', () => this.onCamera?.('free'));

    this.options = {
      look: 'natural', selected: null, hovered: null, blockers: [], ghost: false,
      section: { on: false, kind: 'vertical', azimuth: 90, offset: 0, height: 20, flip: false },
      explode: { on: false, amount: 0.7 }, isolate: false,
      diagnostics: { gaps: false, tips: false, margins: false, ids: false, target: false },
      target: null, gaps: [],
    };
    this.autoDraw = true;
    this.frames = 0; this.lastDrawMs = 0;
    this.#lights(); this.#materials(); this.#objects();
    this.#pointer();
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  // ---------- scene ----------
  #lights() {
    const key = new THREE.DirectionalLight(0xfff6ec, 2.35);
    key.position.set(55, -75, 120);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 20, far: 300 });
    key.shadow.bias = -0.0006; key.shadow.normalBias = 0.12; key.shadow.radius = 7; key.shadow.intensity = 0.78;
    const rim = new THREE.DirectionalLight(0xdfe8ff, 1.0);
    rim.position.set(-80, 60, 50);
    const sky = new THREE.HemisphereLight(0xfffaf3, 0xc9bcae, 1.05);
    this.key = key; this.rim = rim; this.sky = sky;
    this.scene.add(key, key.target, rim, sky);
    // A small studio made of plain panels, prefiltered once for soft reflections.
    const studio = new THREE.Scene();
    studio.background = new THREE.Color(0.30, 0.29, 0.28);
    const panel = (w, h, pos, k) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k * 0.98, k * 0.95), side: THREE.DoubleSide }));
      m.position.set(...pos); m.lookAt(0, 0, 0); studio.add(m);
    };
    panel(9, 7, [3, -5, 7], 3.2); panel(4, 9, [-8, 2, 3], 1.6); panel(10, 3, [2, 8, 2], 1.2);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(studio, 0.05).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();
  }

  #materials() {
    this.uniforms = { uDepth: { value: 0 }, uAccent: { value: new THREE.Color(stateColours.selected) }, uBlock: { value: new THREE.Color(stateColours.blocker) } };
    const patch = (material, { veins = 0, glow = 0, occlusion = 0 }) => {
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, this.uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec3 aInfo; attribute float aState; varying vec3 vInfo; varying float vState;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = aInfo; vState = aState;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
            varying vec3 vInfo; varying float vState; uniform float uDepth; uniform vec3 uAccent; uniform vec3 uBlock;`)
          .replace('#include <color_fragment>', `#include <color_fragment>
            float petal = step(-0.5, vInfo.z);
            float phase = vInfo.y * 13.0 + sin(vInfo.x * 7.0 + vInfo.y * 3.0) * 0.35;
            float vein = pow(0.5 + 0.5 * cos(phase * 3.14159), 6.0) * (1.0 - smoothstep(0.35, 1.0, fwidth(phase)));
            vein += 0.8 * exp(-vInfo.y * vInfo.y * 900.0);
            diffuseColor.rgb *= 1.0 - petal * ${veins.toFixed(3)} * vein * smoothstep(0.02, 0.2, vInfo.x) * (1.0 - smoothstep(0.75, 1.0, vInfo.x));
            float cavity = 1.0 - petal * ${occlusion.toFixed(3)} * uDepth * (1.0 - smoothstep(0.0, 0.75, vInfo.x)) * (1.0 - 0.45 * vInfo.z);
            diffuseColor.rgb *= cavity;
            float isSel = 1.0 - smoothstep(0.0, 0.5, abs(vState - 2.0)), isHover = 1.0 - smoothstep(0.0, 0.5, abs(vState - 1.0)), isBlock = 1.0 - smoothstep(0.0, 0.5, abs(vState - 3.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, isSel * 0.16);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), isHover * 0.18);
            diffuseColor.rgb = mix(diffuseColor.rgb, uBlock, isBlock * 0.62);`)
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
            #if NUM_DIR_LIGHTS > 0
            { float through = 0.0;
              for (int i = 0; i < NUM_DIR_LIGHTS; i++) through += saturate(dot(-normal, directionalLights[i].direction)) * directionalLights[i].color.r;
              vec3 warm = diffuseColor.rgb * mix(vec3(1.0), diffuseColor.rgb, 0.5) * vec3(1.06, 0.97, 0.92);
              reflectedLight.directDiffuse += petal * ${glow.toFixed(3)} * through * warm * cavity * RECIPROCAL_PI; }
            #endif`);
      };
      material.customProgramCacheKey = () => `petal-${veins}-${glow}-${occlusion}`;
      return material;
    };
    this.patch = patch;
    const natural = patch(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, sheen: 0.35, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xffe9e2), specularIntensity: 0.35, side: THREE.DoubleSide }), { veins: 0.07, glow: 0.55, occlusion: 0.42 });
    const matte = patch(new THREE.MeshStandardMaterial({ color: 0x7f9dc2, roughness: 0.92, side: THREE.DoubleSide }), { veins: 0, glow: 0.12, occlusion: 0.3 });
    const wireFill = new THREE.MeshBasicMaterial({ color: 0xe4e0da, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide });
    const inspect = [1, 2, 3, 4, 5, 6].map((id) => patch(new THREE.MeshStandardMaterial({ color: inspectionColours[id], roughness: 0.85, side: THREE.DoubleSide }), { occlusion: 0.12, glow: 0.05 }));
    this.looks = { natural, matte, wire: wireFill, inspection: inspect };
  }

  #line(color, width, { hidden = false, dashed = false, opacity = 1, nudge = DEPTH_NUDGE } = {}) {
    const material = new LineMaterial({ color, linewidth: width, dashed, dashSize: 1.1, gapSize: 0.8, transparent: opacity < 1 || hidden, opacity, depthWrite: false });
    if (hidden) material.depthFunc = THREE.GreaterDepth;
    const bias = { value: new THREE.Vector2() };
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uNudge = bias;
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'uniform vec2 uNudge;\nvoid main() {')
        .replace('gl_Position = clip;', 'clip.z -= uNudge.x / clip.w + uNudge.y * clip.w;\ngl_Position = clip;');
    };
    material.customProgramCacheKey = () => `nudged-${dashed}`;
    const line = new LineSegments2(new LineSegmentsGeometry(), material);
    line.frustumCulled = false; line.visible = false;
    line.renderOrder = hidden ? 3 : 4;
    line.userData = { bias, nudge, dashed };
    this.lines.push(line);
    this.scene.add(line);
    return line;
  }

  #objects() {
    this.geometry = new THREE.BufferGeometry();
    this.mesh = new THREE.Mesh(this.geometry, this.looks.natural);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.wire = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x3b3733, transparent: true, opacity: 0.62 }));
    this.wire.frustumCulled = false; this.wire.visible = false;
    this.caps = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.caps.frustumCulled = false; this.caps.visible = false;
    this.ghost = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: stateColours.ghost, transparent: true, opacity: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8, side: THREE.DoubleSide }));
    this.ghost.frustumCulled = false; this.ghost.visible = false; this.ghost.renderOrder = 2;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, color: 0xffffff }));
    ground.renderOrder = -1;
    this.groundTex = new THREE.DataTexture(new Uint8Array(96 * 96 * 4), 96, 96);
    this.groundTex.magFilter = this.groundTex.minFilter = THREE.LinearFilter;
    ground.material.map = this.groundTex;
    this.ground = ground;
    this.scene.add(this.mesh, this.wire, this.caps, this.ghost, ground);
    this.lines = [];
    this.outline = this.#line(stateColours.selected, 2.6);
    this.outlineHidden = this.#line(stateColours.selected, 1.8, { hidden: true, dashed: true, opacity: 0.75 });
    this.capOutline = this.#line(0x2e2b28, 0.9, { nudge: 0.05 });
    this.planeFrame = this.#line(stateColours.selected, 1.2, { opacity: 0.6, nudge: 0 });
    this.leftLine = this.#line(stateColours.left, 2); this.rightLine = this.#line(stateColours.right, 2);
    this.gapLine = this.#line(stateColours.gap, 3, { nudge: 0.8 });
    this.targetLine = this.#line(stateColours.target, 2, { nudge: 0 });
    const dot = document.createElement('canvas'); dot.width = dot.height = 48;
    const g = dot.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(24, 24, 17, 0, 7); g.fill(); g.lineWidth = 5; g.strokeStyle = 'rgba(30,26,24,.85)'; g.stroke();
    const tex = new THREE.CanvasTexture(dot);
    const points = (opacity, depthTest, size = 11) => {
      const p = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size, sizeAttenuation: false, map: tex, transparent: true, opacity, depthTest, depthWrite: false, vertexColors: true }));
      p.frustumCulled = false; p.visible = false; p.renderOrder = 6; this.scene.add(p); return p;
    };
    this.tipsHidden = points(0.35, false); this.tips = points(1, true);
    this.gapDots = points(0.95, false, 9);
    this.targetDisc = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: stateColours.target, side: THREE.DoubleSide }));
    this.targetDisc.visible = false; this.targetDisc.frustumCulled = false; this.scene.add(this.targetDisc);
  }

  // ---------- data in ----------
  /** Show a solved mesh. `bundle.positions` is the exact Float64 result and is kept untouched. */
  setBundle(bundle, { follow = false } = {}) {
    const before = this.bundle?.positions;
    const newConnectivity = this.bundle?.conn !== bundle.conn;
    this.bundle = bundle;
    this.fit = this.#measureFit(bundle.positions);
    if (newConnectivity) { this.colours = null; this.floor = undefined; }
    this.#compose();
    if (!before) this.frame();
    else if (follow && !this.held) this.#follow(before, bundle.positions);
    this.invalidate();
  }
  setGhost(attempt) { this.attempt = attempt; this.#updateGhost(); this.invalidate(); }
  setOptions(patch) {
    const o = this.options = { ...this.options, ...patch };
    if (!this.bundle) return;
    if ('look' in patch || 'section' in patch || 'explode' in patch || 'isolate' in patch || ('selected' in patch && o.isolate)) this.#compose();
    else { this.#updateState(); this.#updateLines(); }
    this.#updateGhost();
    this.invalidate();
  }
  get inspecting() { const o = this.options; return o.section.on || o.explode.on || (o.isolate && !!o.selected); }

  /** Compare what the graphics card was given with the exact solved positions, bit for bit. */
  displayIsExact() {
    if (!this.bundle || this.inspecting) return false;
    const shown = this.geometry.getAttribute('position').array;
    return bitwiseEqual(shown, Float32Array.from(this.bundle.positions));
  }

  // ---------- display buffers ----------
  #compose() {
    const { conn, positions } = this.bundle, o = this.options;
    const nv = positions.length / 3;
    const P = Float32Array.from(positions);
    const normals = vertexNormals(positions, conn.indices);
    this.offsets = null;
    if (o.explode.on) {
      this.offsets = this.#explodeOffsets(o.explode.amount);
      for (let i = 0; i < nv; i++) { const k = conn.owner[i]; if (k < conn.petals.length) for (let c = 0; c < 3; c++) P[3 * i + c] += this.offsets[3 * k + c]; }
    }
    this.colours ??= naturalColours(conn);
    const solo = o.isolate && o.selected ? conn.petals.findIndex((p) => p.id === o.selected) : -1;
    let tri = conn.sorted.indices, mat = conn.sorted.material;
    if (solo >= 0) {
      const keepT = [], keepM = [];
      for (let t = 0; t < mat.length; t++) if (conn.owner[tri[3 * t]] === solo) { keepT.push(tri[3 * t], tri[3 * t + 1], tri[3 * t + 2]); keepM.push(mat[t]); }
      tri = Uint32Array.from(keepT); mat = Uint16Array.from(keepM);
    }
    let attrs = { normal: { array: normals, size: 3 }, color: { array: this.colours, size: 3 }, aInfo: { array: conn.info, size: 3 } };
    let shown = P; this.cut = null; this.owner = conn.owner;
    if (o.section.on) {
      const cut = cutMesh({ positions: P, attributes: attrs, triangles: tri, owner: conn.owner }, planeFrom(o.section));
      this.cut = cut; shown = cut.positions; attrs = cut.attributes; tri = cut.triangles;
      mat = Uint16Array.from(cut.source, (t) => mat[t]);
      this.owner = new Uint16Array(shown.length / 3); this.owner.set(conn.owner);
      for (let t = 0; t < tri.length; t += 3) { const k = Math.min(tri[t], tri[t + 1], tri[t + 2]); const w = this.owner[k]; for (let c = 0; c < 3; c++) if (tri[t + c] >= nv) this.owner[tri[t + c]] = k < nv ? w : this.owner[k]; }
    }
    const g = this.geometry;
    if (g.getAttribute('position') && g.getAttribute('position').count !== shown.length / 3) g.dispose(); // frees the old buffers
    put(g, 'position', shown, 3);
    for (const [name, a] of Object.entries(attrs)) put(g, name, a.array, a.size);
    if (g.getAttribute('aState')?.count !== shown.length / 3) put(g, 'aState', new Float32Array(shown.length / 3), 1);
    if (this.indexSource !== tri) { g.setIndex(new THREE.BufferAttribute(tri, 1)); this.indexSource = tri; this.wireFor = null; }
    g.clearGroups();
    for (let t = 0, start = 0; t <= mat.length; t++) if (t === mat.length || mat[t] !== mat[start]) { if (t > start) g.addGroup(3 * start, 3 * (t - start), Math.max(0, Math.min(5, mat[start] - 1))); start = t; }
    g.boundingSphere = null; g.boundingBox = null;
    this.shown = shown;
    this.mesh.material = this.looks[o.look];
    this.mesh.visible = true;
    this.mesh.castShadow = o.look !== 'wire'; this.mesh.receiveShadow = o.look !== 'wire';
    this.uniforms.uDepth.value = 1 - 0.65 * Math.min(1, Math.max(0, this.bundle.opening ?? 1));
    this.#updateWire(tri); this.#updateCaps(); this.#updateState(); this.#updateLines(); this.#updateGround();
  }

  #explodeOffsets(amount) {
    const { conn, positions } = this.bundle;
    const out = new Float32Array(conn.petals.length * 3);
    const rings = conn.ringCount;
    conn.petals.forEach((p, k) => {
      // outwards along the direction of the petal's anchored base, inner rings lifted
      let x = 0, y = 0;
      for (const v of p.anchorVertices) { x += positions[3 * v]; y += positions[3 * v + 1]; }
      const l = Math.hypot(x, y) || 1, depth = conn.ringOf[k];
      const reach = amount * (14 + 12 * (rings - 1 - depth));
      out[3 * k] = (x / l) * reach; out[3 * k + 1] = (y / l) * reach; out[3 * k + 2] = amount * depth * 26;
    });
    return out;
  }

  #updateWire(tri) {
    this.wire.visible = this.options.look === 'wire';
    if (!this.wire.visible) return;
    if (this.wireFor !== tri) {
      const nv = this.shown.length / 3, seen = new Set(), pairs = [];
      for (let t = 0; t < tri.length; t += 3) for (let c = 0; c < 3; c++) {
        const a = tri[t + c], b = tri[t + (c + 1) % 3], key = a < b ? a * nv + b : b * nv + a;
        if (!seen.has(key)) { seen.add(key); pairs.push(a, b); }
      }
      this.wire.geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(pairs), 1));
      this.wireFor = tri;
    }
    this.wire.geometry.setAttribute('position', this.geometry.getAttribute('position'));
  }

  #updateCaps() {
    const cut = this.cut, on = !!cut && cut.sections.length > 0;
    this.caps.visible = this.capOutline.visible = on;
    this.planeFrame.visible = !!cut;
    if (!cut) return;
    const { conn } = this.bundle, idx = [], pos = [], col = [], seg = [];
    const c = new THREE.Color();
    for (const s of cut.sections) {
      const petal = conn.petals[s.solid];
      c.set(petal ? petalColour(conn.ringOf[s.solid], petal.index, conn.ringCount) : stateColours.baseCap);
      const map = new Map();
      const add = (id) => { let k = map.get(id); if (k === undefined) { k = pos.length / 3; map.set(id, k); for (let q = 0; q < 3; q++) pos.push(cut.positions[3 * id + q]); col.push(c.r, c.g, c.b); } return k; };
      for (const id of s.triangles) idx.push(add(id));
      for (const loop of s.loops) loop.forEach((id, i) => { const n = loop[(i + 1) % loop.length]; for (const q of [id, n]) seg.push(cut.positions[3 * q], cut.positions[3 * q + 1], cut.positions[3 * q + 2]); });
    }
    this.caps.geometry.dispose();
    this.caps.geometry = new THREE.BufferGeometry();
    this.caps.geometry.setIndex(idx);
    this.caps.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.caps.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    setSegments(this.capOutline, seg);
    const { n, d } = planeFrom(this.options.section), f = this.fit;
    const N = new THREE.Vector3(...n), U = Math.abs(n[2]) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-n[1], n[0], 0), W = new THREE.Vector3().crossVectors(N, U);
    const C = f.center.clone(); C.addScaledVector(N, d - C.dot(N));
    const r = f.radius * 1.12, corner = (a, b) => C.clone().addScaledVector(U, a * r).addScaledVector(W, b * r);
    const q = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    setSegments(this.planeFrame, q.flatMap((p, i) => [...p.toArray(), ...q[(i + 1) % 4].toArray()]));
  }

  #updateState() {
    const a = this.geometry.getAttribute('aState'); if (!a) return;
    const { conn } = this.bundle, o = this.options;
    const code = new Float32Array(conn.petals.length + 1);
    conn.petals.forEach((p, k) => { code[k] = p.id === o.selected ? 2 : p.id === o.hovered ? 1 : 0; });
    if (o.blockers.length) conn.petals.forEach((p, k) => { if (o.blockers.includes(p.id)) code[k] = 3; });
    for (let i = 0; i < a.count; i++) a.array[i] = code[Math.min(this.owner[i], conn.petals.length)];
    a.needsUpdate = true;
  }

  /** Displayed point: exact position plus the exploded-view offset, if any. */
  #at(v, out) {
    const { conn, positions } = this.bundle, k = conn.owner[v];
    for (let c = 0; c < 3; c++) out.push(positions[3 * v + c] + (this.offsets && k < conn.petals.length ? this.offsets[3 * k + c] : 0));
  }
  #polyline(vertices, closed, out) {
    for (let i = 0; i + (closed ? 0 : 1) < vertices.length; i++) { this.#at(vertices[i], out); this.#at(vertices[(i + 1) % vertices.length], out); }
  }

  #updateLines() {
    const { conn } = this.bundle, o = this.options, d = o.diagnostics;
    const petal = conn.petals.find((p) => p.id === o.selected);
    this.outline.visible = this.outlineHidden.visible = !!petal;
    this.outlinePetal = petal; this.outlineKey = null;
    const visible = o.isolate && petal ? [petal] : conn.petals;
    this.leftLine.visible = this.rightLine.visible = d.margins;
    if (d.margins) {
      const l = [], r = [];
      for (const p of visible) { this.#polyline(p.leftMargin, false, l); this.#polyline(p.rightMargin, false, r); }
      setSegments(this.leftLine, l); setSegments(this.rightLine, r);
    }
    this.tips.visible = this.tipsHidden.visible = d.tips;
    if (d.tips) {
      const pos = [], col = [], c = new THREE.Color();
      for (const p of visible) { pos.push(...this.tipPoint(p)); c.set(petalColour(conn.petals.indexOf(p) >= 0 ? conn.ringOf[conn.petals.indexOf(p)] : 0, p.index, conn.ringCount)); col.push(c.r, c.g, c.b); }
      for (const pts of [this.tips, this.tipsHidden]) {
        pts.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        pts.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      }
    }
    const gaps = d.gaps && !this.inspecting ? o.gaps : [];
    this.gapLine.visible = this.gapDots.visible = gaps.length > 0;
    if (gaps.length) {
      setSegments(this.gapLine, gaps.flatMap((g) => [...g.a, ...g.b]));
      const red = new THREE.Color(stateColours.gap);
      this.gapDots.geometry.setAttribute('position', new THREE.Float32BufferAttribute(gaps.flatMap((g) => g.a.map((x, i) => (x + g.b[i]) / 2)), 3));
      this.gapDots.geometry.setAttribute('color', new THREE.Float32BufferAttribute(gaps.flatMap(() => [red.r, red.g, red.b]), 3));
    }
    const t = d.target ? o.target : null;
    this.targetDisc.visible = this.targetLine.visible = !!t;
    if (t) {
      const ring = [], tri = [];
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * 2 * Math.PI, b = ((i + 1) / 48) * 2 * Math.PI;
        const A = [t.center[0] + t.radius * Math.cos(a), t.center[1] + t.radius * Math.sin(a), t.center[2]], B = [t.center[0] + t.radius * Math.cos(b), t.center[1] + t.radius * Math.sin(b), t.center[2]];
        ring.push(...A, ...B); tri.push(...t.center, ...A, ...B);
      }
      this.targetDisc.geometry.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
      setSegments(this.targetLine, ring);
    }
    if (d.ids !== !!this.labelNodes?.length || this.labelsFor !== conn || o.isolate) {
      this.labelsFor = conn;
      this.labelNodes = d.ids ? visible.map((p) => ({ p, node: el('span', { text: p.id }) })) : [];
      this.labels.replaceChildren(...this.labelNodes.map((x) => x.node));
    }
    for (const { p, node } of this.labelNodes ?? []) node.classList.toggle('on', p.id === o.selected);
  }
  tipPoint(p) {
    const out = [];
    for (const v of p.tipVertices) this.#at(v, out);
    const m = [0, 0, 0];
    for (let i = 0; i < out.length; i++) m[i % 3] += out[i] / (out.length / 3);
    return m;
  }

  /**
   * Trace the selected petal along the edge of its rounded rim that faces the camera, so that the petal's own
   * thickness never hides its outline. Runs when the camera or the pose changes.
   */
  #updateOutline() {
    const petal = this.outlinePetal; if (!petal) return;
    const cam = this.camera, key = [...cam.position.toArray(), ...this.controls.target.toArray(), this.projection].join();
    if (key === this.outlineKey) return;
    this.outlineKey = key;
    const { conn } = this.bundle, edges = conn.edges ??= new Map();
    if (!edges.has(petal.id)) edges.set(petal.id, petal.boundaryLoops.map((l) => l.vertices.map((v) => [v, nearestIn(conn.restPositions, v, petal.regions.innerFace), nearestIn(conn.restPositions, v, petal.regions.outerFace)])));
    const seg = [], look = this.#direction();
    for (const loop of edges.get(petal.id)) {
      const pts = loop.map(([mid, inner, outer]) => {
        const q = []; this.#at(mid, q); this.#at(inner, q); this.#at(outer, q);
        const n = [q[6] - q[3], q[7] - q[4], q[8] - q[5]], l = Math.hypot(...n) || 1;
        const to = cam === this.persp ? [cam.position.x - q[0], cam.position.y - q[1], cam.position.z - q[2]] : look.toArray(), m = Math.hypot(...to) || 1;
        const f = (n[0] * to[0] + n[1] * to[1] + n[2] * to[2]) / (l * m), k = f > 0 ? 6 : 3, w = Math.min(1, Math.abs(f) * 5);
        return [0, 1, 2].map((c) => q[c] + (q[k + c] - q[c]) * w);
      });
      pts.forEach((p, i) => seg.push(...p, ...pts[(i + 1) % pts.length]));
    }
    setSegments(this.outline, seg); setSegments(this.outlineHidden, seg);
  }

  #updateGhost() {
    const a = this.attempt, on = !!a && this.options.ghost && !this.inspecting;
    this.ghost.visible = on;
    if (!on) return;
    const ids = a.ids?.length ? a.conn.petals.filter((p) => a.ids.includes(p.id)) : a.conn.petals;
    const idx = [];
    for (const p of ids) for (let i = p.indexStart; i < p.indexStart + p.indexCount; i++) idx.push(a.conn.indices[i]);
    this.ghost.geometry.dispose();
    this.ghost.geometry = new THREE.BufferGeometry();
    this.ghost.geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(a.positions, (x) => Number.isFinite(x) ? x : 0), 3));
    this.ghost.geometry.setIndex(idx);
  }

  /** Soft contact shadow: the mesh is splatted onto a small grid, blurred, and laid under the flower. */
  #updateGround() {
    const P = this.shown, N = 96, size = this.fit.reach * 3.2;
    const floor = this.floor = Math.min(this.floor ?? Infinity, this.fit.min.z - 1.5);
    this.ground.visible = this.options.look !== 'wire' && !this.inspecting;
    if (!this.ground.visible) return;
    let a = new Float32Array(N * N);
    const k = N / size;
    for (let i = 0; i < P.length; i += 3) {
      const x = Math.floor(P[i] * k + N / 2), y = Math.floor(P[i + 1] * k + N / 2);
      if (x > 2 && y > 2 && x < N - 3 && y < N - 3) a[y * N + x] += Math.exp(-(P[i + 2] - floor) / 16);
    }
    let b = new Float32Array(N * N);
    for (let pass = 0; pass < 3; pass++) {
      const r = 4;
      for (const step of [1, N]) {
        b.fill(0);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          let s = 0; const c = step === 1 ? x : y;
          for (let q = Math.max(-r, -c); q <= Math.min(r, N - 1 - c); q++) s += a[y * N + x + q * step];
          b[y * N + x] = s / (2 * r + 1);
        }
        [a, b] = [b, a];
      }
    }
    const scale = 260 / P.length * 24, px = this.groundTex.image.data;
    for (let i = 0; i < N * N; i++) { px[4 * i] = 58; px[4 * i + 1] = 48; px[4 * i + 2] = 42; px[4 * i + 3] = 118 * (1 - Math.exp(-a[i] * scale)); }
    this.groundTex.needsUpdate = true;
    this.ground.scale.set(size, size, 1); this.ground.position.set(0, 0, floor);
  }

  // ---------- camera ----------
  #measureFit(P) {
    const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    let reach = 0;
    for (let i = 0; i < P.length; i += 3) {
      min.x = Math.min(min.x, P[i]); min.y = Math.min(min.y, P[i + 1]); min.z = Math.min(min.z, P[i + 2]);
      max.x = Math.max(max.x, P[i]); max.y = Math.max(max.y, P[i + 1]); max.z = Math.max(max.z, P[i + 2]);
      reach = Math.max(reach, Math.hypot(P[i], P[i + 1]));
    }
    const center = new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5);
    let radius = 0;
    for (let i = 0; i < P.length; i += 3) radius = Math.max(radius, Math.hypot(P[i] - center.x, P[i + 1] - center.y, P[i + 2] - center.z));
    return { min, max, center, radius, reach };
  }
  /** Centre and distance that fit the points into the window when looking along `dir`. */
  #fitAlong(dir, each) {
    const right = new THREE.Vector3().crossVectors(UP, dir); if (right.lengthSq() < 1e-8) right.set(1, 0, 0); right.normalize();
    const up = new THREE.Vector3().crossVectors(dir, right);
    const box = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    const flat = (fn) => each((x, y, z) => fn(x * right.x + y * right.y + z * right.z, x * up.x + y * up.y + z * up.z, x * dir.x + y * dir.y + z * dir.z));
    flat((a, b, c) => { box[0] = Math.min(box[0], a); box[1] = Math.max(box[1], a); box[2] = Math.min(box[2], b); box[3] = Math.max(box[3], b); box[4] = Math.min(box[4], c); box[5] = Math.max(box[5], c); });
    if (!Number.isFinite(box[0])) return null;
    const A = (box[0] + box[1]) / 2, B = (box[2] + box[3]) / 2, C = (box[4] + box[5]) / 2;
    // leave room for the toolbars that float over the view
    const h = this.host.clientHeight || 1, top = Math.min(0.3, (this.insetTop ?? 56) / h), low = 18 / h, room = 1 - top - low, lift = (top - low) / 2;
    const full = Math.tan(FOV * Math.PI / 360), tan = full * room, aspect = this.persp.aspect / room;
    let dist = 0;
    flat((a, b, c) => { dist = Math.max(dist, Math.max(Math.abs(a - A) / (tan * aspect), Math.abs(b - B) / tan) + c - C); });
    dist = Math.max(dist * 1.1, 14);
    const half = Math.max((box[1] - box[0]) / 2 / aspect, (box[3] - box[2]) / 2) * 1.1 / room;
    const center = new THREE.Vector3().addScaledVector(right, A).addScaledVector(up, B).addScaledVector(dir, C);
    return { center, dist, half, up, raise: 2 * lift * full * dist, raiseFlat: 2 * lift * half };
  }
  #direction() {
    const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    if (dir.lengthSq() < 1e-6) dir.set(...VIEWS.exterior.dir);
    return dir.normalize();
  }
  /** Keep the same composition while the flower opens or closes. */
  #follow(from, to) {
    const dir = this.#direction(), all = (P) => (fn) => { for (let i = 0; i < P.length; i += 3) fn(P[i], P[i + 1], P[i + 2]); };
    const a = this.#fitAlong(dir, all(from)), b = this.#fitAlong(dir, all(to)), cam = this.camera;
    if (!a || !b) return;
    const arm = new THREE.Vector3().subVectors(cam.position, this.controls.target);
    const flat = cam === this.ortho, aim = (f) => f.center.clone().addScaledVector(f.up, flat ? f.raiseFlat : f.raise);
    this.controls.target.add(aim(b)).sub(aim(a));
    if (cam === this.persp) arm.multiplyScalar(b.dist / a.dist);
    else { cam.zoom *= a.half / b.half; cam.updateProjectionMatrix(); }
    cam.position.copy(this.controls.target).add(arm);
    this.controls.update();
  }
  /** Fit everything shown (or only the selected petal) in the current direction. */
  frame({ petal = null } = {}) {
    if (!this.bundle || this.held) return false;
    const { conn } = this.bundle, P = this.shown, pick = petal ? conn.petals.findIndex((p) => p.id === petal) : -1;
    const dir = this.#direction(), used = this.geometry.index.array;
    const fit = this.#fitAlong(dir, (fn) => { for (let i = 0; i < used.length; i++) { const v = used[i]; if (pick < 0 || this.owner[v] === pick) fn(P[3 * v], P[3 * v + 1], P[3 * v + 2]); } });
    if (!fit) return false;
    const aim = fit.center.clone().addScaledVector(fit.up, this.camera === this.ortho ? fit.raiseFlat : fit.raise);
    this.controls.target.copy(aim);
    this.persp.position.copy(aim).addScaledVector(dir, fit.dist);
    this.#setOrtho(aim, dir, fit.half);
    this.controls.update(); this.invalidate();
    return true;
  }
  #setOrtho(center, dir, half) {
    this.ortho.position.copy(center).addScaledVector(dir, 300);
    this.orthoHalf = 50; this.ortho.zoom = 50 / half; this.#orthoFrustum();
  }
  #orthoFrustum() {
    const h = this.orthoHalf ?? 50, a = this.persp.aspect;
    Object.assign(this.ortho, { left: -h * a, right: h * a, top: h, bottom: -h }); this.ortho.updateProjectionMatrix();
  }
  setView(name) {
    if (this.held) return false;
    const view = VIEWS[name]; if (!view) return false;
    this.#use(view.ortho ? this.ortho : this.persp);
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3(...view.dir).normalize().multiplyScalar(200));
    return this.frame();
  }
  /** Look straight at the cut surface. */
  faceSection() {
    if (this.held) return false;
    const { n } = planeFrom(this.options.section);
    const dir = new THREE.Vector3(...n); if (Math.abs(dir.z) < 0.9) dir.z += 0.0002; else dir.y -= 0.0002;
    this.camera.position.copy(this.controls.target).add(dir.normalize().multiplyScalar(200));
    return this.frame();
  }
  setProjection(kind) {
    const to = kind === 'orthographic' ? this.ortho : this.persp;
    if (to === this.camera || this.held) return false;
    const target = this.controls.target, dir = new THREE.Vector3().subVectors(this.camera.position, target), dist = dir.length();
    dir.normalize();
    const tan = Math.tan(FOV * Math.PI / 360);
    if (to === this.ortho) this.#setOrtho(target, dir, dist * tan);
    else this.persp.position.copy(target).addScaledVector(dir, (this.orthoHalf / this.ortho.zoom) / tan);
    this.#use(to); this.controls.update(); this.invalidate();
    return true;
  }
  #use(cam) { this.camera = cam; this.controls.object = cam; }
  get projection() { return this.camera === this.ortho ? 'orthographic' : 'perspective'; }
  setHold(on) { this.held = on; this.controls.enabled = !on; }
  cameraState() { return [...this.camera.position.toArray(), ...this.controls.target.toArray(), this.camera.zoom, this.projection === 'perspective' ? 0 : 1]; }
  orbit(azimuth, polar = 0) {
    if (this.held) return;
    const v = new THREE.Vector3().subVectors(this.camera.position, this.controls.target), s = new THREE.Spherical().setFromVector3(new THREE.Vector3(v.x, v.z, -v.y));
    s.theta += azimuth; s.phi = Math.min(Math.PI - 0.01, Math.max(0.01, s.phi + polar));
    const q = new THREE.Vector3().setFromSpherical(s);
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3(q.x, -q.z, q.y));
    this.controls.update(); this.invalidate();
  }
  zoom(factor) {
    if (this.held) return;
    if (this.camera === this.ortho) { this.ortho.zoom *= factor; this.ortho.updateProjectionMatrix(); }
    else this.camera.position.sub(this.controls.target).multiplyScalar(1 / factor).add(this.controls.target);
    this.controls.update(); this.invalidate();
  }

  // ---------- picking ----------
  #pointer() {
    const dom = this.renderer.domElement;
    let down = null, hoverQueued = false;
    dom.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    dom.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5 && e.button === 0) this.onPick?.(this.pick(e.clientX, e.clientY));
      down = null;
    });
    dom.addEventListener('pointermove', (e) => {
      if (e.buttons || hoverQueued || e.pointerType === 'touch') return;
      hoverQueued = true;
      requestAnimationFrame(() => { hoverQueued = false; this.onHover?.(this.pick(e.clientX, e.clientY)); });
    });
    dom.addEventListener('pointerleave', () => this.onHover?.(null));
  }
  pick(clientX, clientY) {
    if (!this.bundle) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = this.ray ??= new THREE.Raycaster();
    this.camera.updateMatrixWorld();
    ray.setFromCamera(ndc, this.camera);
    if (this.camera === this.ortho) ray.ray.origin.addScaledVector(ray.ray.direction, -500);
    const hit = ray.intersectObject(this.mesh, false)[0];
    return hit ? this.bundle.conn.petals[this.owner[hit.face.a]]?.id ?? null : null;
  }

  // ---------- drawing ----------
  resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.persp.aspect = w / h; this.persp.updateProjectionMatrix(); this.#orthoFrustum();
    this.invalidate();
  }
  invalidate() {
    this.dirty = true;
    if (!this.autoDraw || this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; if (this.autoDraw && this.dirty) this.draw(); });
  }
  draw() {
    const start = performance.now();
    this.dirty = false;
    const cam = this.camera, f = this.fit;
    if (f) {
      const span = f.radius * (this.options.explode.on ? 4 : 2.4) + 40, d = cam.position.distanceTo(f.center);
      cam.near = cam === this.persp ? Math.max(0.5, d - span) : 300 - span - 200; cam.far = d + span + 60;
      cam.updateProjectionMatrix();
      this.key.target.position.copy(f.center); this.key.position.copy(f.center).add(new THREE.Vector3(55, -75, 120));
      const s = f.radius * (this.options.explode.on ? 2.2 : 1.1), sc = this.key.shadow.camera;
      Object.assign(sc, { left: -s, right: s, top: s, bottom: -s, near: Math.max(1, 150 - s * 1.6), far: 160 + s * 1.6 }); sc.updateProjectionMatrix();
    }
    const n = cam.near, far = cam.far;
    for (const line of this.lines) {
      const { bias, nudge } = line.userData;
      if (cam === this.persp) bias.value.set((2 * far * n) / (far - n) * nudge, 0); else bias.value.set(0, (2 / (far - n)) * nudge);
    }
    this.#updateOutline();
    this.renderer.render(this.scene, cam);
    this.#placeLabels();
    this.frames++;
    this.lastDrawMs = performance.now() - start;
  }
  #placeLabels() {
    if (!this.labelNodes?.length) return;
    const w = this.host.clientWidth, h = this.host.clientHeight, v = new THREE.Vector3();
    // the selected petal first, then outer to inner; labels that would overlap are left out
    const taken = [], order = [...this.labelNodes].sort((a, b) => (b.p.id === this.options.selected) - (a.p.id === this.options.selected));
    for (const { p, node } of order) {
      v.set(...this.tipPoint(p)).project(this.camera);
      const x = ((v.x + 1) / 2) * w, y = ((1 - v.y) / 2) * h - 14;
      const free = !taken.some((q) => Math.abs(q[0] - x) < 38 && Math.abs(q[1] - y) < 17);
      if (free) taken.push([x, y]);
      node.style.visibility = free ? '' : 'hidden';
      node.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
  }
  /** Finish all queued work on the graphics side, for honest timings. */
  finish() { const gl = this.renderer.getContext(); const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; }
}

function nearestIn(rest, v, { vertexStart, vertexCount }) {
  let best = vertexStart, d = Infinity;
  for (let i = vertexStart; i < vertexStart + vertexCount; i++) { const e = (rest[3 * i] - rest[3 * v]) ** 2 + (rest[3 * i + 1] - rest[3 * v + 1]) ** 2; if (e < d) { d = e; best = i; } }
  return best;
}
function put(geometry, name, array, size) {
  const a = geometry.getAttribute(name);
  if (a && a.array.length === array.length && a.itemSize === size) { if (a.array !== array) a.array.set(array); a.needsUpdate = true; }
  else geometry.setAttribute(name, new THREE.BufferAttribute(array === undefined ? new Float32Array(0) : array.slice(), size));
}
function setSegments(line, flat) {
  if (!flat.length) { line.visible = false; return; }
  line.geometry.dispose();
  line.geometry = new LineSegmentsGeometry();
  line.geometry.setPositions(flat);
  if (line.userData.dashed) line.computeLineDistances();
}
/** Area-weighted vertex normals from the exact positions. */
function vertexNormals(P, T) {
  const N = new Float32Array(P.length);
  for (let t = 0; t < T.length; t += 3) {
    const a = 3 * T[t], b = 3 * T[t + 1], c = 3 * T[t + 2];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { N[i] += x; N[i + 1] += y; N[i + 2] += z; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}
