// Rest-pose data derived from the mesh alone and cached per fixture.

import { boundingBox, sectionEdgeLoops, signedVolume } from './measure.js';
import { validateMesh } from './validate.js';
import { selfIntersections } from './intersect.js';
import { flowGrid } from './flow.js';
import { facingMaterial } from './observe.js';

/** Steepest slope of the reference height. The top is followed exactly up to this slope. */
const MAX_SLOPE = 0.5;
const RASTER = 1;        // mm
const RASTER_MARGIN = 4; // mm around the footprint, for the spline support

/** Highest surface point above each raster node, −Infinity outside the footprint. */
export function rasterTop(positions, indices, { x0, y0, dx, dy, nx, ny }) {
  const top = new Float64Array(nx * ny).fill(-Infinity);
  for (let t = 0; t < indices.length; t += 3) {
    const a = 3 * indices[t], b = 3 * indices[t + 1], c = 3 * indices[t + 2];
    const ax = positions[a], ay = positions[a + 1], bx = positions[b], by = positions[b + 1], cx = positions[c], cy = positions[c + 1];
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (det <= 1e-12) continue; // only upward triangles bound a column from above
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - x0) / dx - 1e-9)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - x0) / dx + 1e-9));
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - y0) / dy - 1e-9)), j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - y0) / dy + 1e-9));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const px = x0 + i * dx - ax, py = y0 + j * dy - ay;
      const v = (px * (cy - ay) - py * (cx - ax)) / det, w = ((bx - ax) * py - (by - ay) * px) / det;
      if (v < -1e-9 || w < -1e-9 || v + w > 1 + 1e-9) continue;
      const z = positions[a + 2] + v * (positions[b + 2] - positions[a + 2]) + w * (positions[c + 2] - positions[a + 2]);
      if (z > top[i * ny + j]) top[i * ny + j] = z;
    }
  }
  return top;
}

/** Height of the top surface at any point, −Infinity outside; upward triangles are kept in 2D bins. */
function topLookup(positions, indices, box) {
  const size = 2.5;
  const nx = Math.ceil((box.max[0] - box.min[0]) / size) + 1, ny = Math.ceil((box.max[1] - box.min[1]) / size) + 1;
  const bin = (v, k) => Math.floor((v - box.min[k]) / size);
  const bins = Array.from({ length: nx * ny }, () => []);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [3 * indices[t], 3 * indices[t + 1], 3 * indices[t + 2]];
    const ax = positions[a], ay = positions[a + 1];
    const ux = positions[b] - ax, uy = positions[b + 1] - ay, vx = positions[c] - ax, vy = positions[c + 1] - ay;
    const det = ux * vy - uy * vx;
    if (det <= 1e-12) continue;
    const az = positions[a + 2], uz = positions[b + 2] - az, vz = positions[c + 2] - az;
    const triangle = [ax, ay, az, vy / det, -vx / det, -uy / det, ux / det, uz, vz];
    for (let i = bin(ax + Math.min(0, ux, vx), 0); i <= bin(ax + Math.max(0, ux, vx), 0); i++) {
      for (let j = bin(ay + Math.min(0, uy, vy), 1); j <= bin(ay + Math.max(0, uy, vy), 1); j++) bins[i * ny + j].push(...triangle);
    }
  }
  const packed = bins.map((list) => Float64Array.from(list));
  return (x, y) => {
    const i = bin(x, 0), j = bin(y, 1);
    if (i < 0 || j < 0 || i >= nx || j >= ny) return -Infinity;
    const list = packed[i * ny + j];
    let top = -Infinity;
    for (let q = 0; q < list.length; q += 9) {
      const px = x - list[q], py = y - list[q + 1];
      const v = list[q + 3] * px + list[q + 4] * py, w = list[q + 5] * px + list[q + 6] * py;
      if (v < -1e-9 || w < -1e-9 || v + w > 1 + 1e-9) continue;
      top = Math.max(top, list[q + 2] + v * list[q + 7] + w * list[q + 8]);
    }
    return top;
  };
}

/**
 * Reference height S(x,y): the lowest surface above the sample whose slope stays under MAX_SLOPE.
 * It equals the top of the sample wherever that is gentle and carries on smoothly over rounded
 * edges, where the true top drops with unbounded slope at the silhouette.
 */
