// What is drawn over an asset to show a measure or a finding: colours with lines of equal value, the triangles of a fault, and
// the outline of the shape at rest. A map can be read without its colours: every line has its number, and so have the extremes.
import * as T from 'three';
import type { Asset } from './scene.ts';

type Three = [number, number, number];
export interface Address { part: string; chart?: string; u?: number; v?: number }
export interface Extreme { value: number; at: Three; vertex: number; address: Address }
export interface ValueMap { kind: 'contact' | 'gap' | 'thickness' | 'strain'; unit: 'mm' | 'ratio'; from: number; to: number; least?: Extreme; greatest?: Extreme; limits: { name: string; value: number }[]; values: Float32Array }
export interface Fault { fault: number; check: string; outcome: string; code: string; message: string; parts: string[]; at?: Three; observed?: number; limit?: number; unit?: string; first?: { triangle: number; at: Three } & Address; triangles?: [Three, Three, Three][] }
export interface Overlay { map?: ValueMap; rest?: Float32Array }

/** Dark to light, even in lightness, so it also reads in grey. The second runs both ways from no change. */
const RISING = ['#440154', '#46327e', '#365c8d', '#277f8e', '#1fa187', '#4ac16d', '#a0da39', '#fde725'], BOTH = ['#053061', '#2166ac', '#67a9cf', '#d1e5f0', '#f7f7f7', '#fddbc7', '#ef8a62', '#b2182b', '#67001f'];
const NOTHING = '#b9beb5';
export const FAULT_INK = '#c81e1e', LEVEL_INK = '#111111', REST_INK = '#0b5cad';
export const TITLES: Record<ValueMap['kind'], string> = { contact: 'Contact: distance to what it rests on', gap: 'Gap: distance to the nearest other surface', thickness: 'Thickness: through to the other side', strain: 'Strain: longer or shorter than at rest' };
const scaleOf = (kind: ValueMap['kind']): string[] => (kind === 'strain' ? BOTH : RISING);

/** A value in words, with its unit. */
export const inUnits = ({ unit }: Pick<ValueMap, 'unit'>, x: number): string => (unit === 'mm' ? `${Number(x.toPrecision(3))} mm` : `${x > 0 ? '+' : ''}${Number((100 * x).toPrecision(3))}%`);

export function readOverlay(bytes: ArrayBuffer): Overlay {
  const long = new DataView(bytes).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, long))) as { map?: Omit<ValueMap, 'values'>; values: number; rest: number };
  return { ...(head.map ? { map: { ...head.map, values: new Float32Array(bytes, 4 + long, head.values) } } : {}), ...(head.rest ? { rest: new Float32Array(bytes, 4 + long + 4 * head.values, head.rest) } : {}) };
}

/** Round numbers inside the scale, some six of them. */
export function levelsOf({ from, to }: Pick<ValueMap, 'from' | 'to'>): number[] {
  const rough = (to - from) / 6, ten = 10 ** Math.floor(Math.log10(rough)), step = ten * ([1, 2, 2.5, 5, 10].find((k) => k * ten >= rough) ?? 10), out: number[] = [];
  for (let k = Math.ceil(from / step + 1e-6); k * step < to - 1e-6 * step; k++) out.push(Number((k * step).toPrecision(12)));
  return out;
}

const LIGHT = new T.Vector3(0.35, -0.55, 0.76).normalize();
/** The colours of a map for each vertex, a little darker where the surface turns from the light so that the shape still shows. */
export function coloursOf(asset: Asset, map: ValueMap): T.BufferAttribute {
  const stops = scaleOf(map.kind).map((c) => new T.Color(c)), none = new T.Color(NOTHING), out = new Float32Array(3 * asset.vertices), normal = asset.geometry.getAttribute('normal'), c = new T.Color(), n = new T.Vector3();
  for (let v = 0; v < asset.vertices; v++) {
    const x = map.values[v];
    if (Number.isNaN(x)) c.copy(none); else { const s = Math.min(1, Math.max(0, (x - map.from) / (map.to - map.from))) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(s)); c.copy(stops[k]).lerp(stops[k + 1], s - k); }
    c.multiplyScalar(0.8 + 0.2 * Math.max(0, n.fromBufferAttribute(normal, v).dot(LIGHT))).toArray(out, 3 * v);
  }
  return new T.BufferAttribute(out, 3);
}

