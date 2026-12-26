// Blade geometry: width profile, crosswise section, frozen topology, mesh.
import { DEG, smoothstep, cross, norm } from './vec.js';

export const REGIONS = ['front', 'back', 'left-edge', 'right-edge', 'root-cap', 'tip-cap'];
export const FACE = { front: 0, back: 1 };
const ID_REFINE = 2; // material ids live on the finest lattice this tool can build
const SUB = 24;      // section integration steps per half width

export function widthAt(blade, s) {
  if (blade.profile === 'strip') return blade.maxWidth;
  const t = s / blade.length, m = blade.widestAt;
  if (t <= m) { const q = 1 - t / m; return blade.rootWidth + (blade.maxWidth - blade.rootWidth) * (1 - q * q) ** 1.15; }
  const q = (t - m) / (1 - m);
  return blade.tipWidth + (blade.maxWidth - blade.tipWidth) * (1 - q ** 2.1);
}

// Turning angle of the section at signed distance w from the spine, measured
// toward the front. All terms are zero in the pinned strip.
export function sectionFade(blade, s) { return smoothstep(blade.pinned, blade.pinned + 14, s); }

// Integrates one half section. Returns x (along +-B) and z (along N) at SUB+1
// evenly spaced arc positions. The arc length is preserved.
export function halfSection(half, cupRate, curl, lift, out) {
  const { x, z, a } = out, dw = half / SUB;
  let X = 0, Z = 0, prev = 0; x[0] = 0; z[0] = 0; a[0] = 0;
  for (let i = 1; i <= SUB; i++) {
    const v = i / SUB, w = v * half;
    const th = (cupRate + lift) * w + curl * smoothstep(0.6, 1, v);
    const d = th - prev, m = (th + prev) / 2, c = Math.abs(d) < 1e-6 ? dw : dw * Math.sin(d / 2) / (d / 2);
    X += c * Math.cos(m); Z += c * Math.sin(m); x[i] = X; z[i] = Z; a[i] = th; prev = th;
  }
  return out;
}
export const sectionBuffer = () => ({ x: new Float64Array(SUB + 1), z: new Float64Array(SUB + 1), a: new Float64Array(SUB + 1) });
export const SECTION_STEPS = SUB;

export function sectionTerms(request, blade, s, half, open = [1, 1]) { // open: share of cup and curl kept, left and right
  const c = request.controls, fade = sectionFade(blade, s), rel = half / (blade.maxWidth / 2), cup = c.cup * DEG * fade / blade.maxWidth;
  return { cupLeft: cup * open[0], cupRight: cup * open[1], left: c.curlLeft * DEG * fade * rel * open[0], right: c.curlRight * DEG * fade * rel * open[1] };
}

// ---- topology --------------------------------------------------------------
const cache = new Map();
export function topologyKey(sampling) { return `S${sampling.stations}xA${sampling.across}xR${sampling.refine}`; }
export function topology(sampling) {
  const key = topologyKey(sampling);
  if (cache.has(key)) return cache.get(key);
  const r = sampling.refine, S = sampling.stations * r, A = sampling.across * r, row = A + 1, sheet = (S + 1) * row;
  const front = (i, j) => i * row + j, back = (i, j) => sheet + i * row + j;
  const idx = [], reg = [], tri = (a, b, c, g) => { idx.push(a, b, c); reg.push(g); };
  for (let i = 0; i < S; i++) for (let j = 0; j < A; j++) {
    tri(front(i, j), front(i + 1, j), front(i + 1, j + 1), 0); tri(front(i, j), front(i + 1, j + 1), front(i, j + 1), 0);
    tri(back(i, j), back(i + 1, j + 1), back(i + 1, j), 1); tri(back(i, j), back(i, j + 1), back(i + 1, j + 1), 1);
  }
  for (let i = 0; i < S; i++) {
    tri(front(i, A), front(i + 1, A), back(i + 1, A), 2); tri(front(i, A), back(i + 1, A), back(i, A), 2);
    tri(front(i, 0), back(i, 0), back(i + 1, 0), 3); tri(front(i, 0), back(i + 1, 0), front(i + 1, 0), 3);
  }
  for (let j = 0; j < A; j++) {
    tri(front(0, j), front(0, j + 1), back(0, j + 1), 4); tri(front(0, j), back(0, j + 1), back(0, j), 4);
    tri(front(S, j), back(S, j), back(S, j + 1), 5); tri(front(S, j), back(S, j + 1), front(S, j + 1), 5);
  }
  const f = ID_REFINE / r, fineRow = sampling.across * ID_REFINE + 1, ids = new Uint32Array(2 * sheet);
  for (let i = 0; i <= S; i++) for (let j = 0; j <= A; j++) for (let g = 0; g < 2; g++) ids[g * sheet + i * row + j] = 1 + g + 2 * (i * f * fineRow + j * f);
  const loop = (at) => { const o = []; for (let i = 0; i < S; i++) o.push(at(i, 0)); for (let j = 0; j < A; j++) o.push(at(S, j)); for (let i = S; i > 0; i--) o.push(at(i, A)); for (let j = A; j > 0; j--) o.push(at(0, j)); return o; };
  const anchors = []; for (let j = 0; j <= A; j++) anchors.push(front(0, j), back(0, j));
  // Refinement parentage: each vertex lists the unrefined lattice vertices that bracket it.
  let parents = null;
  if (r > 1) {
    parents = [];
    const pid = (g, i, j) => 1 + g + 2 * (i * ID_REFINE * fineRow + j * ID_REFINE);
    for (let g = 0; g < 2; g++) for (let i = 0; i <= S; i++) for (let j = 0; j <= A; j++) {
      const i0 = Math.floor(i / r), j0 = Math.floor(j / r), i1 = i % r ? i0 + 1 : i0, j1 = j % r ? j0 + 1 : j0;
      parents.push([...new Set([pid(g, i0, j0), pid(g, i1, j0), pid(g, i0, j1), pid(g, i1, j1)])]);
    }
  }
  const t = { key, S, A, row, sheet, indices: new Uint32Array(idx), triangleRegions: new Uint8Array(reg), materialIds: ids, parents,
    boundaryLoops: [{ name: 'front-outline', orientation: 'counterclockwise seen from the front', vertices: loop(front) }, { name: 'back-outline', orientation: 'counterclockwise seen from the front', vertices: loop(back) }],
    anchors: anchors.map((v) => ids[v]) };
  cache.set(key, t); return t;
}