function referenceHeight(positions, indices, box) {
  const half = [0, 1].map((k) => Math.ceil(((box.max[k] - box.min[k]) / 2 + RASTER_MARGIN) / RASTER));
  const mid = [0, 1].map((k) => (box.max[k] + box.min[k]) / 2);
  const g = { x0: mid[0] - half[0] * RASTER, y0: mid[1] - half[1] * RASTER, dx: RASTER, dy: RASTER, nx: 2 * half[0] + 1, ny: 2 * half[1] + 1 };
  const top = rasterTop(positions, indices, g);
  const { nx, ny } = g;
  // A cone from the highest point reaches the ground within this radius, so nothing is cut off.
  const radius = Math.ceil((box.max[2] - box.min[2]) / MAX_SLOPE / RASTER);
  const cone = [];
  for (let a = -radius; a <= radius; a++) for (let b = -radius; b <= radius; b++) {
    if (Math.hypot(a, b) <= radius) cone.push([a, b, MAX_SLOPE * RASTER * Math.hypot(a, b)]);
  }
  // Only nodes next to a steep drop can raise anything: on gentle ground the nodes further out along
  // the same ray already carry a cone that is at least as high.
  const steepNear = (i, j, z) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const p = i + a, q = j + b;
      if (p >= 0 && q >= 0 && p < nx && q < ny && z - top[p * ny + q] > MAX_SLOPE * RASTER * Math.hypot(a, b)) return true;
    }
    return false;
  };
  const height = top.slice();
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const z = top[i * ny + j];
    if (z === -Infinity) continue;
    if (!steepNear(i, j, z)) continue;
    for (const [a, b, drop] of cone) {
      const p = i + a, q = j + b;
      if (p < 0 || q < 0 || p >= nx || q >= ny) continue;
      if (z - drop > height[p * ny + q]) height[p * ny + q] = z - drop;
    }
  }
  return { ...g, top, height };
}

/** Quadratic B-spline over the raster: C1, and within hundredths of a millimetre of the nodes. */
function sampleHeight({ x0, y0, nx, ny, height }, x, y) {
  const u = (x - x0) / RASTER + 0.5, v = (y - y0) / RASTER + 0.5;
  const i = Math.max(1, Math.min(nx - 2, Math.floor(u))), j = Math.max(1, Math.min(ny - 2, Math.floor(v)));
  const s = u - i, t = v - j;
  const wx = [0.5 * (1 - s) ** 2, 0, 0.5 * s * s], wy = [0.5 * (1 - t) ** 2, 0, 0.5 * t * t];
  wx[1] = 1 - wx[0] - wx[2];
  wy[1] = 1 - wy[0] - wy[2];
  let sum = 0;
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) sum += wx[a] * wy[b] * height[(i + a - 1) * ny + j + b - 1];
  return sum;
}

/** Fraction of each flow cell covered by the footprint. */
function cellCoverage(positions, indices, grid) {
  const fine = 5;
  const dx = grid.dx / fine, dy = grid.dy / fine;
  const nx = grid.nx * fine, ny = grid.ny * fine;
  const top = rasterTop(positions, indices, { x0: grid.x0 + dx / 2, y0: grid.y0 + dy / 2, dx, dy, nx, ny });
  const cover = new Float64Array(grid.nx * grid.ny);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    if (top[i * ny + j] > -Infinity) cover[Math.floor(i / fine) * grid.ny + Math.floor(j / fine)] += 1 / (fine * fine);
  }
  return cover;
}

/** Vertices on the support, and top vertices standing above that patch. */
function supportedVertices(positions, indices) {
  const base = new Set(), top = new Set();
  const flipped = [];
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [indices[t], indices[t + 1], indices[t + 2]];
    const [a, b, c] = corners.map((v) => 3 * v);
    const up = (positions[b] - positions[a]) * (positions[c + 1] - positions[a + 1]) - (positions[b + 1] - positions[a + 1]) * (positions[c] - positions[a]);
    if (up > 1e-9) corners.forEach((v) => top.add(v));
    else if (corners.every((v) => positions[3 * v + 2] <= 1e-9)) {
      corners.forEach((v) => base.add(v));
      flipped.push(corners[0], corners[2], corners[1]);
    }
  }
  const above = (v) => rasterTop(positions, flipped, { x0: positions[3 * v], y0: positions[3 * v + 1], dx: 1, dy: 1, nx: 1, ny: 1 })[0] > -Infinity;
  return { baseVertices: Uint32Array.from(base), topVertices: Uint32Array.from([...top].filter(above)) };
}

/** Lattice of points strictly inside the sample, where the orientation of the map is sampled. */
function interiorPoints(positions, indices, box) {
  const nx = 24, ny = 16, layers = 7;
  const dx = (box.max[0] - box.min[0]) / nx, dy = (box.max[1] - box.min[1]) / ny;
  const g = { x0: box.min[0] + dx / 2, y0: box.min[1] + dy / 2, dx, dy, nx, ny };
  const top = rasterTop(positions, indices, g);
  const mirrored = positions.map((v, i) => (i % 3 === 2 ? -v : v));
  const bottom = rasterTop(mirrored, indices.slice().reverse(), g);
  const points = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const c = i * ny + j;
    if (top[c] === -Infinity) continue;
    const low = -bottom[c], high = top[c];
    for (let k = 0; k < layers; k++) points.push(g.x0 + i * dx, g.y0 + j * dy, low + (high - low) * ((k + 0.5) / layers));
  }
  return Float64Array.from(points);
}

