// Edge incidence and the checks built on it. Works on indices only.
/** Build edge tables. key -> edge index; per edge: endpoints, faces, and whether each face runs a->b. */
export function buildTopology(T, nV) {
  const nT = T.length / 3, map = new Map(), a = [], b = [], faces = [], dirs = [], triEdge = new Uint32Array(T.length);
  for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) {
    const p = T[3 * t + k], q = T[3 * t + ((k + 1) % 3)], lo = Math.min(p, q), hi = Math.max(p, q), key = lo * nV + hi;
    let e = map.get(key); if (e === undefined) { e = a.length; map.set(key, e); a.push(lo); b.push(hi); faces.push([]); dirs.push([]); }
    faces[e].push(t); dirs[e].push(p === lo ? 1 : -1); triEdge[3 * t + k] = e;
  }
  return { nV, nT, nE: a.length, a, b, faces, dirs, triEdge, edgeOf: (p, q) => map.get(Math.min(p, q) * nV + Math.max(p, q)) };
}
/** Triangles grouped by crossing edges that carry exactly two faces. */
export function patches(topo) {
  const label = new Int32Array(topo.nT).fill(-1), out = [];
  for (let s = 0; s < topo.nT; s++) if (label[s] < 0) {
    const id = out.length, stack = [s], list = []; label[s] = id;
    while (stack.length) { const t = stack.pop(); list.push(t); for (let k = 0; k < 3; k++) { const f = topo.faces[topo.triEdge[3 * t + k]]; if (f.length === 2) for (const o of f) if (label[o] < 0) { label[o] = id; stack.push(o); } } }
    out.push(list);
  }
  return { label, list: out };
}
/** Chain directed edges [from,to] into closed loops. `open` counts edges that do not close. */
export function chain(directed) {
  const next = new Map(); let open = 0; for (const [p, q] of directed) { if (next.has(p)) open++; next.set(p, q); }
  const loops = [];
  while (next.size) { const first = next.keys().next().value, loop = []; let v = first; while (next.has(v)) { loop.push(v); const w = next.get(v); next.delete(v); v = w; } if (v === first) loops.push(loop); else open += loop.length; }
  return { loops, open };
}
/** Everything the diagnostics need that depends on connectivity alone. */
export function analyse(T, nV) {
  const topo = buildTopology(T, nV), boundary = [], over = [], clash = []; let maxFaces = 0;
  for (let e = 0; e < topo.nE; e++) {
    const f = topo.faces[e].length; maxFaces = Math.max(maxFaces, f);
    if (f === 1) boundary.push(topo.dirs[e][0] === 1 ? [topo.a[e], topo.b[e]] : [topo.b[e], topo.a[e]]);
    else if (f > 2) over.push(e); else if (topo.dirs[e][0] === topo.dirs[e][1]) clash.push(e);
  }
  // duplicate faces
  const seen = new Map(), duplicate = [];
  for (let t = 0; t < topo.nT; t++) { const k = [T[3 * t], T[3 * t + 1], T[3 * t + 2]].sort((x, y) => x - y).join(); if (seen.has(k)) duplicate.push([seen.get(k), t]); else seen.set(k, t); }
  // one fan per vertex: walk the triangles round each vertex across shared edges
  const at = Array.from({ length: nV }, () => []); for (let i = 0; i < T.length; i++) at[T[i]].push((i / 3) | 0);
  const multiFan = [], unused = []; let used = 0;
  for (let v = 0; v < nV; v++) {
    const list = at[v]; if (!list.length) { unused.push(v); continue; } used++;
    const left = new Set(list), stack = [list[0]]; left.delete(list[0]);
    while (stack.length) { const t = stack.pop(); for (let k = 0; k < 3; k++) { const e = topo.triEdge[3 * t + k]; if (topo.a[e] !== v && topo.b[e] !== v) continue; for (const o of topo.faces[e]) if (left.delete(o)) stack.push(o); } }
    if (left.size) multiFan.push(v);
  }
  // components through shared edges of any multiplicity
  const comp = new Int32Array(topo.nT).fill(-1); let components = 0;
  for (let s = 0; s < topo.nT; s++) if (comp[s] < 0) { const stack = [s]; comp[s] = components; while (stack.length) { const t = stack.pop(); for (let k = 0; k < 3; k++) for (const o of topo.faces[topo.triEdge[3 * t + k]]) if (comp[o] < 0) { comp[o] = components; stack.push(o); } } components++; }
  const { loops, open } = chain(boundary);
  return { topo, boundary, loops, brokenBoundary: open, nonManifold: over, clash, duplicate, multiFan, unused, components, component: comp, maxFaces, euler: used - topo.nE + topo.nT };
}
