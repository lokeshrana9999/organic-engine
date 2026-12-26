// Viewport. Reads the solved vertex buffer and nothing else: every view, cut and isolation is the same
// geometry. Parts are separate draw calls with their own texture charts, mapped back to core vertices.
import * as THREE from 'three';
import { OrbitControls } from '../../vendor/three/addons/controls/OrbitControls.js';
import { MAT, PART_OF, INNER, LEAF } from '../core/leafspec.js';
import { wellRows } from '../core/well.js';
import { rowStationsOf } from '../core/leaves.js';
import { spine } from '../core/body.js';

export const PALETTE = {
  study: '#bfb1a8', indigo: '#3d3d68', indigoDeep: '#2b2a5e', vein: '#8fa8d4', powder: '#8db1cd', powderDeep: '#5d8ab6', porcelain: '#f3e9dc', saffron: '#e8a02c', petrol: '#0f4a57', petrolLight: '#2f8290', cut: '#f0e4d3', matte: '#7f93b8',
};
const C = (h) => new THREE.Color(h);
/** Drawn groups: material ids, base colour, vein colour, chart name. */
const GROUPS = {
  skin: { mats: [MAT.skin], color: PALETTE.indigo, vein: PALETTE.vein, rough: 0.94, sheen: 0.16 },
  'S-L': { mats: [10, 13], color: PALETTE.indigo, vein: PALETTE.vein, rough: 0.94, sheen: 0.16 }, 'S-R': { mats: [20, 23], color: PALETTE.indigo, vein: PALETTE.vein, rough: 0.94, sheen: 0.16 },
  'S-L in': { mats: [11, 12, 14], color: '#56638f', vein: PALETTE.vein, rough: 0.9, sheen: 0.3 }, 'S-R in': { mats: [21, 22, 24], color: '#56638f', vein: PALETTE.vein, rough: 0.9, sheen: 0.3 },
  bed: { mats: [MAT.bed, MAT.rim], color: '#3b5878', vein: PALETTE.vein, rough: 0.8, sheen: 0.2 },
  well: { mats: [MAT.well, MAT.end], color: PALETTE.petrol, vein: '#4fa6b0', rough: 0.55, sheen: 0 },
  germ: { mats: [MAT.germ], color: PALETTE.saffron, vein: '#fff', rough: 0.55, sheen: 0 },
  'S-H': { mats: [30], color: PALETTE.indigo, vein: PALETTE.vein, rough: 0.94, sheen: 0.16 },
  ...Object.fromEntries(INNER.map((id) => [id, { mats: [LEAF[id] && MAT[id]], color: id === 'R-1' ? '#9dbfda' : PALETTE.powder, vein: '#c3dcf0', rough: 0.74, sheen: 0.25 }])),
};
export const GROUP_PART = Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, PART_OF[g.mats[0]]]));

/** Chart coordinates and margin weight of every core vertex, once per topology. */
function charts(T) {
  const n = T.nV, uv = new Float32Array(2 * n), edge = new Float32Array(n).fill(9), flat = new Set(), set = (v, a, b) => { uv[2 * v] = a; uv[2 * v + 1] = b; };
  for (const [v, i, j] of T.skin) { const [s, th] = T.address(i, j); set(v, s / spine.S, th / (2 * Math.PI) + 0.5); }
  T.soles.forEach((s, i) => { s.rings.slice(1).flat().concat(s.centre).forEach((v) => set(v, i ? 1 : 0, 0.5)); });
  const { nf, nl, nb, SR } = T.rowsOf, lobeUV = new Map();
  for (let r = 0; r <= SR; r++) for (let k = 0; k < T.M; k++) { const v = T.shelter[r][k], left = k >= T.rear && k <= T.front, kk = left ? k : (T.M / 2 - k + T.M) % T.M, q = [(T.front - kk) / (T.front - T.rear), r <= SR / 2 ? r / nf : (SR - r) / nf]; if (r > 0 && r < SR) set(v, ...q); lobeUV.set(v, q); const m = Math.abs(r - SR / 2); edge[v] = Math.min(edge[v], m <= nb / 2 + nl ? 0 : 3); }
  T.bed.forEach((R, r) => R.forEach((v, k) => { if (r) set(v, k / T.M, r / T.nBed); }));
  const rows = wellRows(T.nW); T.wall.forEach((R, r) => R.forEach((v, k) => { set(v, rows[r], (((0.5 - k / T.M) % 1) + 1) % 1); })); // material direction of the duct
  T.patch.forEach((R) => R.forEach((v) => { if (v >= 0 && uv[2 * v] === 0) set(v, 1, 0.25); }));
  for (const id of [...INNER, 'S-H']) { const L = T.leaves[id], us = rowStationsOf(L.rows); for (let r = 0; r <= L.rows; r++) { const c = L.cols[r]; for (let j = 0; j <= c; j++) { const e = (2 * j) / c - 1, m = Math.abs(e), x = Math.sign(e) * (1 - (1 - m) ** 1.4), f = L.front[r][j], b = L.back[r][j]; if (r) { set(f, us[r], (x + 1) / 2); if (b !== f) set(b, us[r], (x + 1) / 2); } } } for (const v of (id === 'S-H' ? L.front : L.back).flat()) flat.add(v); }
  return { uv, edge, lobeUV, flat };
}

