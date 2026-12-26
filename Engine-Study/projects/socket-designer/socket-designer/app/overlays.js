// Builds overlay groups from a core result. Each builder returns a THREE.Group or null.
import * as THREE from 'three';
import { sectionMesh, curvatureCombs } from '../src/core/index.js';
import { add, at, cross, dot, length, loopPlane, normalize, sub, edgeSet } from './geometry.js';

/** The overlay menu doubles as the colour key, so every entry names its mark. */
export const OVERLAYS = [
  { key: 'flow', label: 'Edge flow', color: '--ov-flow', mark: 'line', hint: 'Adapter rings and columns' },
  { key: 'transition', label: 'Transition loops', color: '--ov-transition', mark: 'line', hint: 'Loops where the vertex count changes' },
  { key: 'extraordinary', label: 'Extraordinary vertices', color: '--ov-extraordinary', mark: 'dot', hint: 'Vertices where edge flow is redirected' },
  { key: 'combs', label: 'Curvature combs', color: '--ov-comb', mark: 'comb', hint: 'Comb length is proportional to curvature' },
  { key: 'seams', label: 'Seam markers', color: '--ov-seam', mark: 'dot', hint: 'Start of the vertex correspondence on each loop' },
  { key: 'anchors', label: 'Pinned and held rings', color: '--ov-pinned', color2: '--ov-held', mark: 'line2', hint: 'Panel perimeter is pinned; held ring and everything below must not move' },
  { key: 'envelope', label: 'Installation envelope', color: '--ov-envelope', mark: 'dash', hint: 'Keep-in box, fixed to the unflexed aperture frame' },
  { key: 'tangents', label: 'Tangents at joints', color: '--ov-tangent', mark: 'arrow', hint: 'Measured surface direction at the aperture and mount' },
  { key: 'probe', label: 'Connectivity probe', color: '--ov-probe', mark: 'line', hint: 'Route and cross-sections, drawn through the surface' },
];

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Lookup tables for one result: vertex ID to index, base edges, refinement midpoints. */
export function meshIndex(result) {
  const { mesh, model } = result, indexOf = new Map();
  mesh.vertexIds.forEach((id, i) => indexOf.set(id, i));
  const edges = edgeSet(mesh.triangles, mesh.vertexIds.length), midpoints = new Map();
  const key = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (const [id, a, b] of model?.parentage?.generated ?? []) midpoints.set(key(indexOf.get(a), indexOf.get(b)), indexOf.get(id));
  const p = (i) => at(mesh.positions, i);
  return {
    indexOf, p,
    connected: (a, b) => edges.has(a, b) || midpoints.has(key(a, b)),
    /** Points along a base edge, through its refinement midpoint when there is one. */
    path: (a, b) => { const m = midpoints.get(key(a, b)); return m === undefined ? [p(a), p(b)] : [p(a), p(m), p(b)]; },
  };
}

const ringSegments = (index, indices, out = []) => {
  indices.forEach((a, i) => {
    const path = index.path(a, indices[(i + 1) % indices.length]);
    for (let k = 1; k < path.length; k++) out.push(...path[k - 1], ...path[k]);
  });
  return out;
};

/** Pairs (i, j) of vertices in neighbouring rings that share a column edge. */
function columnPairs(index, from, to) {
  const n = from.length, m = to.length, pairs = [];
  if (n === m) {
    // Quads carry one diagonal. The true column offset is the connected one with the shortest edges.
    let best = null;
    for (let d = -2; d <= 2; d++) {
      let hits = 0, total = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + d + n) % n;
        if (index.connected(from[i], to[j])) { hits++; total += length(sub(index.p(from[i]), index.p(to[j]))); }
      }
      if (hits > n * 0.9 && (!best || total / hits < best.mean)) best = { d, mean: total / hits };
    }
    if (best) for (let i = 0; i < n; i++) pairs.push([from[i], to[(i + best.d + n) % n]]);
    return pairs;
  }
  for (const a of from) for (const b of to) if (index.connected(a, b)) pairs.push([a, b]);
  return pairs;
}

const label = (point, text, tone) => ({ point, text, tone });

const centroid = (points) => points.reduce((s, q) => add(s, q), [0, 0, 0]).map((x) => x / points.length);

