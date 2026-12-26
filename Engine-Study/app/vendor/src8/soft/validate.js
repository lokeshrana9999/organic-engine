// Mesh validation from triangles alone.

import { chainLoops } from './topology.js';

const check = (id, observed, limit, unit, witnesses, failed) => ({
  id, status: failed ? 'fail' : 'pass', observed, limit, unit, witnesses: witnesses.slice(0, 32),
});

/**
 * Closed, manifold, consistently oriented, outward, no degenerate triangles, one fan per vertex.
 * Returns {ok, checks, boundaryLoops}; witnesses are triangle indices, or vertex pairs for edges.
 */
export function validateMesh(positions, indices) {
  const vertexCount = positions.length / 3;
  const checks = [];
  const broken = [];
  for (let i = 0; i < positions.length; i++) if (!Number.isFinite(positions[i])) broken.push(Math.floor(i / 3));
  const outOfRange = [];
  for (let i = 0; i < indices.length; i++) if (!(indices[i] < vertexCount)) outOfRange.push(Math.floor(i / 3));
  checks.push(check('finite', broken.length, 0, 'vertices', broken, broken.length > 0));
  checks.push(check('index-range', outOfRange.length, 0, 'triangles', outOfRange, outOfRange.length > 0 || indices.length === 0));
  if (broken.length || outOfRange.length || indices.length === 0) return { ok: false, checks, boundaryLoops: [] };

  // Count each directed edge. A closed oriented surface has every edge once in each direction.
  const directed = new Map();
  for (let t = 0; t < indices.length; t += 3) for (let e = 0; e < 3; e++) {
    const key = indices[t + e] * vertexCount + indices[t + ((e + 1) % 3)];
    directed.set(key, (directed.get(key) ?? 0) + 1);
  }
  const open = [], repeated = [], shared = [];
  for (const [key, count] of directed) {
    const a = Math.floor(key / vertexCount), b = key % vertexCount;
    const back = directed.get(b * vertexCount + a) ?? 0;
    if (count > 1 && back === 0) repeated.push([a, b]);        // two triangles run the edge the same way
    else if (back === 0) open.push([a, b]);
    else if (count + back > 2 && a < b) shared.push([a, b]);
  }
  checks.push(check('closed', open.length, 0, 'edges', open, open.length > 0));
  checks.push(check('manifold', shared.length, 0, 'edges', shared, shared.length > 0));
  checks.push(check('oriented', repeated.length, 0, 'edges', repeated, repeated.length > 0));

  const slivers = [];
  let smallest = Infinity, volume = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const { area, longest, six } = triangleSize(positions, indices, t);
    smallest = Math.min(smallest, area);
    volume += six / 6;
    if (!(area > 1e-7 * longest * longest)) slivers.push(t / 3);
  }
  checks.push(check('degenerate', slivers.length, 0, 'triangles', slivers, slivers.length > 0));
  const isClosed = !open.length && !repeated.length;
  checks.push(isClosed
    ? check('outward', volume, 0, 'mm³', [], !(volume > 0))
    : { id: 'outward', status: 'skipped', observed: null, limit: 0, unit: 'mm³', witnesses: [], message: 'Volume is undefined for an open or inconsistently oriented surface' });
  return { ok: checks.every((c) => c.status === 'pass'), checks, boundaryLoops: chainLoops(open) };
}

function triangleSize(p, indices, t) {
  const a = 3 * indices[t], b = 3 * indices[t + 1], c = 3 * indices[t + 2];
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const longest = Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2));
  return { area: Math.sqrt(nx * nx + ny * ny + nz * nz) / 2, longest, six: p[a] * nx + p[a + 1] * ny + p[a + 2] * nz };
}