/** Splits the core index into drawn groups; a vertex is doubled where a periodic chart wraps. */
function buildDraw(T, tri) {
  const ch = charts(T), out = {}, matOf = T.materials; const which = new Map(); for (const [k, g] of Object.entries(GROUPS)) for (const m of g.mats) which.set(m, k);
  const acc = {}; for (const k of Object.keys(GROUPS)) acc[k] = { map: new Map(), core: [], uv: [], edge: [], raised: [], idx: [], tri: [] };
  for (let t = 0; t < matOf.length; t++) {
    const k = which.get(matOf[t]), A = acc[k], v = [tri[3 * t], tri[3 * t + 1], tri[3 * t + 2]], lobe = k.startsWith('S-L') || k.startsWith('S-R');
    const q = v.map((x) => (lobe && ch.lobeUV.has(x) ? ch.lobeUV.get(x) : [ch.uv[2 * x], ch.uv[2 * x + 1]])), hi = Math.max(q[0][1], q[1][1], q[2][1]), hu = Math.max(q[0][0], q[1][0], q[2][0]);
    for (let c = 0; c < 3; c++) { let [a, b] = q[c]; let w = 0; if (!lobe && (k === 'skin' || k === 'well') && hi - b > 0.5) { b += 1; w = 1; } if (k === 'bed' && hu - a > 0.5) { a += 1; w = 1; } const key = v[c] * 2 + w; let i = A.map.get(key); if (i === undefined) { i = A.core.length; A.map.set(key, i); A.core.push(v[c]); A.uv.push(a, b); A.raised.push(ch.flat.has(v[c]) || k.endsWith(' in') ? 0 : 1); A.edge.push(lobe ? ch.edge[v[c]] : 9); } A.idx.push(i); }
    A.tri.push(t);
  }
  for (const [k, A] of Object.entries(acc)) out[k] = { core: Uint32Array.from(A.core), uv: Float32Array.from(A.uv), edge: Float32Array.from(A.edge), raised: Float32Array.from(A.raised), index: Uint32Array.from(A.idx), tri: Uint32Array.from(A.tri) };
  return out;
}

const GRAIN = /* glsl */`
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}`;