/** Sorts ring points by angle about an axis. */
function byAngle(points, axis) {
  const c = centroid(points), u = normalize(cross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(axis, u);
  return points.map((q) => { const d = sub(q, c); return [Math.atan2(dot(d, v), dot(d, u)), q]; }).sort((a, b) => a[0] - b[0]).map(([, q]) => q);
}

const builders = {
  flow(viewer, { result, index }) {
    const { rings } = result.model, segments = [];
    rings.forEach((ring, i) => {
      ringSegments(index, ring.indices, segments);
      if (!i) return;
      for (const [a, b] of columnPairs(index, rings[i - 1].indices, ring.indices)) {
        const path = index.path(a, b);
        for (let k = 1; k < path.length; k++) segments.push(...path[k - 1], ...path[k]);
      }
    });
    return [viewer.lines(segments, css('--ov-flow'), { width: 1.2 })];
  },

  transition(viewer, { result, index }) {
    const { rings } = result.model, segments = [];
    // Draw both sides of every change in vertex count.
    rings.forEach((ring, i) => {
      if (i && rings[i - 1].count !== ring.count) { ringSegments(index, rings[i - 1].indices, segments); ringSegments(index, ring.indices, segments); }
      else if (ring.zone === 'transition') ringSegments(index, ring.indices, segments);
    });
    return segments.length ? [viewer.lines(segments, css('--ov-transition'), { width: 2.4, order: 2, bias: 0.0009 })] : null;
  },

  extraordinary(viewer, { result, index }) {
    const list = result.model.extraordinary ?? [];
    return list.length ? [viewer.dots(list.map((e) => index.p(e.index ?? index.indexOf.get(e.id))), css('--ov-extraordinary'), { size: 9 })] : null;
  },

  combs(viewer, { result }) {
    const color = css('--ov-comb'), teeth = [], spine = [];
    for (const { points, tips } of curvatureCombs(result, { columns: 8, scale: 60 })) {
      points.forEach((q, i) => {
        teeth.push(...q, ...tips[i]);
        if (i) spine.push(...tips[i - 1], ...tips[i]);
      });
    }
    return teeth.length ? [viewer.lines(teeth, color, { width: 1.2 }), viewer.lines(spine, color, { width: 2 })] : null;
  },

  seams(viewer, { result, fixture, index }) {
    const { loops, parentage } = result.model;
    const remap = new Map((parentage?.idMap ?? []).filter(([kind]) => kind === 'tube').map(([, a, b]) => [a, b]));
    const find = (loop, part, tube) => {
      const id = loops[loop]?.seamId ?? part?.loops?.[loop]?.seamId;
      return index.indexOf.get(tube && remap.has(id) ? remap.get(id) : id);
    };
    const a = find('aperture', fixture?.panel), m = find('mount', fixture?.tube, true), out = [], labels = [];
    for (const [i, text] of [[a, 'Aperture seam'], [m, 'Mount seam']]) {
      if (i === undefined) continue;
      out.push(viewer.dots([index.p(i)], css('--ov-seam'), { size: 14, ring: '#1b1f24', onTop: true }));
      labels.push(label(index.p(i), text));
    }
    return out.length ? { objects: out, labels } : null;
  },

  anchors(viewer, { result, fixture, index }) {
    const { loops, anchorIds, frame } = result.model, out = [], labels = [];
    const perimeter = loops.perimeter.vertexIds.map((id) => index.p(index.indexOf.get(id)));
    out.push(viewer.polyline(perimeter, css('--ov-pinned'), { closed: true, width: 4 }));
    labels.push(label(perimeter[Math.floor(perimeter.length * 0.06)], `Pinned perimeter, ${anchorIds.pinned.length} vertices`));
    // The held ring is the first station at or past heldStation. Without tube stations (snapshots) use depth along n.
    const tube = fixture?.tube, held = new Set(anchorIds.held);
    let ring = [];
    if (tube) {
      const idMap = new Map((result.model.parentage?.idMap ?? []).filter(([kind]) => kind === 'tube').map(([, a, b]) => [a, b]));
      let best = Infinity;
      tube.vertexIds.forEach((source, i) => {
        const id = idMap.get(source) ?? source, s = tube.stations[i];
        if (!held.has(id) || s > best + 1e-9) return;
        if (s < best - 1e-9) { best = s; ring = []; }
        ring.push(index.p(index.indexOf.get(id)));
      });
      if (ring.length > 2) {
        ring = byAngle(ring, frame.n);
        labels.push(label(ring[Math.floor(ring.length / 4)], `Held ring, station ${Number(best.toFixed(2))} mm`));
      }
    }
    if (ring.length > 2) out.push(viewer.polyline(ring, css('--ov-held'), { closed: true, width: 4 }));
    const outlet = loops.outlet?.vertexIds.map((id) => index.p(index.indexOf.get(id)));
    if (outlet) out.push(viewer.polyline(outlet, css('--ov-held'), { closed: true, width: 2.5 }));
    return { objects: out, labels };
  },

  envelope(viewer, { result, fixture }) {
    const box = fixture?.panel?.installation;
    if (!box) return null;
    const { origin, u, v, n } = result.model.restFrame;
    const corner = (a, b, d) => add(add(add(origin, u, a * box.halfU), v, b * box.halfV), n, d * box.depth);
    const s = [];
    const edge = (p, q) => s.push(...p, ...q);
    for (const d of [0, 1]) {
      const c = [corner(-1, -1, d), corner(1, -1, d), corner(1, 1, d), corner(-1, 1, d)];
      c.forEach((p, i) => edge(p, c[(i + 1) % 4]));
    }
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) edge(corner(a, b, 0), corner(a, b, 1));
    return { objects: [viewer.lines(s, css('--ov-envelope'), { width: 1.6, dashed: true })], clip: false,
      labels: [label(corner(1, -1, 1), `Envelope ${2 * box.halfU} × ${2 * box.halfV} × ${box.depth} mm`)] };
  },

  tangents(viewer, { result, fixture, index }) {
    const { rings, frame } = result.model, color = css('--ov-tangent'), out = [], last = rings.length - 1;
    const size = loopPlane(rings[0].indices.map(index.p)).perimeter / 12;
    const fan = (pairs, fromEnd) => {
      const step = pairs.length / 8;
      for (let k = 0; k < 8; k++) {
        const [a, b] = pairs[Math.floor(k * step)], d = sub(index.p(b), index.p(a));
        out.push(viewer.arrow(index.p(fromEnd ? b : a), d, size, color));
      }
    };
    fan(columnPairs(index, rings[0].indices, rings[1].indices), false);
    fan(columnPairs(index, rings[last - 1].indices, rings[last].indices), true);
    const mount = loopPlane(rings[last].indices.map(index.p)), labels = [];
    const normal = dot(mount.normal, frame.n) < 0 ? mount.normal.map((x) => -x) : mount.normal;
    out.push(viewer.arrow(mount.centroid, normal, size * 1.8, color));
    labels.push(label(add(mount.centroid, normal, size * 1.8), 'Mount ring normal'));
    const cone = fixture?.tube?.incomingTangent;
    if (cone) out.push(viewer.lines([...mount.centroid, ...add(mount.centroid, normalize(cone.axis), size * 2.4)], css('--ov-envelope'), { width: 2, dashed: true, onTop: true }));
    return { objects: out, labels };
  },

  probe(viewer, { result }) {
    const color = css('--ov-probe'), { model, mesh, diagnostics } = result, out = [];
    out.push(viewer.polyline(model.centerline, color, { width: 3, onTop: true }));
    const stations = diagnostics?.probe?.stations ?? [], stride = Math.max(1, Math.ceil(stations.length / 12));
    for (let i = 0; i < stations.length; i += stride) {
      const { point, normal } = stations[i];
      // Keep the loop closest to the route; the same plane may also cut the panel far away.
      const loops = sectionMesh(mesh, { point, normal }).filter((l) => l.closed).map((l) => l.points);
      loops.sort((a, b) => length(sub(centroid(a), point)) - length(sub(centroid(b), point)));
      if (loops[0]) out.push(viewer.polyline(loops[0], color, { closed: true, width: 1.6, onTop: true, opacity: 0.75 }));
    }
    const { hits = [], open } = diagnostics?.probe ?? {};
    const end = model.centerline.at(-1);
    return { objects: out, clip: false, labels: diagnostics?.probe ? [label(end, open ? 'Route open' : `Route blocked, ${hits.length} hits`)] : [] };
  },
};

