// Slices the displayed triangles with a plane and measures the outline that comes out. It reads only
// vertex positions and indices, never the design parameters.

/**
 * @param {Float32Array} x displayed vertex positions
 * @param {Uint32Array} indices displayed triangles
 * @param {{ point: number[], normal: number[] }} plane
 * @returns {{ loops: { points: number[][], closed: boolean, perimeter: number, area: number, centre: number[] }[], triangles: number }}
 */
export function sliceTriangles(x, indices, { point, normal }) {
  const n = x.length / 3, side = new Float64Array(n);
  for (let i = 0; i < n; i++) side[i] = (x[3 * i] - point[0]) * normal[0] + (x[3 * i + 1] - point[1]) * normal[1] + (x[3 * i + 2] - point[2]) * normal[2];
  // A vertex exactly on the plane counts as downstream, so each cut edge has two distinct ends.
  const up = (i) => side[i] >= 0, nodes = new Map();
  const node = (a, b) => {
    const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * n + hi;
    if (!nodes.has(key)) {
      const f = side[lo] / (side[lo] - side[hi]);
      nodes.set(key, { p: [0, 1, 2].map((k) => x[3 * lo + k] + (x[3 * hi + k] - x[3 * lo + k]) * f), links: [], seen: false });
    }
    return nodes.get(key);
  };
  let triangles = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2];
    if (up(a) === up(b) && up(b) === up(c)) continue;
    const ends = [];
    if (up(a) !== up(b)) ends.push(node(a, b));
    if (up(b) !== up(c)) ends.push(node(b, c));
    if (up(c) !== up(a)) ends.push(node(c, a));
    ends[0].links.push(ends[1]); ends[1].links.push(ends[0]);
    triangles++;
  }
  const loops = [];
  const trace = (from) => {
    const points = [];
    for (let at = from; at; at = at.links.find((l) => !l.seen)) { at.seen = true; points.push(at.p); }
    return points;
  };
  // Open runs start at a mesh boundary, so walk those before the closed ones.
  for (const v of nodes.values()) if (!v.seen && v.links.length === 1) loops.push(measure(trace(v), false));
  for (const v of nodes.values()) if (!v.seen) loops.push(measure(trace(v), true));
  return { loops, triangles };
}

function measure(points, closed) {
  let perimeter = 0;
  const A = [0, 0, 0], centre = [0, 0, 0], o = points[0];
  points.forEach((a, i) => {
    for (let k = 0; k < 3; k++) centre[k] += a[k] / points.length;
    if (!closed && i === points.length - 1) return;
    const b = points[(i + 1) % points.length], u = a.map((v, k) => v - o[k]), w = b.map((v, k) => v - o[k]);
    perimeter += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    for (let k = 0; k < 3; k++) A[k] += (u[(k + 1) % 3] * w[(k + 2) % 3] - u[(k + 2) % 3] * w[(k + 1) % 3]) / 2;
  });
  return { points, closed, perimeter, area: closed ? Math.hypot(...A) : null, centre };
}

/** The loop that belongs to the duct at the cut station: the one centred nearest the route. */
export function nearestLoop(loops, point) {
  const far = (l) => Math.hypot(...l.centre.map((v, k) => v - point[k]));
  return loops.reduce((best, l) => (!best || far(l) < far(best) ? l : best), null);
}
