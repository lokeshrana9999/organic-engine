/** Frozen connectivity and vertex positions of the finite-thickness solids. */
import { rhat, ringNormals } from './field.js';

export const MATERIALS = [
  { id: 1, name: 'inner-face' }, { id: 2, name: 'outer-face' }, { id: 3, name: 'margin' },
  { id: 4, name: 'tip' }, { id: 5, name: 'attachment' }, { id: 6, name: 'base' },
];
const BASE_SEG = 48;
const BASE_PROFILE = [
  [0.0, 1.0], [0.2, 0.98], [0.4, 0.917], [0.58, 0.815], [0.73, 0.683], [0.85, 0.527], [0.935, 0.355], [0.985, 0.17], [1.0, 0.0],
  [0.985, -0.2], [0.93, -0.42], [0.83, -0.66], [0.68, -0.92], [0.52, -1.18], [0.4, -1.45], [0.33, -1.8], [0.3, -2.3], [0.3, -3.0],
];

function fnv(parts) {
  let h = 0x811c9dc5; let g = 0x9e3779b9;
  for (const a of parts) for (let i = 0; i < a.length; i++) {
    let v = a[i] >>> 0;
    for (let b = 0; b < 4; b++) { h = Math.imul(h ^ (v & 255), 0x01000193); g = Math.imul(g ^ (v & 255), 0x85ebca6b) ^ (g >>> 13); v >>>= 8; }
  }
  return (h >>> 0).toString(16).padStart(8, '0') + (g >>> 0).toString(16).padStart(8, '0');
}

/** Vertex layout of one petal: inner grid, outer grid, rim arcs along the outline loop. */
export function petalTopology(NR, NC, rim, strip) {
  const G = NR * NC;
  const loop = [];
  for (let m = 0; m < NC - 1; m++) loop.push(m);
  for (let j = 0; j < NR - 1; j++) loop.push(j * NC + NC - 1);
  for (let m = NC - 1; m > 0; m--) loop.push((NR - 1) * NC + m);
  for (let j = NR - 1; j > 0; j--) loop.push(j * NC);
  const Q = loop.length;
  const V = 2 * G + Q * (rim - 1);
  const tri = []; const mat = [];
  const tipFrom = NR - 1 - Math.max(2, Math.round((NR - 1) * 0.12));
  for (let j = 0; j < NR - 1; j++) for (let m = 0; m < NC - 1; m++) {
    const a = j * NC + m; const b = a + 1; const c = a + NC; const d = c + 1;
    const flip = m < (NC - 1) / 2;
    const T = flip ? [[a, b, d], [a, d, c]] : [[a, b, c], [b, d, c]];
    const M = j < strip ? 5 : j >= tipFrom ? 4 : 0;
    for (const t of T) { tri.push(t[0] + G, t[1] + G, t[2] + G); mat.push(M || 2); }
    for (const t of T) { tri.push(t[0], t[2], t[1]); mat.push(M || 1); }
  }
  const arc = (q, r) => (r === 0 ? loop[q] + G : r === rim ? loop[q] : 2 * G + q * (rim - 1) + r - 1);
  for (let q = 0; q < Q; q++) {
    const e = (q + 1) % Q;
    const j = Math.max(Math.floor(loop[q] / NC), Math.floor(loop[e] / NC));
    const M = j <= strip ? 5 : j > tipFrom ? 4 : 3;
    for (let r = 0; r < rim; r++) {
      tri.push(arc(e, r), arc(q, r), arc(q, r + 1)); mat.push(M);
      tri.push(arc(e, r), arc(q, r + 1), arc(e, r + 1)); mat.push(M);
    }
  }
  return { NR, NC, rim, strip, G, loop: Int32Array.from(loop), Q, V, tri, mat, tipFrom };
}

