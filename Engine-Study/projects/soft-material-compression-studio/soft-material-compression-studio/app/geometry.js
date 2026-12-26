// Display geometry derived from core results: shading normals, visible outlines, true cuts.
// Nothing here changes measured positions; it only turns them into drawable arrays.
import { ShapeUtils, Vector2 } from 'three';

const CREASE_COS = Math.cos((38 * Math.PI) / 180);

/** Per-fixture connectivity data. Connectivity is frozen during an edit, so this is built once. */
export class Topology {
  constructor(indices, restPositions) {
    this.indices = indices;
    const nT = indices.length / 3;
    const nV = restPositions.length / 3;
    const face = faceNormals(restPositions, indices);

    const start = new Uint32Array(nV + 1);
    for (const v of indices) start[v + 1]++;
    for (let v = 0; v < nV; v++) start[v + 1] += start[v];
    const fill = start.slice();
    const incident = new Uint32Array(indices.length);
    for (let c = 0; c < indices.length; c++) incident[fill[indices[c]]++] = Math.floor(c / 3);

    // For each corner, the faces it is smoothed with: those within the crease angle at rest.
    const offsets = new Uint32Array(indices.length + 1);
    const groups = [];
    for (let c = 0; c < indices.length; c++) {
      const t = Math.floor(c / 3);
      for (let k = start[indices[c]]; k < start[indices[c] + 1]; k++) {
        const u = incident[k];
        if (unitDot(face, t, u) > CREASE_COS) groups.push(u);
      }
      offsets[c + 1] = groups.length;
    }
    this.groupOffsets = offsets;
    this.groups = Uint32Array.from(groups);

    // Unique edges, with both neighbouring triangles where they exist.
    const seen = new Map();
    const edges = [];
    for (let t = 0; t < nT; t++) {
      for (let k = 0; k < 3; k++) {
        const a = indices[3 * t + k];
        const b = indices[3 * t + ((k + 1) % 3)];
        const key = a < b ? a * nV + b : b * nV + a;
        const other = seen.get(key);
        if (other === undefined) {
          seen.set(key, edges.length);
          edges.push([a, b, t, -1]);
        } else edges[other][3] = t;
      }
    }
    this.edges = Uint32Array.from(edges.flatMap((e) => [e[0], e[1]]));
    this.creases = edges.filter((e) => e[3] < 0 || unitDot(face, e[2], e[3]) <= CREASE_COS);
  }

  /** Unit normal for each triangle corner, area weighted inside its smoothing group. */
  cornerNormals(positions) {
    const face = faceNormals(positions, this.indices);
    const out = new Float32Array(this.indices.length * 3);
    for (let c = 0; c < this.indices.length; c++) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (let k = this.groupOffsets[c]; k < this.groupOffsets[c + 1]; k++) {
        const t = 3 * this.groups[k];
        x += face[t];
        y += face[t + 1];
        z += face[t + 2];
      }
      const length = Math.hypot(x, y, z) || 1;
      out[3 * c] = x / length;
      out[3 * c + 1] = y / length;
      out[3 * c + 2] = z / length;
    }
    return out;
  }
}

/** Unnormalised face normals (length = twice the area). */
function faceNormals(p, indices) {
  const out = new Float64Array(indices.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i];
    const b = 3 * indices[i + 1];
    const c = 3 * indices[i + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    out[i] = uy * vz - uz * vy;
    out[i + 1] = uz * vx - ux * vz;
    out[i + 2] = ux * vy - uy * vx;
  }
  return out;
}

function unitDot(face, t, u) {
  const a = 3 * t;
  const b = 3 * u;
  const dot = face[a] * face[b] + face[a + 1] * face[b + 1] + face[a + 2] * face[b + 2];
  return dot / (Math.hypot(face[a], face[a + 1], face[a + 2]) * Math.hypot(face[b], face[b + 1], face[b + 2]) || 1);
}

/** Spread an indexed per-vertex array over triangle corners. */
export function toCorners(values, indices, size) {
  const out = new Float32Array(indices.length * size);
  for (let c = 0; c < indices.length; c++) for (let k = 0; k < size; k++) out[c * size + k] = values[indices[c] * size + k];
  return out;
}

/**
 * Outline of a surface as seen from a camera: where the smooth normal turns away from the viewer,
 * plus creases that touch a front face. Returns line segments (xyz pairs).
 * eye is {point:[x,y,z]} for perspective or {direction:[x,y,z]} (towards the camera) for orthographic.
 */