const CURVE = 'uniform float uCurveOn;uniform float uCurveY[33];uniform vec2 uCurveX;float curveY(float x){float t=clamp((x-uCurveX.x)/(uCurveX.y-uCurveX.x),0.,1.)*32.;int i=int(min(31.,floor(t)));return mix(uCurveY[i],uCurveY[i+1],t-float(i));}';
function material(g, uniforms) {
  const m = new THREE.MeshPhysicalMaterial({ color: C(g.color), roughness: g.rough, metalness: 0, sheen: g.sheen, sheenRoughness: 0.55, sheenColor: C('#a8b6e8'), side: THREE.FrontSide, envMapIntensity: 0.7 });
  m.userData = { base: C(g.color), vein: C(g.vein), group: g };
  const own = { uHeight: { value: null }, uHas: { value: 0 }, uScale: { value: 1 }, uTint: { value: 1 }, uVein: { value: C(g.vein) }, uPorc: { value: C(PALETTE.porcelain) }, uGrain: { value: g.rough > 0.6 ? 1 : 0.25 }, uTrack: { value: C('#ffb02e') }, uTrackOn: { value: 0 }, uDim: { value: 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aEdge;attribute float aRaised;varying float vRaised;attribute vec3 aRest;varying vec3 vPos;varying float vEdge;varying vec3 vRest;varying vec2 vUvC;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPos=position;vEdge=aEdge;vRaised=aRaised;vRest=aRest;vUvC=uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vPos;${CURVE}varying float vEdge;varying vec3 vRest;varying vec2 vUvC;uniform sampler2D uHeight;uniform float uHas,uGrain,uMatte,uTrackOn,uDim;uniform vec3 uVein,uPorc,uMatteColor,uTrack;varying float vRaised;uniform float uScale,uTint;${GRAIN}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(uCurveOn>.5&&vPos.y<curveY(vPos.x))discard;').replace('#include <color_fragment>', `#include <color_fragment>
        float hgt = uHas>.5 ? texture2D(uHeight, vUvC).r / uScale : 0.;
        float body = vn(vRest*.05)*.5+vn(vRest*.13)*.3+vn(vRest*.9)*.2;
        float px = length(fwidth(vRest)); float fleck = mix(vn(vRest*2.6),.5,smoothstep(.25,.8,px))*.6+mix(vn(vRest*1.15),.5,smoothstep(.6,1.8,px))*.6;
                        diffuseColor.rgb *= mix(.9,1.09,body)*mix(1.,.8+.34*fleck,uGrain);
        diffuseColor.rgb = mix(diffuseColor.rgb, uVein, smoothstep(.12,.8,hgt)*mix(.45,.78,vRaised)*uTint);
        diffuseColor.rgb *= 1.-.35*smoothstep(.1,.9,-hgt);
        float ed = 1.-smoothstep(.8,1.35,vEdge); // porcelain margin, about a millimetre wide on every leaf
        diffuseColor.rgb = mix(diffuseColor.rgb, uPorc, ed);
        diffuseColor.rgb = mix(diffuseColor.rgb, uMatteColor, uMatte);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(uTrack, vec3(1.,.93,.75), .35*step(.5,fract(vUvC.x*8.))), uTrackOn);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72,.68,.66), uDim);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uHas>.5 && vRaised>.5) { vec2 ux=dFdx(vUvC), uy=dFdy(vUvC); float h0=texture2D(uHeight,vUvC).r; vec2 dH=vec2(texture2D(uHeight,vUvC+ux).r-h0, texture2D(uHeight,vUvC+uy).r-h0); // slope of the same height function that moves the mesh, at true scale
                          vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition), r1=cross(sy,normal), r2=cross(normal,sx); float det=dot(sx,r1)*faceDirection; normal=normalize(abs(det)*normal-sign(det)*(dH.x*r1+dH.y*r2)); }
                        { float px=length(fwidth(vRest)); vec3 g=vec3(0.); for(int o=0;o<2;o++){ float k=o==0?1.25:3.1; float fade=1.-smoothstep(.35/k,1.5/k,px); if(fade<=0.)continue; vec3 q=vRest*k; float e=.35,n0=vn(q)+.6*vn(q*2.3); g+=fade*(vec3(vn(q+vec3(e,0,0))+.6*vn(q*2.3+vec3(e,0,0)),vn(q+vec3(0,e,0))+.6*vn(q*2.3+vec3(0,e,0)),vn(q+vec3(0,0,e))+.6*vn(q*2.3+vec3(0,0,e)))-n0); } normal=normalize(normal-.3*uGrain*(g-dot(g,normal)*normal)); }`);
  };
  m.userData.own = own; return m;
}

export class View {
  constructor(canvas) {
    this.canvas = canvas; const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, preserveDrawingBuffer: true });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.0; r.localClippingEnabled = true; r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.scene = new THREE.Scene(); this.scene.background = C(PALETTE.study);
    this.camera = new THREE.PerspectiveCamera(24, 1, 20, 4000); this.camera.up.set(0, 0, 1); this.controls = new OrbitControls(this.camera, canvas); this.controls.enableDamping = true; this.controls.dampingFactor = 0.09; this.controls.maxDistance = 2200; this.controls.minDistance = 90; this.stale = 4; this.controls.addEventListener('change', () => this.invalidate()); this.controls.addEventListener('start', () => { this.named = null; this.want = null; });
    this.uniforms = { uCurveOn: { value: 0 }, uCurveY: { value: new Float32Array(33) }, uCurveX: { value: new THREE.Vector2(-160, 160) }, uMatte: { value: 0 }, uMatteColor: { value: C(PALETTE.matte) } };
    this.#lights(); this.#ground(); this.root = new THREE.Group(); this.scene.add(this.root); this.overlay = new THREE.Group(); this.scene.add(this.overlay);
    this.meshes = {}; this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); this.cut = null; this.hidden = new Set(); this.wire = false; this.frameNo = 0; this.onFrame = null; this.setCamera('front', true);
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement); this.resize();
    const loop = (t) => { this.raf = requestAnimationFrame(loop); this.#tick(t); }; this.raf = requestAnimationFrame(loop);
  }
  #lights() {
    const env = new THREE.Scene(), box = (c, i, s, p) => { const m = new THREE.Mesh(new THREE.BoxGeometry(...s), new THREE.MeshBasicMaterial({ color: C(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(...p); env.add(m); };
    env.background = C('#8f8580'); box('#fff4e6', 9, [6, 1, 6], [-6, -8, 9]); box('#cfdcff', 4, [1, 8, 6], [11, 2, 4]); box('#ffffff', 5, [8, 8, 0.5], [0, 0, 13]); box('#6b5f5a', 1, [30, 30, 0.5], [0, 0, -6]);
    const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(env, 0.05).texture;
    const key = this.key = new THREE.DirectionalLight('#fff1e0', 2.3); key.position.set(-230, -330, 520); key.target.position.set(0, 0, 90); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 1.1; key.shadow.radius = 7;
    Object.assign(key.shadow.camera, { left: -260, right: 260, top: 240, bottom: -200, near: 100, far: 1200 }); this.scene.add(key, key.target);
    const fill = new THREE.DirectionalLight('#d5dcff', 0.8); fill.position.set(400, -200, 160); this.scene.add(fill); const rim = new THREE.DirectionalLight('#e4e8ff', 1.3); rim.position.set(120, 420, 330); this.scene.add(rim); this.scene.add(new THREE.HemisphereLight('#f7f1ec', '#a8968e', 1.55));
  }
  #ground() {
    const g = new THREE.CircleGeometry(1400, 96), m = new THREE.ShadowMaterial({ opacity: 0.2, color: '#4a3434' }), s = new THREE.Mesh(g, m); s.receiveShadow = true; s.position.z = -0.15; this.floor = s; this.scene.add(s);
    // Soft contact shade under each sole, following the measured pad position and height.
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), q = x.createRadialGradient(64, 64, 6, 64, 64, 62); q.addColorStop(0, 'rgba(48,32,38,.62)'); q.addColorStop(0.55, 'rgba(48,32,38,.34)'); q.addColorStop(1, 'rgba(48,32,38,0)'); x.fillStyle = q; x.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c); this.contact = [0, 1].map(() => { const k = new THREE.Mesh(new THREE.PlaneGeometry(150, 142), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })); k.position.z = -0.1; k.renderOrder = -1; this.scene.add(k); return k; });
  }
  /** Draw buffers for a topology. */
  bind(T, tri) {
    if (this.boundT === T && this.boundTri === tri) return; for (const m of Object.values(this.meshes)) { this.root.remove(m); m.geometry.dispose(); m.material.dispose(); }
    this.boundT = T; this.boundTri = tri; this.draw = buildDraw(T, tri); this.meshes = {}; this.rest = null;
    for (const [k, d] of Object.entries(this.draw)) { const g = new THREE.BufferGeometry(), n = d.core.length; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * n), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(3 * n), 3)); g.setAttribute('aRest', new THREE.BufferAttribute(new Float32Array(3 * n), 3)); g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2)); g.setAttribute('aEdge', new THREE.BufferAttribute(d.edge, 1)); g.setAttribute('aRaised', new THREE.BufferAttribute(d.raised, 1)); g.setIndex(new THREE.BufferAttribute(d.index, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 110), 420); const m = new THREE.Mesh(g, material(GROUPS[k], this.uniforms)); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.userData.group = k; this.meshes[k] = m; this.root.add(m); if (this.heights?.[k]) this.#setHeight(k); }
    const g = new THREE.BufferGeometry(); this.corePos = new THREE.BufferAttribute(new Float32Array(3 * T.nV), 3); g.setAttribute('position', this.corePos); g.setIndex(new THREE.BufferAttribute(tri, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 110), 420);
    if (this.stencil) this.root.remove(...this.stencil); const mk = (side, op) => { const s = new THREE.MeshBasicMaterial({ side, depthWrite: false, depthTest: false, colorWrite: false, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilFail: op, stencilZFail: op, stencilZPass: op, clippingPlanes: [this.plane] }), m = new THREE.Mesh(g, s); s.onBeforeCompile = (q) => { Object.assign(q.uniforms, this.uniforms); q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPos=position;'); q.fragmentShader = q.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vPos;${CURVE}`).replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(uCurveOn>.5&&vPos.y<curveY(vPos.x))discard;'); }; m.renderOrder = 1; m.visible = false; m.frustumCulled = false; this.root.add(m); return m; };
    this.stencil = [mk(THREE.BackSide, THREE.IncrementWrapStencilOp), mk(THREE.FrontSide, THREE.DecrementWrapStencilOp)]; this.applyLook();
  }
  update(T, tri, X, N, restX) {
    this.bind(T, tri); this.X = X; this.N = N; this.invalidate();
    for (const [k, d] of Object.entries(this.draw)) { const g = this.meshes[k].geometry, p = g.attributes.position.array, n = g.attributes.normal.array, c = d.core; for (let i = 0; i < c.length; i++) { const v = 3 * c[i], o = 3 * i; p[o] = X[v]; p[o + 1] = X[v + 1]; p[o + 2] = X[v + 2]; n[o] = N[v]; n[o + 1] = N[v + 1]; n[o + 2] = N[v + 2]; } g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true; if (restX && this.rest !== restX) { const r = g.attributes.aRest.array; for (let i = 0; i < c.length; i++) { const v = 3 * c[i], o = 3 * i; r[o] = restX[v]; r[o + 1] = restX[v + 1]; r[o + 2] = restX[v + 2]; } g.attributes.aRest.needsUpdate = true; } }
    if (restX && this.rest !== restX) this.#margins(restX); if (restX) this.rest = restX; this.corePos.array.set(X); this.corePos.needsUpdate = true; if (this.cut) this.#outline(); this.#aim(); if (!this.seen) { this.seen = true; this.#settle(); }
  }
  /** Distance of every leaf vertex to its free margin along the blade, in mm. */
  #margins(X) {
    const T = this.boundT, d = new Float32Array(T.nV).fill(9), gap = (a, b) => Math.hypot(X[3 * a] - X[3 * b], X[3 * a + 1] - X[3 * b + 1], X[3 * a + 2] - X[3 * b + 2]);
    for (const id of [...INNER, 'S-H']) { const L = T.leaves[id]; for (const F of [L.front, L.back]) for (let r = 2; r <= L.rows; r++) { const c = L.cols[r], q = new Float32Array(c + 1); for (let j = 1; j <= c; j++) q[j] = q[j - 1] + gap(F[r][j], F[r][j - 1]); let tip = 0; for (let k = r; k < L.rows && tip < 9; k++) tip += gap(F[k][L.cols[k] / 2], F[k + 1][L.cols[k + 1] / 2]); for (let j = 0; j <= c; j++) d[F[r][j]] = Math.min(9, q[j], q[c] - q[j], tip); } const g = this.meshes[id].geometry.attributes.aEdge, core = this.draw[id].core; for (let i = 0; i < core.length; i++) g.array[i] = d[core[i]]; g.needsUpdate = true; }
  }
  setPads(pads) { this.contact.forEach((c, i) => { const p = pads[i], h = Math.max(0, p[2]); c.position.x = p[0]; c.position.y = p[1]; c.material.opacity = Math.max(0, 1 - h / 40) * 0.9; c.scale.setScalar(1 + h / 90); }); }
  /** heights: { group: {data: Float32Array normalised by strength, w, h} } */
  setHeights(heights) { this.heights = heights; for (const k of Object.keys(this.meshes)) this.#setHeight(k); }
  /** One chart: { data: Float32Array in mm, w, h, scale } or null for none. */
  setHeight(k, map) { this.heights = { ...this.heights, [k]: map }; if (this.meshes[k]) this.#setHeight(k); }
  #setHeight(k) {
    const h = this.heights[k], o = this.meshes[k].material.userData.own; o.uHeight.value?.dispose?.(); if (!h) { o.uHas.value = 0; o.uHeight.value = null; return; }
    if (!h.mips) { h.mips = [{ data: h.data, width: h.w, height: h.h }]; for (let a = h.mips[0]; a.width > 1 || a.height > 1;) { const w = Math.max(1, a.width >> 1), q = Math.max(1, a.height >> 1), d = new Float32Array(w * q); for (let j = 0; j < q; j++) for (let i = 0; i < w; i++) { const x0 = Math.min(a.width - 1, 2 * i), x1 = Math.min(a.width - 1, 2 * i + 1), y0 = Math.min(a.height - 1, 2 * j) * a.width, y1 = Math.min(a.height - 1, 2 * j + 1) * a.width; d[j * w + i] = (a.data[y0 + x0] + a.data[y0 + x1] + a.data[y1 + x0] + a.data[y1 + x1]) / 4; } h.mips.push(a = { data: d, width: w, height: q }); } }
    const t = new THREE.DataTexture(h.data, h.w, h.h, THREE.RedFormat, THREE.FloatType); t.mipmaps = h.mips; t.generateMipmaps = false; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; o.uHeight.value = t; o.uHas.value = 1; o.uScale.value = h.scale; o.uTint.value = h.tint ?? 1; this.invalidate();
  }

  // --- looks
  setMatte(on) { this.invalidate(); this.uniforms.uMatte.value = on ? 1 : 0; }
  setWire(on) { this.wire = on; this.applyLook(); }
  isolate(id) { this.isolated = id; this.applyLook(); }
  track(id) { this.tracked = id; this.applyLook(); }
  applyLook() { this.invalidate(); for (const [k, m] of Object.entries(this.meshes)) { const part = GROUP_PART[k], own = m.material.userData.own; m.visible = !this.isolated || part === this.isolated; m.material.wireframe = this.wire; own.uTrackOn.value = this.tracked && part === this.tracked ? 1 : 0; const c = !!this.cut; m.material.clippingPlanes = c ? [this.plane] : null; m.material.clipShadows = false; m.material.side = c ? THREE.DoubleSide : THREE.FrontSide; } }
  /** Section plane through point p with normal n; material on the +n side is removed. */
  setCut(cut) {
    this.cut = cut; const on = !!cut, curved = !!cut?.curve, U = this.uniforms;
    if (on && !this.cap) {
      const op = THREE.ReplaceStencilOp, m = () => new THREE.MeshStandardMaterial({ color: C(PALETTE.cut), roughness: 0.95, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: op, stencilZFail: op, stencilZPass: op });
      this.cap = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), m()); this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 32, 1), m()); for (const c of [this.cap, this.sheet]) { c.renderOrder = 1.1; c.frustumCulled = false; c.onAfterRender = (r) => r.clearStencil(); this.scene.add(c); }
      this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true })); this.lines.frustumCulled = false; this.lines.renderOrder = 3; this.scene.add(this.lines);
    }
    U.uCurveOn.value = curved ? 1 : 0;
    if (curved) { U.uCurveY.value.set(cut.curve); U.uCurveX.value.set(...cut.x); this.plane.set(new THREE.Vector3(0, 0, 1), 1e5); const p = this.sheet.geometry.attributes.position; for (let i = 0; i <= 32; i++) for (let j = 0; j < 2; j++) p.setXYZ(j * 33 + i, i === 0 ? -400 : i === 32 ? 400 : cut.x[0] + ((cut.x[1] - cut.x[0]) * i) / 32, cut.curve[i], j ? -60 : 320); p.needsUpdate = true; this.sheet.geometry.computeVertexNormals(); }
    else if (on) { const n = new THREE.Vector3(...cut.n).normalize(); this.plane.setFromNormalAndCoplanarPoint(n.clone().negate(), new THREE.Vector3(...cut.p)); this.cap.position.set(...cut.p); this.cap.lookAt(new THREE.Vector3(...cut.p).add(n)); }
    if (this.cap) { this.cap.visible = on && !curved && !this.isolated; this.sheet.visible = curved && !this.isolated; this.lines.visible = on; } this.stencil?.forEach((m) => { m.visible = on && !this.isolated; });
    for (const m of Object.values(this.meshes)) m.renderOrder = on ? 2 : 0; this.applyLook(); if (on) this.#outline();
  }
  /** True section outlines: every solved triangle that straddles the cut contributes one segment. */
  #outline() {
    const { p, n, curve, x } = this.cut, X = this.X, I = this.boundTri, M = this.boundT.materials, seg = [], col = []; if (!X) return; let f, a = [0, -1, 0];
    if (curve) f = (v) => { const t = Math.min(1, Math.max(0, (X[v] - x[0]) / (x[1] - x[0]))) * 32, i = Math.min(31, Math.floor(t)); return curve[i] + (t - i) * (curve[i + 1] - curve[i]) - X[v + 1]; };
    else { const l = Math.hypot(...n); a = n.map((q) => q / l); const d0 = a[0] * p[0] + a[1] * p[1] + a[2] * p[2]; f = (v) => a[0] * X[v] + a[1] * X[v + 1] + a[2] * X[v + 2] - d0; }
    const colour = (m) => { const id = PART_OF[m]; return id === 'R-1' ? C('#e07b1f') : id === 'body' ? C('#2b2a5e') : id === 'well' ? C('#0f4a57') : id.startsWith('S') ? C('#3a3f8f') : C('#4d7eab'); };
    for (let t = 0; t < I.length; t += 3) { const v = [3 * I[t], 3 * I[t + 1], 3 * I[t + 2]], d = v.map(f); if ((d[0] > 0 && d[1] > 0 && d[2] > 0) || (d[0] <= 0 && d[1] <= 0 && d[2] <= 0)) continue; const pts = []; for (let k = 0; k < 3; k++) { const j = (k + 1) % 3; if (d[k] > 0 !== d[j] > 0) { const w = d[k] / (d[k] - d[j]); pts.push([0, 1, 2].map((q) => X[v[k] + q] + w * (X[v[j] + q] - X[v[k] + q]) + a[q] * 0.12)); } } if (pts.length === 2) { seg.push(...pts[0], ...pts[1]); const c = colour(M[t / 3]); col.push(c.r, c.g, c.b, c.r, c.g, c.b); } }
    this.lines.geometry.dispose(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); this.lines.geometry = g; this.outlineSegments = seg.length / 6;
  }
  // --- camera
  static CAMERAS = { front: [[-60, -830, 250], [-6, 0, 104]], three: [[-470, -690, 390], [-6, 0, 106]], rear: [[0, 850, 250], [0, 0, 104]], left: [[-760, -60, 180], [0, 0, 112]], right: [[760, -60, 180], [0, 0, 112]], over: [[0, -180, 800], [0, 0, 120]], under: [[-150, -560, -260], [0, 0, 90]], graze: [[-640, -480, 60], [-6, 0, 112]], rearleft: [[-520, 560, 230], [-20, 0, 105]] };
  /** Named views keep their direction and ease their distance so the whole solved shape stays in frame, until the user moves the camera. */
  setCamera(name, now = false) { this.cameraName = this.named = name; this.#aim(); if (now || !this.X) this.#settle(); }
  flyTo(p, t) { this.named = null; this.want = { p: new THREE.Vector3(...p), t: new THREE.Vector3(...t) }; }
  #settle() { if (!this.want) return; this.camera.position.copy(this.want.p); this.controls.target.copy(this.want.t); this.controls.update(); this.want = null; }
  #aim() {
    if (!this.named) return; const [p, t] = View.CAMERAS[this.named], T = new THREE.Vector3(...t), v = new THREE.Vector3(...p).sub(T), D0 = v.length(); v.normalize();
    if (!this.X) { this.want = { p: new THREE.Vector3(...p), t: T }; return; }
    const r = new THREE.Vector3(0, 0, 1).cross(v).normalize(), u = v.clone().cross(r), X = this.X, tv = Math.tan((this.camera.fov * Math.PI) / 360) * 0.8, th = Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect * 0.86; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; const S = [];
    for (let i = 0; i < X.length; i += 111) { const x = X[i] - T.x, y = X[i + 1] - T.y, z = X[i + 2] - T.z, a = x * r.x + y * r.y + z * r.z, b = x * u.x + y * u.y + z * u.z; S.push(a, b, x * v.x + y * v.y + z * v.z); a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const ma = (a0 + a1) / 2, mb = (b0 + b1) / 2; let D = 620; for (let i = 0; i < S.length; i += 3) D = Math.max(D, S[i + 2] + Math.abs(S[i] - ma) / th, S[i + 2] + Math.abs(S[i + 1] - mb) / tv);
    void D0; T.addScaledVector(r, ma).addScaledVector(u, mb); this.want = { p: T.clone().addScaledVector(v, D), t: T };
  }
  state() { return [this.camera.position.toArray().map((x) => +x.toFixed(2)), this.controls.target.toArray().map((x) => +x.toFixed(2))]; }
  /** Unit direction from the scene to the camera, for drags in the screen plane. */
  facing() { return this.camera.position.clone().sub(this.controls.target).normalize().toArray(); }
  /** Point under the pointer on the plane through p with normal n. */
  onPlane(x, y, p, n) { const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera); const q = ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(...n), new THREE.Vector3(...p)), new THREE.Vector3()); return q ? q.toArray() : null; }
  setPose(p, t) { this.named = null; this.want = null; this.camera.position.set(...p); this.controls.target.set(...t); this.controls.update(); this.invalidate(); }
  resize() { const e = this.canvas.parentElement, w = Math.max(2, e.clientWidth), h = Math.max(2, e.clientHeight); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.fov = w / h < 1.3 ? (24 * 1.3) / (w / h) : 24; this.camera.updateProjectionMatrix(); this.#aim(); this.invalidate(); }
  #tick(t) { if (this.want) { const e = 1 - Math.exp(-Math.min(0.1, (t - (this.lastT ?? t)) / 1000) * 7); this.camera.position.lerp(this.want.p, e); this.controls.target.lerp(this.want.t, e); if (this.camera.position.distanceTo(this.want.p) < 0.3) this.#settle(); } this.lastT = t; this.controls.update(); if (this.want) this.invalidate(); if (this.stale > 0) { this.stale--; const a = performance.now(); this.onFrame?.(t); this.render(); this.renderMs = performance.now() - a; this.frameNo++; } }
  /** Asks for a few frames; the view draws only when something changed. */
  invalidate(n = 2) { this.stale = Math.max(this.stale ?? 0, n); }
  render() { this.renderer.render(this.scene, this.camera); }
  pick(x, y) { const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera); const side = this.cut ? this.plane : null; const hit = ray.intersectObjects(Object.values(this.meshes).filter((m) => m.visible), false).find((h) => !side || side.distanceToPoint(h.point) > -0.01); if (!hit) return null; const d = this.draw[hit.object.userData.group]; return { group: hit.object.userData.group, part: GROUP_PART[hit.object.userData.group], point: hit.point.toArray(), triangle: d.tri[hit.faceIndex], uv: hit.uv?.toArray() ?? null, ray: ray.ray }; }
}
export { THREE, GROUPS };
