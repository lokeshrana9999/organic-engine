// Closed-manifold, orientation, id, block, loop and missing-piece checks, all from the index buffer.
import { triArea, triNormal, dot, Tree, overlapPairs, triTriCross, segmentPierces } from './geom.mjs';
import { TOL } from './tolerances.mjs';

export function fnv(I, ids) {
  let h = 0x811c9dc5;
  const byte = (b) => { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; };
  for (let i = 0; i < I.length; i++) { const v = I[i]; byte(v & 255); byte((v >>> 8) & 255); byte((v >>> 16) & 255); byte(v >>> 24); }
  for (const s of ids) for (let i = 0; i < s.length; i++) byte(s.charCodeAt(i) & 255);
  return h.toString(16).padStart(8, '0');
}

export function idTable(snap) {
  return snap.petals.map((p) => `${p.id}:${p.vertexStart}+${p.vertexCount}/${p.indexStart}+${p.indexCount}`);
}

/** Which petals the request asks for, by the id rule in the contract (ring id + "P" + index). */
export function expectedIds(request) {
  const out = [];
  if (Array.isArray(request?.rings)) for (const r of request.rings) for (let i = 0; i < r.count; i++) out.push(`${r.id}P${i}`);
  return out;
}

/** Topology of one closed block of triangles [t0,t1). */
export function closedBlock(snap, t0, t1, v0, v1) {
  const { P, I, nv } = snap;
  const he = new Map(); let dupDirected = 0, strayIndex = 0, degenerate = 0;
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (let t = t0; t < t1; t++) {
    const v = [I[3 * t], I[3 * t + 1], I[3 * t + 2]];
    for (const x of v) { if (x < v0 || x >= v1) strayIndex++; if (!parent.has(x)) parent.set(x, x); }
    if (triArea(P, I, t) <= TOL.degenerate) degenerate++;
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3], key = a * nv + b;
      if (he.has(key)) dupDirected++; else he.set(key, t);
      const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb);
    }
  }
  let open = 0, firstOpen = null, folded = 0, firstFold = null;
  for (const [key, t] of he) {
    const b = key % nv, a = (key - b) / nv, o = he.get(b * nv + a);
    if (o === undefined) { open++; firstOpen ??= [a, b]; continue; }
    if (a < b && dot(triNormal(P, I, t), triNormal(P, I, o)) < TOL.foldCos) { folded++; firstFold ??= [a, b]; }
  }
  // Each vertex must have a single fan of triangles.
  const fan = new Map();
  for (let t = t0; t < t1; t++) for (let k = 0; k < 3; k++) { const v = I[3 * t + k]; if (!fan.has(v)) fan.set(v, new Map()); fan.get(v).set(I[3 * t + (k + 1) % 3], I[3 * t + (k + 2) % 3]); }
  let pinched = 0;
  if (!open && !dupDirected) for (const [, m] of fan) {
    const s = m.keys().next().value; let x = m.get(s), n = 1;
    while (x !== s && x !== undefined && n <= m.size) { x = m.get(x); n++; }
    if (n !== m.size) pinched++;
  }
  const roots = new Set(); for (const x of parent.keys()) roots.add(find(x));
  let vol = 0; const o = 3 * I[3 * t0];
  for (let t = t0; t < t1; t++) {
    const g = (k, c) => P[3 * I[3 * t + k] + c] - P[o + c];
    vol += (g(0, 0) * (g(1, 1) * g(2, 2) - g(1, 2) * g(2, 1)) - g(0, 1) * (g(1, 0) * g(2, 2) - g(1, 2) * g(2, 0)) + g(0, 2) * (g(1, 0) * g(2, 1) - g(1, 1) * g(2, 0))) / 6;
  }
  return { triangles: t1 - t0, openEdges: open, firstOpen, inconsistentEdges: dupDirected, strayIndex, degenerate, pinched, components: roots.size, unused: v1 - v0 - parent.size, volume: vol, folded, firstFold, halfEdges: he };
}