export function viewOutline(topology, positions, normals, eye) {
  const { indices, creases } = topology;
  const out = [];
  const facing = new Float32Array(indices.length);
  const view = (v, k) => (eye.point ? eye.point[k] - positions[3 * v + k] : eye.direction[k]);
  for (let c = 0; c < indices.length; c++) {
    const v = indices[c];
    facing[c] = normals[3 * c] * view(v, 0) + normals[3 * c + 1] * view(v, 1) + normals[3 * c + 2] * view(v, 2);
  }
  for (let t = 0; t < indices.length; t += 3) {
    const signs = (facing[t] > 0) + (facing[t + 1] > 0) + (facing[t + 2] > 0);
    if (signs === 0 || signs === 3) continue;
    for (let k = 0; k < 3; k++) {
      const c = t + k;
      const d = t + ((k + 1) % 3);
      if (facing[c] > 0 === facing[d] > 0) continue;
      const f = facing[c] / (facing[c] - facing[d]);
      for (let j = 0; j < 3; j++) {
        const a = positions[3 * indices[c] + j];
        out.push(a + (positions[3 * indices[d] + j] - a) * f);
      }
    }
  }
  const front = (t) => t >= 0 && facing[3 * t] + facing[3 * t + 1] + facing[3 * t + 2] > 0;
  for (const [a, b, t, u] of creases) {
    if (!front(t) && !front(u)) continue;
    out.push(...positions.subarray(3 * a, 3 * a + 3), ...positions.subarray(3 * b, 3 * b + 3));
  }
  return Float32Array.from(out);
}

/** Closed polylines (xyz Float64Array each) to line segments. */
export function loopsToSegments(loops) {
  const out = [];
  for (const loop of loops) {
    const n = loop.length / 3;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      out.push(loop[3 * i], loop[3 * i + 1], loop[3 * i + 2], loop[3 * j], loop[3 * j + 1], loop[3 * j + 2]);
    }
  }
  return Float32Array.from(out);
}

/** Loops of vertex indices to closed polylines. */
export const indexLoops = (loops, positions) =>
  loops.map((loop) => Float64Array.from(Array.from(loop).flatMap((v) => Array.from(positions.subarray(3 * v, 3 * v + 3)))));

/**
 * Remove the material on one side of a plane by splitting the triangles that cross it.
 * Keeps axis*side <= offset*side. Input and output are triangle soups of corner attributes.
 */
export function cutAway({ positions, normals, values }, axis, offset, side) {
  const out = { positions: [], normals: [], values: [] };
  const distance = (c) => (offset - positions[3 * c + axis]) * side;
  const emit = (c, d, f) => {
    for (let k = 0; k < 3; k++) {
      const p = positions[3 * c + k];
      const n = normals[3 * c + k];
      out.positions.push(p + (positions[3 * d + k] - p) * f);
      out.normals.push(n + (normals[3 * d + k] - n) * f);
    }
    out.values.push(values[c] + (values[d] - values[c]) * f);
  };
  for (let t = 0; t < positions.length / 3; t += 3) {
    const corners = [];
    for (let k = 0; k < 3; k++) {
      const c = t + k;
      const d = t + ((k + 1) % 3);
      const a = distance(c);
      const b = distance(d);
      if (a >= 0) corners.push([c, c, 0]);
      if (a >= 0 !== b >= 0) corners.push([c, d, a / (a - b)]);
    }
    for (let k = 1; k + 1 < corners.length; k++) for (const corner of [corners[0], corners[k], corners[k + 1]]) emit(...corner);
  }
  return {
    positions: Float32Array.from(out.positions),
    normals: Float32Array.from(out.normals),
    values: Float32Array.from(out.values),
  };
}

/** Fill the cut face from the section loops themselves, holes included. Returns a triangle soup. */
export function capFromLoops(loops, axis) {
  const [u, v] = axis === 0 ? [1, 2] : [0, 2];
  const flat = loops
    .map((loop) => {
      const points = [];
      for (let i = 0; i < loop.length; i += 3) points.push(new Vector2(loop[i + u], loop[i + v]));
      return { loop, points, area: ShapeUtils.area(points) };
    })
    .filter((l) => Math.abs(l.area) > 1e-9);
  const isHole = (a) => flat.some((b) => b !== a && Math.abs(b.area) > Math.abs(a.area) && a.area * b.area < 0 && inside(a.points[0], b.points));
  const holes = flat.filter(isHole);
  const out = [];
  for (const outer of flat.filter((l) => !holes.includes(l))) {
    const own = holes.filter((hole) => inside(hole.points[0], outer.points));
    const vertices = [outer, ...own].flatMap((l) => Array.from({ length: l.points.length }, (_, i) => l.loop.subarray(3 * i, 3 * i + 3)));
    for (const tri of ShapeUtils.triangulateShape(outer.points, own.map((o) => o.points))) for (const i of tri) out.push(...vertices[i]);
  }
  return Float32Array.from(out);
}

function inside(point, polygon) {
  let odd = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}