export function restCoordinates(blade, topo) { // [s, w, t] per vertex
  const { S, A, row, sheet } = topo, o = new Float64Array(6 * sheet), h = blade.thickness / 2;
  for (let i = 0; i <= S; i++) {
    const s = blade.length * i / S, W = widthAt(blade, s);
    for (let j = 0; j <= A; j++) for (let g = 0; g < 2; g++) { const k = 3 * (g * sheet + i * row + j); o[k] = s; o[k + 1] = W * (j / A - 0.5); o[k + 2] = g ? -h : h; }
  }
  return o;
}

// Mid-surface grid and the two offset faces.
export function buildSurface(blade, request, frames, topo, lifts) {
  const { S, A, row, sheet } = topo, mid = new Float64Array(3 * sheet), across = new Float64Array(3 * sheet);
  const pos = new Float64Array(6 * sheet), buf = sectionBuffer(), H = A / 2, stride = SUB / H;
  for (let i = 0; i <= S; i++) {
    const s = blade.length * i / S, half = widthAt(blade, s) / 2, q = sectionTerms(request, blade, s, half, [lifts.openLeft[i], lifts.openRight[i]]), { P, B, N } = frames[i];
    for (const side of [1, -1]) {
      halfSection(half, side > 0 ? q.cupLeft : q.cupRight, side > 0 ? q.left : q.right, side > 0 ? lifts.left[i] : lifts.right[i], buf);
      for (let m = side > 0 ? 0 : 1; m <= H; m++) {
        const k = 3 * (i * row + H + side * m), x = side * buf.x[m * stride], z = buf.z[m * stride], a = buf.a[m * stride], c = Math.cos(a), sn = side * Math.sin(a);
        for (let d = 0; d < 3; d++) { mid[k + d] = P[d] + x * B[d] + z * N[d]; across[k + d] = c * B[d] + sn * N[d]; }
      }
    }
  }
  const h = blade.thickness / 2;
  for (let i = 0; i <= S; i++) for (let j = 0; j <= A; j++) {
    const k = 3 * (i * row + j); let n;
    if (j === H) n = frames[i].N;
    else {
      const a = 3 * (Math.max(0, i - 1) * row + j), b = 3 * (Math.min(S, i + 1) * row + j);
      n = norm(cross([mid[b] - mid[a], mid[b + 1] - mid[a + 1], mid[b + 2] - mid[a + 2]], [across[k], across[k + 1], across[k + 2]]));
    }
    for (let d = 0; d < 3; d++) { pos[k + d] = mid[k + d] + h * n[d]; pos[3 * sheet + k + d] = mid[k + d] - h * n[d]; }
  }
  return { mid, positions: pos };
}

// Explicit id mapping between two results whose lattices differ.
export function rebind(from, to) {
  const a = from.mesh, b = to.mesh, old = new Map();
  a.materialIds.forEach((id, i) => old.set(id, i));
  const sameLattice = from.request.sampling.stations === to.request.sampling.stations && from.request.sampling.across === to.request.sampling.across;
  const table = [];
  if (sameLattice) b.materialIds.forEach((id) => table.push({ to: id, from: old.has(id) ? id : null, kind: old.has(id) ? 'kept' : 'new' }));
  else { // match by relative material position on the same face
    const { S, A, row, sheet } = topology(from.request.sampling), T = topology(to.request.sampling);
    b.materialIds.forEach((id, v) => {
      const g = v >= T.sheet ? 1 : 0, l = v - g * T.sheet, i = Math.floor(l / T.row) / T.S * S, j = (l % T.row) / T.A * A;
      const src = g * sheet + Math.round(i) * row + Math.round(j), exact = Math.abs(i - Math.round(i)) < 1e-9 && Math.abs(j - Math.round(j)) < 1e-9;
      table.push({ to: id, from: a.materialIds[src], kind: exact ? 'same-place' : 'nearest' });
    });
  }
  const used = new Set(table.map((t) => t.from));
  return { fromTopology: a.topology, toTopology: b.topology, changed: a.topology !== b.topology, table, dropped: Array.from(a.materialIds).filter((id) => !used.has(id)) };
}