/** Assemble indices, materials and descriptors for the whole flower. */
export function buildConnectivity(rings, resolution) {
  const topo = petalTopology(rings[0].NR, rings[0].NC, resolution.rim, resolution.strip);
  let count = 0;
  for (const r of rings) count += r.n;
  const bV = (BASE_PROFILE.length - 1) * BASE_SEG + 2;
  const bT = 2 * BASE_SEG * (BASE_PROFILE.length - 1);
  const T = topo.mat.length;
  const indices = new Uint32Array((count * T + bT) * 3);
  const triMat = new Uint16Array(count * T + bT);
  const petals = [];
  let k = 0;
  const { NR, NC, G, loop, Q, rim } = topo;
  const range = (f, n) => Array.from({ length: n }, (_, i) => f(i));
  for (const rg of rings) for (const p of rg.petals) {
    const v0 = k * topo.V;
    for (let i = 0; i < topo.tri.length; i++) indices[k * T * 3 + i] = topo.tri[i] + v0;
    triMat.set(topo.mat, k * T);
    const anchor = [];
    for (let j = 0; j <= topo.strip; j++) for (let m = 0; m < NC; m++) anchor.push(v0 + j * NC + m, v0 + G + j * NC + m);
    for (let q = 0; q < Q; q++) if (Math.floor(loop[q] / NC) <= topo.strip) for (let r = 1; r < rim; r++) anchor.push(v0 + 2 * G + q * (rim - 1) + r - 1);
    anchor.sort((x, y) => x - y);
    const midRim = (q) => (rim >= 2 ? v0 + 2 * G + q * (rim - 1) + (rim >> 1) - 1 : v0 + loop[q]);
    const right = range((j) => midRim(NC - 1 + j), NR);
    const top = range((m) => midRim(NC - 1 + NR - 1 + m), NC);
    const left = range((j) => midRim((Q - j) % Q), NR);
    const inner = range((j) => v0 + j * NC + (NC - 1) / 2, NR);
    petals.push({
      id: p.id, ring: rg.id, index: p.i,
      vertexStart: v0, vertexCount: topo.V, indexStart: k * T * 3, indexCount: T * 3,
      anchorVertices: anchor, tipVertices: top, leftMargin: left, rightMargin: right,
      spineVertices: { inner, outer: inner.map((v) => v + G) },
      boundaryLoops: [{ name: 'outline', oriented: true, vertices: range((q) => midRim(q), Q) }],
      regions: {
        innerFace: { vertexStart: v0, vertexCount: G }, outerFace: { vertexStart: v0 + G, vertexCount: G },
        rim: { vertexStart: v0 + 2 * G, vertexCount: Q * (rim - 1) },
        grid: { rows: NR, columns: NC, spineColumn: (NC - 1) / 2, rimSegments: rim, stripRows: topo.strip + 1 },
      },
      parent: null,
    });
    k++;
  }
  const bv = count * topo.V; let o = count * T * 3; const bStart = o;
  const P = BASE_PROFILE.length - 1;
  const ringV = (i, s) => (i === 0 ? bv : bv + 1 + (i - 1) * BASE_SEG + (s % BASE_SEG));
  const bottom = bv + bV - 1;
  const push = (a, b, c) => { indices[o++] = a; indices[o++] = b; indices[o++] = c; };
  for (let s = 0; s < BASE_SEG; s++) {
    push(ringV(0, 0), ringV(1, s), ringV(1, s + 1));
    for (let i = 1; i < P; i++) { push(ringV(i, s), ringV(i + 1, s), ringV(i + 1, s + 1)); push(ringV(i, s), ringV(i + 1, s + 1), ringV(i, s + 1)); }
    push(ringV(P, s), bottom, ringV(P, s + 1));
  }
  triMat.fill(6, count * T);
  const used = o - bStart;
  const idx = indices.length === o ? indices : indices.slice(0, o);
  const tm = triMat.length === o / 3 ? triMat : triMat.slice(0, o / 3);
  return {
    topo, indices: idx, triangleMaterial: tm, petals, count, vertexCount: bv + bV, trianglesPerPetal: T,
    base: { vertexStart: bv, vertexCount: bV, indexStart: bStart, indexCount: used },
    hash: fnv([idx, tm, [count, topo.V]]),
  };
}

