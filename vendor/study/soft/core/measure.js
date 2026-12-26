// Measurements read from triangles only. Nothing here knows how a mesh was made.

/** Signed volume (mm³) by the divergence theorem; positive for outward CCW triangles. */
export function signedVolume(positions, indices) {
  let six = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = 3 * indices[t], b = 3 * indices[t + 1], c = 3 * indices[t + 2];
    const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
    const bx = positions[b], by = positions[b + 1], bz = positions[b + 2];
    const cx = positions[c], cy = positions[c + 1], cz = positions[c + 2];
    six += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return six / 6;
}

const AXIS_INDEX = { x: 0, y: 1, z: 2 };

function axisIndex(axis) {
  const k = typeof axis === 'number' ? axis : AXIS_INDEX[axis];
  if (k !== 0 && k !== 1 && k !== 2) throw new RangeError(`Unknown axis: ${axis}`);
  return k;
}

/**
 * Closed section curves as mesh-edge references: each point is a + t (b - a).
 * A vertex exactly on the plane counts as being on the positive side. That rule makes every
 * crossed triangle contribute exactly one segment, so loops of a closed mesh always close.
 * Returns [{a: Uint32Array, b: Uint32Array, t: Float64Array, closed}] running counter-clockwise
 * around material when seen from the positive axis.
 */
export function sectionEdgeLoops(positions, indices, axis, offset) {
  const k = axisIndex(axis);
  const n = positions.length / 3;
  const next = new Map();
  const above = (v) => positions[3 * v + k] >= offset;
  // An edge is the same crossing for both triangles that share it.
  const key = (p, q) => (p < q ? p * n + q : q * n + p);
  for (let t = 0; t < indices.length; t += 3) {
    let enter = -1, leave = -1;
    for (let e = 0; e < 3; e++) {
      const p = indices[t + e], q = indices[t + ((e + 1) % 3)];
      if (above(p) === above(q)) continue;
      if (above(q)) enter = key(p, q); else leave = key(p, q);
    }
    if (enter >= 0) next.set(leave, enter);
  }
  const loops = [];
  while (next.size) {
    const start = next.keys().next().value;
    const keys = [];
    let at = start;
    while (next.has(at)) {
      keys.push(at);
      const to = next.get(at);
      next.delete(at);
      at = to;
    }
    const closed = at === start;
    if (!closed) keys.push(at);
    const a = new Uint32Array(keys.length), b = new Uint32Array(keys.length), s = new Float64Array(keys.length);
    keys.forEach((edge, i) => {
      a[i] = Math.floor(edge / n);
      b[i] = edge % n;
      const da = positions[3 * a[i] + k] - offset, db = positions[3 * b[i] + k] - offset;
      s[i] = da / (da - db);
    });
    loops.push({ a, b, t: s, closed });
  }
  return loops;
}

/** xyz positions of edge-referenced points on any pose of the same connectivity. */
export function edgePoints(loop, positions) {
  const out = new Float64Array(3 * loop.a.length);
  for (let i = 0; i < loop.a.length; i++) {
    const a = 3 * loop.a[i], b = 3 * loop.b[i], t = loop.t[i];
    for (let k = 0; k < 3; k++) out[3 * i + k] = positions[a + k] + t * (positions[b + k] - positions[a + k]);
  }
  return out;
}

/** Section curves of the plane axis = offset: [{axis, offset, points: Float64Array xyz, closed}]. */
export function sectionLoops(positions, indices, axis, offset) {
  const k = axisIndex(axis);
  return sectionEdgeLoops(positions, indices, k, offset).map((loop) => {
    const points = edgePoints(loop, positions);
    for (let i = k; i < points.length; i += 3) points[i] = offset;
    return { axis: 'xyz'[k], offset, points, closed: loop.closed };
  });
}

/** Enclosed area (mm²); holes count negative because their loops run the other way. */
export function sectionArea(loops) {
  let twice = 0;
  for (const { axis, points } of loops) {
    const k = axisIndex(axis), u = (k + 1) % 3, v = (k + 2) % 3;
    const m = points.length;
    for (let i = 0, j = m - 3; i < m; j = i, i += 3) {
      twice += points[j + u] * points[i + v] - points[i + u] * points[j + v];
    }
  }
  return twice / 2;
}

/** Volume (mm³) from n midpoint section areas, independent of signedVolume. */
export function volumeFromSections(positions, indices, axis = 'x', n = 200) {
  const k = axisIndex(axis);
  let lo = Infinity, hi = -Infinity;
  for (let i = k; i < positions.length; i += 3) {
    lo = Math.min(lo, positions[i]);
    hi = Math.max(hi, positions[i]);
  }
  const step = (hi - lo) / n;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += sectionArea(sectionLoops(positions, indices, k, lo + (i + 0.5) * step));
  return sum * step;
}

export function boundingBox(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const k = i % 3;
    if (positions[i] < min[k]) min[k] = positions[i];
    if (positions[i] > max[k]) max[k] = positions[i];
  }
  return { min, max };
}