export interface Level { value: number; /** Pairs of places, one pair for each triangle it crosses. */ pairs: Three[]; triangles: number[] }
/** Lines along which the map has the same value, straight across every triangle. */
export function linesOf(asset: Asset, map: ValueMap): Level[] {
  const p = asset.geometry.getAttribute('position').array, index = asset.geometry.getIndex()!.array, out = levelsOf(map).filter((x) => map.kind !== 'strain' || x !== 0).map((value): Level => ({ value, pairs: [], triangles: [] }));
  for (let t = 0; t < asset.triangles; t++) {
    const v = [index[3 * t], index[3 * t + 1], index[3 * t + 2]], x = v.map((i) => map.values[i]), lo = Math.min(...x), hi = Math.max(...x);
    if (Number.isNaN(lo + hi) || lo === hi) continue;
    for (const level of out) {
      if (!(level.value > lo && level.value <= hi)) continue;
      const ends: Three[] = [];
      for (let k = 0; k < 3; k++) { const j = (k + 1) % 3; if (x[k] < level.value !== x[j] < level.value) { const s = (level.value - x[k]) / (x[j] - x[k]); ends.push([0, 1, 2].map((d) => p[3 * v[k] + d] + s * (p[3 * v[j] + d] - p[3 * v[k] + d])) as Three); } }
      if (ends.length === 2) { level.pairs.push(ends[0], ends[1]); level.triangles.push(t); }
    }
  }
  return out;
}

/** The asset with its vertices where they lie at rest. What has no place at rest is left out. */
export function atRest(asset: Asset, places: Float32Array): Asset {
  const index = asset.geometry.getIndex()!.array, keep: number[] = [], parts: number[] = [], min = new T.Vector3(Infinity, Infinity, Infinity), max = min.clone().negate(), q = new T.Vector3(), held = places.map((x) => (Number.isNaN(x) ? 0 : x));
  for (let t = 0; t < asset.triangles; t++) { const v = [index[3 * t], index[3 * t + 1], index[3 * t + 2]]; if (v.some((i) => Number.isNaN(places[3 * i]))) continue; keep.push(...v); parts.push(asset.trianglePart[t]); for (const i of v) { q.fromArray(places, 3 * i); min.min(q); max.max(q); } }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(held, 3));
  geometry.setIndex(keep);
  geometry.computeVertexNormals();
  const colour = asset.geometry.getAttribute('color');
  if (colour) geometry.setAttribute('color', colour);
  return { ...asset, name: `${asset.name} at rest`, triangles: parts.length, geometry, trianglePart: Uint16Array.from(parts), min, max, ways: undefined };
}

interface Edge { a: number; b: number; t: number; u: number }
const edges = new WeakMap<Asset, { edges: Edge[]; normals: Float32Array }>();
/** Edges that show the shape from here: where it turns away from the camera, ends, or has a corner. */
export function outlineOf(asset: Asset, eye: T.Vector3): Three[] {
  const p = asset.geometry.getAttribute('position').array, index = asset.geometry.getIndex()!.array, at = (i: number): Three => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
  let known = edges.get(asset);
  if (!known) {
    // Vertices at one place count as one, so that the seam of a chart is no edge.
    const same = new Map<string, number>(), one = Int32Array.from({ length: p.length / 3 }, (_, i) => { const key = at(i).map((x) => x.toFixed(4)).join(); if (!same.has(key)) same.set(key, i); return same.get(key)!; }), found = new Map<string, Edge>(), normals = new Float32Array(3 * asset.triangles), [x, y, z] = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
    for (let t = 0; t < asset.triangles; t++) {
      const v = [0, 1, 2].map((k) => one[index[3 * t + k]]);
      x.fromArray(p, 3 * v[0]); y.fromArray(p, 3 * v[1]).sub(x); z.fromArray(p, 3 * v[2]).sub(x); y.cross(z).normalize().toArray(normals, 3 * t);
      for (let k = 0; k < 3; k++) { const [a, b] = [Math.min(v[k], v[(k + 1) % 3]), Math.max(v[k], v[(k + 1) % 3])], key = `${a} ${b}`, had = found.get(key); if (had) had.u = t; else found.set(key, { a, b, t, u: -1 }); }
    }
    edges.set(asset, known = { edges: [...found.values()], normals });
  }
  const { normals } = known, q = new T.Vector3(), n = (t: number, w: T.Vector3): T.Vector3 => w.fromArray(normals, 3 * t), [m, o] = [new T.Vector3(), new T.Vector3()];
  return known.edges.flatMap(({ a, b, t, u }) => { q.fromArray(p, 3 * a).sub(eye); return u < 0 || n(t, m).dot(q) > 0 !== n(u, o).dot(q) > 0 || m.dot(n(u, o)) < 0.8 ? [at(a), at(b)] : []; });
}

