// Small analytic snapshots with known answers, for testing the verifier itself. Uses nothing from src/.

/**
 * A closed plate: s along the spine [0,L], v across [-W/2,W/2], h through the thickness [-T/2,T/2].
 * `map(s,v,h)` places it in space; `rest` defaults to the flat plate in the same frame.
 */
export function plate({ id = 'R0P0', ring = id.split('P')[0], L = 20, W = 8, T = 0.5, nu = 10, nv = 4, map = (s, v, h) => [h, v, s], rest = map }) {
  const row = nv + 1, half = (nu + 1) * row, pos = [], rst = [];
  for (const h of [-T / 2, T / 2]) for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const s = L * i / nu, v = W * (j / nv - 0.5); pos.push(...map(s, v, h)); rst.push(...rest(s, v, h)); }
  const inn = (i, j) => i * row + j, out = (i, j) => half + inn(i, j), I = [], M = [];
  const quad = (a, b, c, d, m) => { I.push(a, b, c, a, c, d); M.push(m, m); };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const strip = i === 0;
    quad(out(i, j), out(i, j + 1), out(i + 1, j + 1), out(i + 1, j), strip ? 5 : 2);
    quad(inn(i, j), inn(i + 1, j), inn(i + 1, j + 1), inn(i, j + 1), strip ? 5 : 1);
  }
  for (let i = 0; i < nu; i++) { quad(inn(i, 0), out(i, 0), out(i + 1, 0), inn(i + 1, 0), 3); quad(inn(i, nv), inn(i + 1, nv), out(i + 1, nv), out(i, nv), 3); }
  for (let j = 0; j < nv; j++) { quad(inn(0, j), inn(0, j + 1), out(0, j + 1), out(0, j), 5); quad(inn(nu, j), out(nu, j), out(nu, j + 1), inn(nu, j + 1), 4); }
  const mid = nv >> 1, seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
  const loop = [...seq(nu + 1, (i) => out(i, 0)), ...seq(nv, (j) => out(nu, j + 1)), ...seq(nu, (i) => out(nu - 1 - i, nv)), ...seq(nv - 1, (j) => out(0, nv - 1 - j))];
  return { id, ring, pos, rst, I, M, anchorVertices: [0, 1].flatMap((i) => seq(row, (j) => [inn(i, j), out(i, j)]).flat()), tipVertices: [inn(nu, mid), out(nu, mid)], leftMargin: seq(nu + 1, (i) => out(i, 0)), rightMargin: seq(nu + 1, (i) => out(i, nv)), spineVertices: { inner: seq(nu + 1, (i) => inn(i, mid)), outer: seq(nu + 1, (i) => out(i, mid)) }, boundaryLoops: [{ name: 'outline', oriented: true, vertices: loop }] };
}

/** Joins plates into a snapshot. The base is an optional extra plate. */
export function snapshot(plates, { status = 'ok', request = null, base = null, clearance = 0, opening = 1 } = {}) {
  const pos = [], rst = [], I = [], M = [], petals = []; let baseBlock = null;
  const put = (p, m = null) => {
    const v0 = pos.length / 3, i0 = I.length; for (const x of p.pos) pos.push(x); for (const x of p.rst) rst.push(x);
    for (const i of p.I) I.push(i + v0); for (const x of p.M) M.push(m ?? x);
    return { v0, block: { vertexStart: v0, vertexCount: p.pos.length / 3, indexStart: i0, indexCount: p.I.length } };
  };
  for (const p of plates) {
    const { v0, block } = put(p), up = (L) => L.map((v) => v + v0);
    petals.push({ id: p.id, ring: p.ring, index: petals.length, ...block, anchorVertices: up(p.anchorVertices), tipVertices: up(p.tipVertices), leftMargin: up(p.leftMargin), rightMargin: up(p.rightMargin), spineVertices: { inner: up(p.spineVertices.inner), outer: up(p.spineVertices.outer) }, boundaryLoops: p.boundaryLoops.map((l) => ({ ...l, vertices: up(l.vertices) })) });
  }
  if (base) baseBlock = put(base, 6).block;
  return {
    format: 'flower-bud-snapshot', version: 1, units: 'mm', handedness: 'right', up: 'z', status, request: { clearance, opening, ...(request ?? {}) },
    mesh: { positions: { type: 'Float64Array', data: pos }, restPositions: { type: 'Float64Array', data: rst }, indices: { type: 'Uint32Array', data: I }, triangleMaterial: { type: 'Uint16Array', data: M }, connectivityHash: 'synthetic' },
    materials: ['inner-face', 'outer-face', 'margin', 'tip', 'attachment', 'base'].map((name, i) => ({ id: i + 1, name })), petals, ...(baseBlock ? { base: baseBlock } : {}),
  };
}

/** Upright plate facing +x at x offset dx, y offset dy; optionally turned about z. */
export const upright = (dx = 0, dy = 0, turn = 0) => (s, v, h) => { const c = Math.cos(turn), n = Math.sin(turn); return [dx + h * c - v * n, dy + h * n + v * c, s]; };
/** Plate bent to a cylinder of radius R about the y axis (mid-surface arc length is kept). */
export const bent = (R) => (s, v, h) => [R - (R - h) * Math.cos(s / R), v, (R - h) * Math.sin(s / R)];
