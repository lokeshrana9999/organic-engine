/**
 * Cuts the triangles with a plane. Each crossed edge yields one point, shared by its two triangles,
 * so the pieces chain into polylines without any tolerance. A vertex exactly on the plane counts
 * as being on its positive side.
 * @param {{origin:number[], normal:number[]}} plane
 * @param {{base?:boolean}} [options] cut the undisplaced surface instead
 * @returns {{polylines:Float64Array[], closed:boolean[], units:"mm"}}
 */
export function sectionMesh(mesh, { origin, normal }, { base = false } = {}) {
  const P = base ? mesh.basePositions : mesh.positions, tri = mesh.indices, n = P.length / 3;
  const size = Math.hypot(...normal);
  if (!(size > 0)) throw new RangeError('The section plane needs a normal with positive length');
  const [a, b, c] = normal.map((q) => q / size), w = a * origin[0] + b * origin[1] + c * origin[2];
  const dist = new Float64Array(n);
  for (let i = 0; i < n; i++) dist[i] = a * P[3 * i] + b * P[3 * i + 1] + c * P[3 * i + 2] - w;
  const points = [], ids = new Map(), links = [];
  const cross = (p, q) => {
    const lo = Math.min(p, q), hi = Math.max(p, q), key = lo * n + hi;
    let id = ids.get(key);
    if (id === undefined) {
      const t = dist[lo] / (dist[lo] - dist[hi]);
      id = points.length; ids.set(key, id); links.push([]);
      points.push([0, 1, 2].map((k) => P[3 * lo + k] + t * (P[3 * hi + k] - P[3 * lo + k])));
    }
    return id;
  };
  for (let t = 0; t < tri.length; t += 3) {
    const v = [tri[t], tri[t + 1], tri[t + 2]], s = v.map((q) => dist[q] >= 0);
    if (s[0] === s[1] && s[1] === s[2]) continue;
    const odd = s[0] === s[1] ? 2 : s[0] === s[2] ? 1 : 0; // the corner alone on its side
    const p = cross(v[odd], v[(odd + 1) % 3]), q = cross(v[odd], v[(odd + 2) % 3]);
    links[p].push(q); links[q].push(p);
  }
  const used = new Uint8Array(points.length), polylines = [], closed = [];
  const walk = (first) => {
    const line = [first]; used[first] = 1;
    for (let at = first; ;) {
      const next = links[at].find((q) => !used[q]);
      if (next === undefined) return [line, line.length > 2 && links[at].includes(first)];
      used[next] = 1; line.push(next); at = next;
    }
  };
  const collect = (i) => { const [line, loop] = walk(i); if (loop) line.push(line[0]); polylines.push(Float64Array.from(line.flatMap((q) => points[q]))); closed.push(loop); };
  for (let i = 0; i < points.length; i++) if (!used[i] && links[i].length === 1) collect(i);
  for (let i = 0; i < points.length; i++) if (!used[i]) collect(i);
  return { polylines, closed, units: 'mm' };
}

/** Address of a point given by a triangle index and barycentric weights (for picking and painting). */
export function locate(mesh, triangle, barycentric) {
  const A = mesh.addresses, corners = [0, 1, 2].map((k) => mesh.indices[3 * triangle + k]);
  // The pointed tip has no v of its own, so it does not take part in the average of v.
  const tip = corners.map((p) => mesh.regionIds[p] === 3 && A[2 * p] === 1 && mesh.materials.length === 3 && mesh.regionIds.includes(0));
  let u = 0, v = 0, share = 0;
  corners.forEach((p, k) => {
    u += barycentric[k] * A[2 * p];
    if (!tip[k]) { v += barycentric[k] * A[2 * p + 1]; share += barycentric[k]; }
  });
  v = share > 1e-12 ? v / share : 0;
  return { region: u < 0 ? 'stem' : 'blade', side: v > 0 ? 'L' : v < 0 ? 'R' : 'M', u, v };
}
