// Display copies of the core meshes. Buffers are allocated once per topology
// and rewritten in place; the core's Float64 positions are never modified.
import * as THREE from 'three';
import { COLOR } from './theme.js';
import { widthAt } from '../core/index.js';

const color = (c) => new THREE.Color(c);

// ---- leaf surface shading ------------------------------------------------------
// One set of uniforms drives every leaf copy, so marks, contact, regions and the
// hovered station always agree between the solid leaf, the ghost and the insets.
export const leafUniforms = {
  uFront: { value: color(COLOR.front) }, uBack: { value: color(COLOR.back) }, uLeft: { value: color(COLOR.left) }, uRight: { value: color(COLOR.right) },
  uContactColor: { value: color(COLOR.contact) }, uRegionColor: { value: color(COLOR.region) }, uHoverColor: { value: color(COLOR.hover) },
  uTint: { value: 1 }, uEdges: { value: 1 }, uMarks: { value: 1 }, uHeat: { value: 0 }, uHeatMax: { value: 0.12 },
  uRegion: { value: new THREE.Vector2(0, 0) }, uRegionKind: { value: 0 }, uHover: { value: -1 }, uPaper: { value: 0 },
};
const VERT_HEAD = /* glsl */`
attribute vec4 aSurf; attribute float aStretch;
varying vec4 vSurf; varying float vStretch;
`;
const FRAG_HEAD = /* glsl */`
varying vec4 vSurf; varying float vStretch;
uniform vec3 uFront, uBack, uLeft, uRight, uContactColor, uRegionColor, uHoverColor;
uniform float uTint, uEdges, uMarks, uHeat, uHeatMax, uRegionKind, uHover, uPaper, uLength;
uniform vec2 uContact, uRegion;
float lineAt(float d, float w) { float a = max(fwidth(vSurf.x), 1e-5); return 1.0 - smoothstep(w, w + 1.4 * a, abs(d)); }
vec3 leafColor() {
  float s = vSurf.x, w = vSurf.y, half_ = max(vSurf.z, 0.01), part = vSurf.w;
  bool face = part < 1.5;
  vec3 c = (part > 0.5 && part < 1.5) ? mix(uFront, uBack, uTint) : uFront;
  c = mix(c, vec3(0.955, 0.968, 0.98), uPaper);
  if (uHeat > 0.5) {
    float h = clamp(vStretch / uHeatMax, -1.0, 1.0);
    vec3 mid = vec3(0.62, 0.64, 0.63);
    c = h > 0.0 ? mix(mid, vec3(0.72, 0.17, 0.06), pow(h, 0.7)) : mix(mid, vec3(0.03, 0.23, 0.52), pow(-h, 0.7));
  }
  if (uContact.y > uContact.x) {
    float inside = step(uContact.x, s) * step(s, uContact.y);
    c = mix(c, uContactColor, 0.88 * inside);
  }
  if (uMarks > 0.5 && s > 1.0 && s < uLength - 1.0) {
    float k = floor(s / 10.0 + 0.5), major = 1.0 - step(0.5, mod(k, 5.0));
    c = mix(c, uPaper > 0.5 ? uFront : vec3(0.93, 0.96, 0.99), lineAt(s - 10.0 * k, 0.09 + 0.16 * major) * (0.5 + 0.42 * major));
  }
  if (uRegionKind > 0.5 && s >= uRegion.x && s <= uRegion.y) {
    float t = (s - uRegion.x) / max(uRegion.y - uRegion.x, 1e-6), v = abs(w) / half_, k = 0.62;
    if (uRegionKind < 1.5) k = 0.15 + 0.7 * (0.5 - 0.5 * cos(6.28318 * t));
    else if (uRegionKind < 2.5) k = w > 0.0 ? 0.8 * smoothstep(0.5, 0.72, v) : 0.0;
    else if (uRegionKind < 3.5) k = w < 0.0 ? 0.8 * smoothstep(0.5, 0.72, v) : 0.0;
    c = mix(c, uRegionColor, k);
  }
  if (uEdges > 0.5) {
    float band = face ? smoothstep(half_ - 0.85, half_ - 0.6, abs(w)) : 1.0;
    if (part < 3.5) c = mix(c, w > 0.0 ? uLeft : uRight, band);
  }
  if (uHover >= 0.0) c = mix(c, uHoverColor, lineAt(s - uHover, 0.55) * 0.95);
  return c;
}
`;
const uniformsFor = (own) => (shader) => {
  Object.assign(shader.uniforms, leafUniforms, own);
  shader.vertexShader = VERT_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = aSurf; vStretch = aStretch;');
  shader.fragmentShader = FRAG_HEAD + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = leafColor();');
};
export function leafMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0, polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 0.5 });
  m.userData.own = { uContact: { value: new THREE.Vector2(0, 0) }, uLength: { value: 160 } };
  m.onBeforeCompile = uniformsFor(m.userData.own); m.customProgramCacheKey = () => 'leaf';
  return m;
}
/** Translucent copy used for a rejected request. Keeps the hover and region cues. */
export function ghostMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: COLOR.ghost, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, leafUniforms);
    shader.vertexShader = VERT_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = aSurf; vStretch = aStretch;');
    shader.fragmentShader = `varying vec4 vSurf; varying float vStretch; uniform float uHover; uniform vec3 uHoverColor;\n${shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float edge = smoothstep(vSurf.z - 0.8, vSurf.z - 0.5, abs(vSurf.y));
      diffuseColor.a = mix(diffuseColor.a, 0.9, edge);
      if (uHover >= 0.0) { float a = max(fwidth(vSurf.x), 1e-5), h = 1.0 - smoothstep(0.55, 0.55 + 1.4 * a, abs(vSurf.x - uHover)); diffuseColor = mix(diffuseColor, vec4(uHoverColor, 1.0), h); }`)}`;
  };
  m.customProgramCacheKey = () => 'leaf-ghost';
  return m;
}

/** Frozen display topology: split rims so they stay crisp, plus the source vertex of every copy. */
function displayTopology(mesh) {
  const { stations: S, across: A, row, sheet, indices, triangleRegions } = mesh, src = [], part = [];
  for (let v = 0; v < 2 * sheet; v++) { src.push(v); part.push(v < sheet ? 0 : 1); }
  const rim = (count, at, id) => { const base = src.length; for (let k = 0; k < count; k++) for (let g = 0; g < 2; g++) { src.push(g * sheet + at(k)); part.push(id); } return base; };
  const bases = [0, 0, rim(S + 1, (i) => i * row + A, 2), rim(S + 1, (i) => i * row, 3), rim(A + 1, (j) => j, 4), rim(A + 1, (j) => S * row + j, 5)];
  const index = new Uint32Array(indices.length);
  for (let t = 0; t < triangleRegions.length; t++) for (let k = 0; k < 3; k++) {
    const v = indices[3 * t + k], r = triangleRegions[t];
    if (r < 2) { index[3 * t + k] = v; continue; }
    const g = v >= sheet ? 1 : 0, l = v - g * sheet, along = r < 4 ? Math.floor(l / row) : l % row;
    index[3 * t + k] = bases[r] + 2 * along + g;
  }
  const seen = new Set(), wire = [];
  for (let t = 0; t < triangleRegions.length; t++) if (triangleRegions[t] < 2) for (let k = 0; k < 3; k++) {
    const a = index[3 * t + k], b = index[3 * t + (k + 1) % 3], key = a < b ? a * 1e6 + b : b * 1e6 + a;
    if (!seen.has(key)) { seen.add(key); wire.push(a, b); }
  }
  return { key: mesh.topology, src: new Uint32Array(src), part, index, wire: new Uint32Array(wire), bases };
}

const far = new THREE.Sphere(new THREE.Vector3(), 2000);
export class LeafMesh {
  constructor(material, { shadows = true } = {}) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.castShadow = shadows; this.mesh.receiveShadow = shadows; this.mesh.frustumCulled = false;
    this.wire = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#2b5f97', transparent: true, opacity: 0.42 }));
    this.wire.frustumCulled = false; this.wire.visible = false;
    this.group = new THREE.Group(); this.group.add(this.mesh, this.wire);
    this.key = null; this.blade = ''; this.result = null; this.allocations = 0;
  }
  get geometry() { return this.mesh.geometry; }
  #allocate(mesh) {
    this.topo = displayTopology(mesh); this.key = mesh.topology; this.blade = ''; this.allocations++;
    const n = this.topo.src.length, g = new THREE.BufferGeometry(), dyn = (size) => { const a = new THREE.BufferAttribute(new Float32Array(size * n), size); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('position', dyn(3)); g.setAttribute('normal', dyn(3)); g.setAttribute('aSurf', dyn(4)); g.setAttribute('aStretch', dyn(1));
    g.setIndex(new THREE.BufferAttribute(this.topo.index, 1)); g.boundingSphere = far;
    this.mesh.geometry.dispose(); this.mesh.geometry = g;
    const w = new THREE.BufferGeometry(); w.setAttribute('position', g.attributes.position); w.setIndex(new THREE.BufferAttribute(this.topo.wire, 1)); w.boundingSphere = far;
    this.wire.geometry.dispose(); this.wire.geometry = w;
  }
  update(result) {
    if (!result?.mesh) { this.group.visible = false; this.result = null; return; }
    this.group.visible = true;
    if (this.result === result) return;
    this.result = result;
    const m = result.mesh; if (this.key !== m.topology) this.#allocate(m);
    const { position, normal, aSurf, aStretch } = this.geometry.attributes, { src, part, bases } = this.topo, p = m.positions, out = position.array;
    for (let i = 0; i < src.length; i++) { const a = 3 * src[i], b = 3 * i; out[b] = p[a]; out[b + 1] = p[a + 1]; out[b + 2] = p[a + 2]; }
    this.#normals(m, normal.array, bases);
    position.needsUpdate = normal.needsUpdate = true;
    const blade = JSON.stringify(result.fixture.blade);
    if (blade !== this.blade) {
      this.blade = blade; const L = result.fixture.blade.length, half = Array.from({ length: m.stations + 1 }, (_, i) => widthAt(result.fixture.blade, L * i / m.stations) / 2), a = aSurf.array;
      for (let i = 0; i < src.length; i++) { const v = src[i], l = v % m.sheet; a[4 * i] = m.rest[3 * v]; a[4 * i + 1] = m.rest[3 * v + 1]; a[4 * i + 2] = half[Math.floor(l / m.row)]; a[4 * i + 3] = part[i]; }
      aSurf.needsUpdate = true;
    }
    if (leafUniforms.uHeat.value > 0.5) this.stretch(result, aStretch);
    const own = this.mesh.material.userData.own; if (own) own.uLength.value = result.fixture.blade.length;
  }
  stretch(result = this.result, attribute = this.geometry.attributes.aStretch) { // cell values averaged onto vertices
    if (!result?.stretch || !attribute) return;
    const { stations: S, across: A, sheet, row } = result.mesh, f = result.stretch.field, a = attribute.array, { src } = this.topo;
    for (let i = 0; i < src.length; i++) {
      const l = src[i] % sheet, r = Math.floor(l / row), j = l % row; let sum = 0, n = 0;
      for (const x of [r - 1, r]) for (const y of [j - 1, j]) if (x >= 0 && x < S && y >= 0 && y < A) { sum += f[x * A + y]; n++; }
      a[i] = sum / n;
    }
    attribute.needsUpdate = true;
  }
  #normals(m, out, bases) {
    const { stations: S, across: A, row, sheet, positions: p } = m;
    const put = (at, x, y, z) => { const l = Math.sqrt(x * x + y * y + z * z) || 1; out[at] = x / l; out[at + 1] = y / l; out[at + 2] = z / l; };
    const crossTo = (at, a, b, c, d, sign) => { // (b - a) x (d - c)
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[d] - p[c], vy = p[d + 1] - p[c + 1], vz = p[d + 2] - p[c + 2];
      put(at, sign * (uy * vz - uz * vy), sign * (uz * vx - ux * vz), sign * (ux * vy - uy * vx));
    };
    for (let g = 0; g < 2; g++) for (let i = 0; i <= S; i++) for (let j = 0; j <= A; j++) {
      const o = g * sheet, a = o + Math.max(0, i - 1) * row + j, b = o + Math.min(S, i + 1) * row + j, c = o + i * row + Math.max(0, j - 1), d = o + i * row + Math.min(A, j + 1);
      crossTo(3 * (o + i * row + j), 3 * a, 3 * b, 3 * c, 3 * d, g ? -1 : 1);
    }
    for (const [r, j, sign] of [[2, A, 1], [3, 0, -1]]) for (let i = 0; i <= S; i++) for (let g = 0; g < 2; g++) {
      const v = i * row + j; crossTo(3 * (bases[r] + 2 * i + g), 3 * (sheet + v), 3 * v, 3 * (Math.max(0, i - 1) * row + j), 3 * (Math.min(S, i + 1) * row + j), sign);
    }
    for (const [r, i, sign] of [[4, 0, -1], [5, S, 1]]) for (let j = 0; j <= A; j++) for (let g = 0; g < 2; g++) {
      const v = i * row + j; crossTo(3 * (bases[r] + 2 * j + g), 3 * (i * row + Math.max(0, j - 1)), 3 * (i * row + Math.min(A, j + 1)), 3 * (sheet + v), 3 * v, sign);
    }
  }
}

// ---- branch ----------------------------------------------------------------------
const NU = 40, NPHI = 72;
export function branchMaterial(opts = {}) {
  const m = new THREE.MeshStandardMaterial({ color: COLOR.bark, roughness: 0.95, metalness: 0, ...opts });
  m.onBeforeCompile = (shader) => { // quiet bark grain, fixed to the surface
    shader.vertexShader = `attribute vec2 aBark; varying vec2 vBark;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBark = aBark;')}`;
    shader.fragmentShader = `varying vec2 vBark;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float vn(vec2 p, float wrap) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float x1 = mod(i.x + 1.0, wrap), x0 = mod(i.x, wrap);
        return mix(mix(h21(vec2(x0, i.y)), h21(vec2(x1, i.y)), f.x), mix(h21(vec2(x0, i.y + 1.0)), h21(vec2(x1, i.y + 1.0)), f.x), f.y); }
      ${shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        if (vBark.x >= 0.0) { float n = 0.6 * vn(vec2(vBark.x * 34.0, vBark.y * 0.09), 34.0) + 0.4 * vn(vec2(vBark.x * 78.0, vBark.y * 0.24), 78.0); diffuseColor.rgb *= 0.9 + 0.18 * n; }
        else diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.53, 0.43), 0.75) * (0.97 + 0.03 * sin(-vBark.x * 3.2));`)}`;
  };
  m.customProgramCacheKey = () => 'branch';
  return m;
}
export class BranchMesh {
  constructor(material, { shadows = true } = {}) {
    const side = (NU + 1) * NPHI, ring = NPHI + 1, n = side + 2 * ring; this.side = side;
    const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(3 * n), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aBark', new THREE.BufferAttribute(new Float32Array(2 * n), 2));
    this.mesh = new THREE.Mesh(g, material); this.mesh.castShadow = this.mesh.receiveShadow = shadows; this.mesh.frustumCulled = false; g.boundingSphere = far;
    this.wire = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#7d6f61', transparent: true, opacity: 0.45 })); this.wire.visible = false; this.wire.frustumCulled = false;
    this.group = new THREE.Group(); this.group.add(this.mesh, this.wire); this.key = ''; this.core = null;
  }
  update(branch) {
    const key = JSON.stringify(branch.desc); if (key === this.key) return; this.key = key;
    const core = branch.mesh(NU, NPHI), p = core.positions, g = this.mesh.geometry, out = g.attributes.position.array, S = this.side; this.core = core; this.branch = branch;
    out.set(p.subarray(0, 3 * S));
    const caps = [[0, S, p.length / 3 - 2], [NU * NPHI, S + NPHI + 1, p.length / 3 - 1]];
    for (const [from, to, center] of caps) { for (let k = 0; k < 3 * NPHI; k++) out[3 * to + k] = p[3 * from + k]; for (let k = 0; k < 3; k++) out[3 * (to + NPHI) + k] = p[3 * center + k]; }
    if (!g.index) {
      const idx = []; for (let t = 0; t < core.indices.length; t++) { const v = core.indices[t]; let q = v; if (t >= 6 * NU * NPHI) { const tail = v >= NU * NPHI && v !== p.length / 3 - 2 ? 1 : 0; q = v === p.length / 3 - 2 ? S + NPHI : v === p.length / 3 - 1 ? S + NPHI + 1 + NPHI : tail ? S + NPHI + 1 + v - NU * NPHI : S + v; } idx.push(q); }
      g.setIndex(idx);
      const w = []; for (let i = 0; i <= NU; i += 2) for (let j = 0; j < NPHI; j += 3) { const k = i * NPHI; for (let q = 0; q < 3; q++) w.push(k + (j + q) % NPHI, k + (j + q + 1) % NPHI); if (i < NU) for (let q = 0; q < 2; q++) w.push((i + q) * NPHI + j, (i + q + 1) * NPHI + j); }
      this.wire.geometry.setAttribute('position', g.attributes.position); this.wire.geometry.setIndex(w); this.wire.geometry.boundingSphere = far;
    }
    const uv = g.attributes.aBark.array, L = branch.desc.length;
    for (let i = 0; i <= NU; i++) for (let j = 0; j < NPHI; j++) { const v = 2 * (i * NPHI + j); uv[v] = 2 * Math.abs(j / NPHI - 0.5); uv[v + 1] = L * i / NU; }
    for (const [, to] of caps) { for (let j = 0; j < NPHI; j++) uv[2 * (to + j)] = -branch.desc.radius; uv[2 * (to + NPHI)] = -0.01; }
    g.attributes.position.needsUpdate = g.attributes.aBark.needsUpdate = true; g.computeVertexNormals();
    // The seam between first and last column shares vertices, so normals are already continuous.
  }
}

/** 32-bit FNV hash of a display buffer, for before/after checks in a browser. */
export function bufferDigest(array) {
  const u = new Uint32Array(array.buffer, array.byteOffset, array.length); let h = 0x811c9dc5;
  for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
