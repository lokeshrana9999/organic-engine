// Boundary loops of triangle sets.

/**
 * Chains directed edges [a, b] into loops of vertex indices. Where several loops touch in one vertex
 * the walk takes the edges in the order given, so the result is deterministic.
 */
export function chainLoops(edges) {
  const out = new Map();
  for (const [a, b] of edges) {
    if (!out.has(a)) out.set(a, []);
    out.get(a).push(b);
  }
  const loops = [];
  for (const start of out.keys()) {
    while (out.get(start).length) {
      const loop = [];
      let at = start;
      while (out.get(at)?.length) {
        loop.push(at);
        at = out.get(at).shift();
        if (at === start) break;
      }
      loops.push(Uint32Array.from(loop));
    }
  }
  return loops;
}

/** Loops around a set of triangles, running with the patch on the left when seen from outside. */
export function patchLoops(indices, triangles, vertexCount) {
  const directed = new Set();
  for (const t of triangles) for (let e = 0; e < 3; e++) {
    directed.add(indices[3 * t + e] * vertexCount + indices[3 * t + ((e + 1) % 3)]);
  }
  const edges = [];
  for (const key of directed) {
    const a = Math.floor(key / vertexCount), b = key % vertexCount;
    if (!directed.has(b * vertexCount + a)) edges.push([a, b]);
  }
  return chainLoops(edges);
}