export function buildOverlay(name, viewer, context) {
  const made = builders[name](viewer, context);
  if (!made) return null;
  const { objects = made, labels = [], clip = true } = Array.isArray(made) ? {} : made;
  const group = new THREE.Group();
  group.add(...objects);
  group.userData.labels = labels;
  return { group, clip };
}

/** Marks vertices by ID. Returns the group and which IDs exist in the given mesh. */
export function markVertices(viewer, positions, indices, color, text) {
  const group = new THREE.Group(), points = indices.map((i) => at(positions, i));
  if (!points.length) return null;
  group.add(viewer.dots(points, color, { size: points.length > 40 ? 8 : 13, onTop: true, ring: '#1b1f24' }));
  group.userData.labels = text ? [{ point: points[0], text, tone: 'alert' }] : [];
  return group;
}

export function markTriangle(viewer, mesh, triangle, color, text) {
  const pts = [0, 1, 2].map((k) => at(mesh.positions, mesh.triangles[3 * triangle + k])), group = new THREE.Group();
  group.add(viewer.fill(pts.flat(), color, { opacity: 0.85, onTop: true }), viewer.polyline(pts, color, { closed: true, width: 3, onTop: true }));
  group.userData.labels = [{ point: centroid(pts), text, tone: 'alert' }];
  return { group, points: pts };
}