const WITNESSES = 16;

/** Triangles that are not connected to the largest piece of the surface, and the number of pieces. */
function looseTriangles(indices, vertexCount) {
  const parent = Uint32Array.from({ length: vertexCount }, (_, v) => v);
  const root = (v) => {
    while (parent[v] !== v) { parent[v] = parent[parent[v]]; v = parent[v]; }
    return v;
  };
  for (let t = 0; t < indices.length; t += 3) for (const e of [1, 2]) parent[root(indices[t + e])] = root(indices[t]);
  const size = new Map();
  for (let t = 0; t < indices.length; t += 3) size.set(root(indices[t]), (size.get(root(indices[t])) ?? 0) + 1);
  const [largest] = [...size].reduce((a, b) => (b[1] > a[1] ? b : a));
  const loose = [];
  for (let t = 0; t < indices.length / 3; t++) if (root(indices[3 * t]) !== largest) loose.push(t);
  return { pieces: size.size, loose };
}

/**
 * What a rest sample needs beyond a valid surface: it stands on the support, is one piece and does not
 * cross itself. Returns the first condition that is broken, or null. A shell inside another one passes
 * every local mesh check, but its volume would be counted twice.
 */
function restIssue(positions, indices, box) {
  const issue = (id, observed, limit, unit, witnesses, message) => ({ id, status: 'fail', observed, limit, unit, witnesses: witnesses.slice(0, WITNESSES), message });
  const lowest = box.min[2];
  if (lowest < -1e-9 || lowest > 1e-6) {
    const vertices = [];
    for (let v = 0; v < positions.length / 3; v++) if (positions[3 * v + 2] < -1e-9 || positions[3 * v + 2] === lowest) vertices.push(v);
    return issue('on-support', lowest, 0, 'mm', vertices, `The rest sample must stand on z = 0; its lowest point is at ${lowest.toFixed(3)} mm`);
  }
  const { pieces, loose } = looseTriangles(indices, positions.length / 3);
  if (pieces > 1) return issue('connected', pieces, 1, 'pieces', loose, `The rest sample must be one connected surface; this one has ${pieces} separate pieces`);
  const { count, pairs } = selfIntersections(positions, indices, { limit: WITNESSES });
  if (count > 0) return issue('self-intersection', count, 0, 'pairs', pairs, `The rest sample crosses itself in ${count} triangle pairs`);
  return null;
}

function computeRest(fixture) {
  const { positions, indices } = fixture.mesh;
  const report = validateMesh(positions, indices);
  const issues = report.checks.filter((c) => c.status === 'fail');
  if (issues.length) return { ok: false, issues, report };
  const box = boundingBox(positions);
  const issue = restIssue(positions, indices, box);
  if (issue) return { ok: false, issues: [issue], report: { ...report, ok: false, checks: [...report.checks, issue] } };
  const raster = referenceHeight(positions, indices, box);
  const heightAt = (x, y) => sampleHeight(raster, x, y);
  const grid = flowGrid(box);
  const cover = cellCoverage(positions, indices, grid);
  const cellHeight = new Float64Array(cover.length);
  for (let i = 0; i < grid.nx; i++) for (let j = 0; j < grid.ny; j++) {
    const c = i * grid.ny + j;
    const x = grid.x0 + (i + 0.5) * grid.dx, y = grid.y0 + (j + 0.5) * grid.dy;
    cellHeight[c] = cover[c] > 0 ? heightAt(x, y) : box.max[2];
  }
  // The spline may undercut a convex top by a few hundredths; the true top is the lower limit.
  // Rounding must not lift it over the sample either, or a press at rest height would touch it.
  const topAt = topLookup(positions, indices, box);
  const columnsOf = (points) => Float64Array.from({ length: points.length / 3 },
    (_, i) => Math.min(box.max[2], Math.max(heightAt(points[3 * i], points[3 * i + 1]), topAt(points[3 * i], points[3 * i + 1]), points[3 * i + 2])));
  const column = columnsOf(positions);
  const length = box.max[0] - box.min[0];
  const sections = [['1/4', 0.25], ['1/2', 0.5], ['3/4', 0.75]].map(([label, f]) => {
    const restX = box.min[0] + f * length;
    return { label, restX, loops: sectionEdgeLoops(positions, indices, 0, restX) };
  });
  return {
    ok: true, issues: [], report, box, height: box.max[2], volume: signedVolume(positions, indices),
    raster, grid, cover, cellHeight, column, columnsOf, sections,
    facing: facingMaterial(positions, indices, box), interior: interiorPoints(positions, indices, box),
    ...supportedVertices(positions, indices),
  };
}

const cache = new WeakMap();

/** Validates the rest mesh and derives everything build() needs. Cached; never throws on bad meshes. */
export function prepare(fixture) {
  if (!cache.has(fixture)) cache.set(fixture, computeRest(fixture));
  return cache.get(fixture);
}