/** Where to look from to see a finding: square to its triangles, close enough that they fill a part of the picture. */
export function toFault(asset: Asset, { triangles, at }: Fault): { from: Three; to: Three } | undefined {
  const box = new T.Box3(), n = new T.Vector3(), whole = asset.max.distanceTo(asset.min);
  for (const three of triangles ?? []) { const [a, b, c] = three.map((q) => new T.Vector3(...q)); box.expandByPoint(a).expandByPoint(b).expandByPoint(c); n.add(b.sub(a).cross(c.sub(a)).normalize()); }
  if (box.isEmpty() && at) box.expandByPoint(new T.Vector3(...at));
  if (box.isEmpty()) return undefined;
  if (!(n.length() > 0.1)) n.set(0.62, -0.95, 0.5);
  // A little to one side of the straight way, so that the shape around it can be told.
  const to = box.getCenter(new T.Vector3()), way = n.normalize().add(new T.Vector3(0.25, -0.35, 0.3)).normalize(), far = Math.max(3.5 * box.getSize(n).length(), 0.45 * whole);
  return { from: to.clone().addScaledVector(way, far).toArray(), to: to.toArray() };
}

/** A finding in lines of text. */
export function inWords(f: Fault, revision?: string): string[] {
  const near = (x: number): string => String(Number(x.toPrecision(4))), { first } = f;
  return [`${f.fault}. ${f.check}: ${f.code}${f.outcome === 'unresolved' ? ' (could not be decided)' : ''}`, f.message, ...(f.observed === undefined ? [] : [`Found ${near(f.observed)}${f.unit ? ` ${f.unit}` : ''}${f.limit === undefined ? '' : `, limit ${near(f.limit)}${f.unit ? ` ${f.unit}` : ''}`}`]),
    ...(first ? [`Triangle ${first.triangle} of ${first.part}${first.chart === undefined ? ', on the rounding of a join' : `, ${first.chart} at u ${near(first.u!)}, v ${near(first.v!)}`}`] : f.parts.length ? [`Parts: ${f.parts.join(', ')}`] : []), ...((first?.at ?? f.at) ? [`At ${(first?.at ?? f.at)!.map(near).join(', ')} mm`] : []), ...(revision ? [`Version ${revision}`] : [])];
}

/** Draws the scale of a map: its colours, the numbers of its lines, its ends, and the limits that hold. */
export function legend(pen: CanvasRenderingContext2D, map: ValueMap, x: number, y: number, wide = 260): void {
  const stops = scaleOf(map.kind), across = (value: number): number => x + (wide * (value - map.from)) / (map.to - map.from), bar = pen.createLinearGradient(x, 0, x + wide, 0);
  stops.forEach((c, i) => bar.addColorStop(i / (stops.length - 1), c));
  pen.fillStyle = 'rgb(247 248 245 / 0.9)';
  pen.fillRect(x - 12, y - 6, wide + 70, map.limits.length ? 84 : 66);
  pen.fillStyle = '#20291d';
  pen.font = '600 13px "Segoe UI", system-ui, sans-serif';
  pen.textAlign = 'left';
  pen.fillText(TITLES[map.kind], x, y + 10);
  pen.fillStyle = bar;
  pen.fillRect(x, y + 18, wide, 12);
  pen.fillStyle = '#20291d';
  pen.font = '12px "Segoe UI", system-ui, sans-serif';
  let last = -Infinity;
  for (const value of [map.from, ...levelsOf(map), map.to]) {
    const at = across(value), text = inUnits(map, value), room = pen.measureText(text).width / 2;
    pen.fillRect(at - 0.5, y + 18, 1, 16);
    if (at - room < last + 5) continue;
    pen.textAlign = 'center';
    pen.fillText(text, Math.max(at, x + room - 8), y + 48);
    last = Math.max(at, x + room - 8) + room;
  }
  pen.textAlign = 'left';
  for (const { value } of map.limits) if (value >= map.from && value <= map.to) { pen.fillStyle = FAULT_INK; pen.fillRect(across(value) - 1.5, y + 14, 3, 20); }
  pen.fillStyle = FAULT_INK;
  if (map.limits.length) pen.fillText(map.limits.map((l) => `${l.name}: ${inUnits(map, l.value)}`).join(', '), x, y + 68);
}