/** A petal crossing itself. Edge neighbours are skipped; vertex neighbours use the stricter edge-pierce test. */
export function selfCrossings(snap, tree) {
  const { P, I } = snap; let count = 0, witness = null;
  overlapPairs(tree, tree, 0, (a, b) => {
    const A = [I[3 * a], I[3 * a + 1], I[3 * a + 2]], B = [I[3 * b], I[3 * b + 1], I[3 * b + 2]];
    const shared = A.filter((x) => B.includes(x));
    if (shared.length >= 2) return;
    let hit = null;
    if (shared.length === 1) {
      const s = shared[0], ea = A.filter((x) => x !== s), eb = B.filter((x) => x !== s);
      if (segmentPierces(P, ea[0], ea[1], ...B, TOL.cross) || segmentPierces(P, eb[0], eb[1], ...A, TOL.cross)) hit = { point: [P[3 * s], P[3 * s + 1], P[3 * s + 2]] };
    } else hit = triTriCross(P, I, a, P, I, b, TOL.cross);
    if (hit) { count++; witness ??= { triangles: [a, b], point: hit.point }; }
  });
  return { count, witness };
}

export function checkTopology(snap) {
  const defects = [], petals = [], { petals: list, base, I, nv, nt, mat } = snap;
  const add = (code, text, ids = [], geometry = false) => defects.push({ code, text, ids, ...(geometry ? { geometry } : {}) });
  const isInt = (x) => Number.isInteger(x) && x >= 0;
  const seen = new Set();
  for (const p of list) { if (seen.has(p.id)) add('DUPLICATE_ID', `petal id ${p.id} occurs twice`, [p.id]); seen.add(p.id); }
  const want = expectedIds(snap.request);
  for (const id of want) if (!seen.has(id)) add('MISSING_PETAL', `requested petal ${id} is not in the mesh`, [id]);
  if (want.length) for (const id of seen) if (!want.includes(id)) add('EXTRA_PETAL', `petal ${id} is not in the request`, [id]);

  const blocks = [...list.map((p) => ({ ...p, name: p.id })), ...(base ? [{ ...base, name: 'base' }] : [])];
  let blocksOk = true;
  for (const b of blocks) {
    if (![b.vertexStart, b.vertexCount, b.indexStart, b.indexCount].every(isInt) || b.indexStart % 3 || b.indexCount % 3 || b.vertexStart + b.vertexCount > nv || b.indexStart + b.indexCount > 3 * nt || !b.indexCount) { add('BAD_BLOCK', `${b.name}: vertex/index block is malformed or empty`, [b.name]); blocksOk = false; }
  }
  if (!blocksOk) return { defects, petals, blocksOk };
  for (const [s, c, total, what] of [['vertexStart', 'vertexCount', nv, 'vertices'], ['indexStart', 'indexCount', 3 * nt, 'index entries']]) {
    let at = 0;
    for (const b of [...blocks].sort((x, y) => x[s] - y[s])) { if (b[s] !== at) add(b[s] < at ? 'BLOCK_OVERLAP' : 'BLOCK_GAP', `${what}: block ${b.name} starts at ${b[s]}, expected ${at}`, [b.name]); at = Math.max(at, b[s] + b[c]); }
    if (at !== total) add('BLOCK_GAP', `${what}: blocks cover ${at} of ${total}`);
  }
  const matName = new Map(snap.materials.map((m) => [m.id, m.name]));
  for (let t = 0; t < nt; t++) if (!matName.has(mat[t])) { add('UNKNOWN_MATERIAL', `triangle ${t} uses material ${mat[t]}, which is not declared`); break; }

  for (const b of blocks) {
    const t0 = b.indexStart / 3, t1 = t0 + b.indexCount / 3, v0 = b.vertexStart, v1 = v0 + b.vertexCount;
    const r = closedBlock(snap, t0, t1, v0, v1), id = [b.name];
    if (r.openEdges) add('OPEN_EDGES', `${b.name}: ${r.openEdges} directed edge(s) have no opposite, first ${r.firstOpen}`, id);
    if (r.inconsistentEdges) add('BAD_ORIENTATION', `${b.name}: ${r.inconsistentEdges} directed edge(s) used twice (flipped triangle or non-manifold edge)`, id);
    if (r.strayIndex) add('WELDED_OR_STRAY', `${b.name}: ${r.strayIndex} index value(s) leave the block's own vertices`, id);
    if (r.degenerate) add('DEGENERATE', `${b.name}: ${r.degenerate} triangle(s) with zero area`, id);
    if (r.pinched) add('PINCHED_VERTEX', `${b.name}: ${r.pinched} vertex/vertices join separate fans`, id);
    if (r.components !== 1) add('DISCONNECTED', `${b.name}: ${r.components} connected pieces, expected 1`, id);
    if (r.unused) add('UNUSED_VERTICES', `${b.name}: ${r.unused} vertex/vertices not used by any triangle`, id);
    if (!r.openEdges && !r.inconsistentEdges && !(r.volume > 0)) add('INWARD', `${b.name}: enclosed volume is ${r.volume.toPrecision(4)} mm^3, so the surface faces inward`, id);
    if (r.folded) add('FOLDED', `${b.name}: ${r.folded} edge(s) where neighbouring triangles fold back on each other, first ${r.firstFold}`, id, true);
    if (b.name === 'base') continue;
    const { halfEdges, ...rest } = r;
    const names = new Set(); for (let t = t0; t < t1; t++) names.add(matName.get(mat[t]));
    for (const n of ['inner-face', 'outer-face', 'margin', 'tip', 'attachment']) if (!names.has(n)) add('MISSING_REGION', `${b.name}: no triangle has material "${n}"`, id);
    for (const f of ['anchorVertices', 'tipVertices', 'leftMargin', 'rightMargin']) checkList(b[f], f);
    checkList(b.spineVertices?.inner, 'spineVertices.inner'); checkList(b.spineVertices?.outer, 'spineVertices.outer');
    if (b.spineVertices?.inner?.length !== b.spineVertices?.outer?.length) add('SPINE_PAIRS', `${b.name}: inner and outer spine lists differ in length`, id);
    function checkList(L, f) {
      if (!Array.isArray(L) || !L.length) return add('MISSING_LIST', `${b.name}: ${f} is missing or empty`, id);
      const out = L.filter((v) => !(isInt(v) && v >= v0 && v < v1)).length;
      if (out) add('LIST_RANGE', `${b.name}: ${f} has ${out} vertex/vertices outside the petal's block`, id);
    }
    if (!Array.isArray(b.boundaryLoops) || !b.boundaryLoops.length) add('MISSING_LOOP', `${b.name}: no boundary loop`, id);
    for (const loop of b.boundaryLoops ?? []) {
      const L = loop.vertices ?? []; let off = 0, first = null;
      for (let i = 0; i < L.length; i++) { const a = L[i], c = L[(i + 1) % L.length]; if (!halfEdges.has(a * nv + c) && !halfEdges.has(c * nv + a)) { off++; first ??= [a, c]; } }
      if (L.length < 3 || off) add('LOOP_OFF_MESH', `${b.name}: loop "${loop.name}" has ${off} of ${L.length} steps that are not mesh edges${first ? `, first ${first}` : ''}`, id);
      if (new Set(L).size !== L.length) add('LOOP_REPEATS', `${b.name}: loop "${loop.name}" visits a vertex twice`, id);
    }
    petals.push({ id: b.id, ...rest });
  }
  return { defects, petals, blocksOk, hash: fnv(I, idTable(snap)) };
}

export function buildTrees(snap) {
  const range = (b) => Array.from({ length: b.indexCount / 3 }, (_, i) => b.indexStart / 3 + i);
  const trees = snap.petals.map((p) => new Tree(snap.P, snap.I, range(p)));
  return { trees, baseTree: snap.base ? new Tree(snap.P, snap.I, range(snap.base)) : null };
}
