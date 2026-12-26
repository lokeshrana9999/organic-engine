// Exact plane cut of closed triangle solids on the CPU. The solved mesh is only read, never changed.
import { ShapeUtils, Vector2 } from 'three';

/**
 * Plane from the panel's sliders.
 * vertical: contains the z direction, turned by `azimuth`, moved `offset` mm along its normal.
 * horizontal: at `height` mm. `flip` keeps the other half.
 */
export function planeFrom({ kind, azimuth, offset, height, flip }) {
  let n, d;
  if (kind === 'horizontal') { n = [0, 0, 1]; d = height; }
  else { const a = azimuth * Math.PI / 180; n = [Math.cos(a), Math.sin(a), 0]; d = offset; }
  return flip ? { n: n.map((x) => -x), d: -d } : { n, d };
}

/**
 * Cut every solid with the plane n·p = d and keep n·p < d.
 * Triangles that cross are split at the exact intersection; the open cut is then closed with flat caps.
 * Points shared by two triangles are found by mesh edge, not by distance, so nothing is welded.
 *
 * @param {{positions:ArrayLike<number>, attributes:Object<string,{array:Float32Array,size:number}>, triangles:Uint32Array, owner:Uint16Array}} mesh
 * @returns {{positions:Float32Array, attributes:Object, triangles:Uint32Array, source:Uint32Array, sections:Array}}
 */
export function cutMesh(mesh, { n, d }) {
  const { positions: P, triangles: T, owner } = mesh;
  const nv = P.length / 3;
  const dist = new Float64Array(nv);
  for (let i = 0; i < nv; i++) dist[i] = P[3 * i] * n[0] + P[3 * i + 1] * n[1] + P[3 * i + 2] * n[2] - d;
  const inside = (i) => dist[i] < 0;

  const cuts = new Map();            // mesh edge -> index of the new point
  const cutA = [], cutB = [], cutT = [];
  const point = (a, b) => {
    if (a > b) [a, b] = [b, a];
    const key = a * nv + b;
    let id = cuts.get(key);
    if (id === undefined) {
      id = nv + cutA.length;
      cuts.set(key, id); cutA.push(a); cutB.push(b); cutT.push(dist[a] / (dist[a] - dist[b]));
    }
    return id;
  };

  const out = [], source = [], next = new Map();
  for (let t = 0; t < T.length / 3; t++) {
    const v = [T[3 * t], T[3 * t + 1], T[3 * t + 2]];
    const s = v.map(inside);
    const k = s[0] + s[1] + s[2];
    if (k === 3) { out.push(v[0], v[1], v[2]); source.push(t); continue; }
    if (k === 0) continue;
    // rotate so that v0 is the vertex alone on its side
    const alone = k === 1 ? s.indexOf(true) : s.indexOf(false);
    const a = v[alone], b = v[(alone + 1) % 3], c = v[(alone + 2) % 3];
    const ab = point(a, b), ca = point(c, a);
    if (k === 1) { out.push(a, ab, ca); source.push(t); next.set(ca, ab); }
    else { out.push(ab, b, c, ab, c, ca); source.push(t, t); next.set(ab, ca); }
  }

  const total = nv + cutA.length;
  const positions = new Float32Array(total * 3);
  positions.set(P);
  const attributes = {};
  for (const [name, { array, size }] of Object.entries(mesh.attributes)) {
    const a = new Float32Array(total * size);
    a.set(array);
    attributes[name] = { array: a, size };
  }
  const exact = new Float64Array(cutA.length * 3);
  for (let i = 0; i < cutA.length; i++) {
    const a = cutA[i], b = cutB[i], t = cutT[i];
    for (let c = 0; c < 3; c++) positions[3 * (nv + i) + c] = exact[3 * i + c] = P[3 * a + c] + (P[3 * b + c] - P[3 * a + c]) * t;
    for (const [name, { array, size }] of Object.entries(mesh.attributes)) {
      const o = attributes[name].array;
      for (let c = 0; c < size; c++) o[(nv + i) * size + c] = array[a * size + c] + (array[b * size + c] - array[a * size + c]) * t;
    }
  }

  // walk the oriented cut edges into closed loops, solid by solid
  const u = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [-n[1], n[0], 0];
  const w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const flat = (id) => { const i = 3 * (id - nv); return new Vector2(exact[i] * u[0] + exact[i + 1] * u[1] + exact[i + 2] * u[2], exact[i] * w[0] + exact[i + 1] * w[1] + exact[i + 2] * w[2]); };
  const bySolid = new Map();
  let openLoops = 0;
  while (next.size) {
    const start = next.keys().next().value;
    const ids = [];
    let at = start;
    do { ids.push(at); const to = next.get(at); next.delete(at); at = to; } while (at !== undefined && at !== start && next.has(at));
    if (at !== start) { openLoops++; continue; }
    if (ids.length < 3) continue;
    const pts = ids.map(flat);
    const solid = owner[cutA[start - nv]];
    if (!bySolid.has(solid)) bySolid.set(solid, []);
    bySolid.get(solid).push({ ids, pts, area: ShapeUtils.area(pts) });
  }
  const sections = [];
  for (const [solid, loops] of bySolid) {
    const outer = loops.filter((l) => l.area > 0), holes = loops.filter((l) => l.area <= 0);
    const triangles = [];
    for (const o of outer) {
      const mine = holes.filter((h) => contains(o.pts, h.pts[0]));
      const ids = [...o.ids, ...mine.flatMap((h) => h.ids)];
      for (const f of ShapeUtils.triangulateShape(o.pts.slice(), mine.map((h) => h.pts.slice()))) triangles.push(ids[f[0]], ids[f[1]], ids[f[2]]);
    }
    sections.push({ solid, loops: loops.map((l) => l.ids), triangles, area: loops.reduce((s, l) => s + l.area, 0) });
  }
  return { positions, attributes, triangles: Uint32Array.from(out), source: Uint32Array.from(source), sections, openLoops };
}

function contains(poly, p) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