/** Writes the numbers of a map over its picture: at both extremes, and once on every line that can be seen. */
export function label(pen: CanvasRenderingContext2D, asset: Asset, map: ValueMap, camera: T.PerspectiveCamera, box: { x: number; y: number; w: number; h: number }, shown?: (triangle: number) => boolean): void {
  camera.aspect = box.w / box.h;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const mesh = new T.Mesh(asset.geometry, new T.MeshBasicMaterial({ side: T.DoubleSide })), ray = new T.Raycaster(), taken: [number, number][] = [], reach = asset.max.distanceTo(asset.min) * 5e-3;
  const seen = (p: T.Vector3): boolean => { const way = p.clone().sub(camera.position), far = way.length(); ray.set(camera.position, way.normalize()); const hit = ray.intersectObject(mesh)[0]; return !hit || hit.distance > far - reach; };
  const spot = (p: T.Vector3): [number, number] | undefined => { const q = p.clone().project(camera), at: [number, number] = [box.x + ((q.x + 1) / 2) * box.w, box.y + ((1 - q.y) / 2) * box.h]; return Math.abs(q.x) < 0.96 && Math.abs(q.y) < 0.96 && q.z < 1 ? at : undefined; };
  const free = ([x, y]: [number, number], apart: number): boolean => taken.every(([a, b]) => Math.abs(a - x) > 2 * apart || Math.abs(b - y) > apart / 2), write = (text: string, [left, y]: [number, number], ink: string): void => { const x = Math.min(left, box.x + box.w - pen.measureText(text).width - 6); pen.lineWidth = 3.5; pen.strokeStyle = '#ffffff'; pen.strokeText(text, x, y); pen.fillStyle = ink; pen.fillText(text, x, y); };
  pen.textAlign = 'left';
  pen.font = '600 13px "Segoe UI", system-ui, sans-serif';
  for (const [name, e] of [['least', map.least], ['greatest', map.greatest]] as const) {
    const p = e && new T.Vector3(...e.at), at = p && spot(p);
    if (!at) continue;
    pen.beginPath(); pen.arc(...at, 4, 0, 2 * Math.PI); pen.lineWidth = 2; pen.strokeStyle = '#ffffff'; pen.fillStyle = LEVEL_INK; pen.fill(); pen.stroke();
    const up = free(at, 34) ? 4 : 20;
    write(`${name} ${inUnits(map, e!.value)}${seen(p!) ? '' : ' (behind)'}`, [at[0] + 8, at[1] + up], LEVEL_INK);
    taken.push(at);
  }
  pen.font = '11px "Segoe UI", system-ui, sans-serif';
  for (const { value, pairs, triangles } of linesOf(asset, map)) {
    // A few places along the line are tried, from its middle on.
    for (const share of [0.5, 0.25, 0.75, 0.12, 0.88, 0.37, 0.63, 0.06, 0.18, 0.31, 0.44, 0.56, 0.69, 0.82, 0.94]) {
      const k = Math.floor(share * triangles.length);
      if (!triangles.length || (shown && !shown(triangles[k]))) continue;
      const p = new T.Vector3(...pairs[2 * k]), at = spot(p);
      if (!at || !free(at, 22) || !seen(p)) continue;
      write(inUnits(map, value), [at[0] + 3, at[1] - 3], LEVEL_INK);
      taken.push(at);
      break;
    }
  }
}