export function basePositions(request, conn, out) {
  const { radiusX: rx, radiusY: ry, height: H } = request.base;
  const rm = Math.sqrt(rx * ry);
  let v = conn.base.vertexStart * 3;
  out[v++] = 0; out[v++] = 0; out[v++] = H;
  for (let i = 1; i < BASE_PROFILE.length; i++) for (let s = 0; s < BASE_SEG; s++) {
    const a = (2 * Math.PI * s) / BASE_SEG;
    const r = rm * rhat(rx, ry, a) * BASE_PROFILE[i][0];
    out[v++] = r * Math.cos(a); out[v++] = r * Math.sin(a); out[v++] = H * BASE_PROFILE[i][1];
  }
  out[v++] = 0; out[v++] = 0; out[v++] = H * BASE_PROFILE[BASE_PROFILE.length - 1][1];
}

/** Solid vertices from a midsurface grid (x, y, z and unit normals starting at node `o`). */
function thicken(topo, X, Y, Z, N, o, t, out, v0) {
  const { NC, G, loop, Q, rim, strip } = topo;
  const h = 0.5 * t;
  for (let g = 0; g < G; g++) {
    const c = o + g; const i = 3 * (v0 + g); const u = i + 3 * G;
    const nx = h * N[3 * c]; const ny = h * N[3 * c + 1]; const nz = h * N[3 * c + 2];
    out[i] = X[c] - nx; out[i + 1] = Y[c] - ny; out[i + 2] = Z[c] - nz;
    out[u] = X[c] + nx; out[u + 1] = Y[c] + ny; out[u + 2] = Z[c] + nz;
  }
  if (!topo.arc) { topo.arc = []; for (let r = 1; r < rim; r++) topo.arc.push([Math.cos((Math.PI * r) / rim), Math.sin((Math.PI * r) / rim)]); }
  for (let q = 0; q < Q; q++) {
    const g = loop[q];
    let gp = loop[(q + Q - 1) % Q]; let gn = loop[(q + 1) % Q];
    const jr = Math.floor(g / NC);
    if (jr === strip) { if (Math.floor(gp / NC) > strip) gp = g; if (Math.floor(gn / NC) > strip) gn = g; }
    const c = o + g; const a = o + gp; const b = o + gn;
    const tx = X[b] - X[a]; const ty = Y[b] - Y[a]; const tz = Z[b] - Z[a];
    const k = 3 * c; const nx = N[k]; const ny = N[k + 1]; const nz = N[k + 2];
    let bx = ty * nz - tz * ny; let by = tz * nx - tx * nz; let bz = tx * ny - ty * nx;
    const l = 1 / Math.sqrt(bx * bx + by * by + bz * bz);
    bx *= l; by *= l; bz *= l;
    for (let r = 1; r < rim; r++) {
      const [ca, sa] = topo.arc[r - 1];
      const i = 3 * (v0 + 2 * G + q * (rim - 1) + r - 1);
      out[i] = X[c] + h * (ca * nx + sa * bx); out[i + 1] = Y[c] + h * (ca * ny + sa * by); out[i + 2] = Z[c] + h * (ca * nz + sa * bz);
    }
  }
}

export function flowerPositions(rings, conn) {
  for (const rg of rings) ringNormals(rg);
  const out = new Float64Array(conn.vertexCount * 3);
  let k = 0;
  for (const rg of rings) for (const p of rg.petals) { thicken(conn.topo, rg.x, rg.y, rg.z, rg.nrm, p.i * rg.NR * rg.NC, p.t, out, k * conn.topo.V); k++; }
  return out;
}

/** Flat rest pattern of every petal: x across, y along the spine, z through the thickness. */
export function restPositions(rings, conn) {
  const out = new Float64Array(conn.vertexCount * 3);
  let k = 0;
  const { NR, NC, G } = conn.topo;
  const X = new Float64Array(G); const Y = new Float64Array(G); const Z = new Float64Array(G); const N = new Float64Array(3 * G);
  for (let i = 2; i < 3 * G; i += 3) N[i] = 1;
  for (const rg of rings) for (const p of rg.petals) {
    for (let j = 0; j < NR; j++) for (let m = 0; m < NC; m++) { X[j * NC + m] = rg.rest[(p.i * NR + j) * NC + m]; Y[j * NC + m] = rg.srow[p.i * NR + j]; }
    thicken(conn.topo, X, Y, Z, N, 0, p.t, out, k * conn.topo.V); k++;
  }
  return out;
}
