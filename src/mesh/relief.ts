// Raises a part's vertices by a detail layer, along the exact surface normal.
import { NO_CHART, type Carrier, type DetailLayer, type Issue, type Mesh, type Vec2, type Vec3 } from '../contract/types.ts';
import { cross, len, mad, sub } from '../math/vec.ts';
import type { MeshResult } from './assemble.ts';

/** Two charts may differ this much in height, mm, where they meet. More would tear the surface. */
const SEAM_TOLERANCE = 1e-9;

/** Mesh.bend: curvature towards the side the relief goes to. */
export const bendTowards = (relief: number, curvature: Vec2): number =>
  Math.max(0, ...(relief >= 0 ? curvature : curvature.map((k) => -k)));

/** The worse of a known fold and the one here, if relief is as tall as the surface's bend radius. */
export function foldedRelief(worst: Issue | undefined, part: string, chart: string, u: number, v: number, at: Vec3, relief: number, bend: number): Issue | undefined {
  const fill = Math.abs(relief) * bend;
  if (!(fill >= 1 && fill > (worst?.observed ?? 0))) return worst;
  return {
    code: 'relief-folds', parts: [part], at, observed: fill, limit: 1, unit: 'ratio',
    message: `Relief of ${relief.toFixed(3)} mm at ${chart} (${u.toFixed(3)}, ${v.toFixed(3)}) is taller than the radius the surface bends with there.`,
    hint: 'Lower the relief there, or make the surface flatter.',
  };
}

/**
 * A new mesh with the layer added on top of any relief already there; the input is not touched.
 * Vertices without an address (blend bands) are left alone, so a layer has to fade out before one.
 */
export function applyRelief(mesh: Mesh, layer: DetailLayer, carrier: Carrier): MeshResult {
  const issues: Issue[] = [], part = mesh.parts.findIndex((p) => p.name === layer.part);
  const refuse = (code: string, message: string, more: Partial<Issue> = {}): MeshResult => {
    issues.push({ code, message, parts: [layer.part], ...more });
    return { status: 'invalid-input', issues };
  };
  if (part < 0) return refuse('unknown-part', `Layer '${layer.id}' is for part '${layer.part}', which is not in this mesh.`);
  if (carrier.part !== layer.part) return refuse('wrong-part', `Layer '${layer.id}' is for '${layer.part}', but the shape given is '${carrier.part}'.`);

  const charts = mesh.parts[part].charts;
  const bounds = charts.map((c) => layer.bound({ chart: c.id, u: [0, 1], v: [0, 1] }));
  const positions = mesh.positions.slice(), relief = mesh.relief.slice(), bend = mesh.bend.slice();
  /** For each surface point, the vertex that settled its height. */
  const settled = new Map<number, number>(), added = new Map<number, number>();
  const covered = (i: number) => mesh.vertexPart[i] === part && mesh.vertexChart[i] !== NO_CHART;
  let worst: Issue | undefined;

  for (let i = 0; i < mesh.pointId.length; i++) {
    if (!covered(i)) continue;
    const c = mesh.vertexChart[i], chart = charts[c].id, u = mesh.uv[2 * i], v = mesh.uv[2 * i + 1], id = mesh.pointId[i];
    const h = layer.height(chart, u, v).h, s = carrier.evaluate(chart, u, v), at = s.point;
    if (!Number.isFinite(h)) return refuse('bad-relief', `Layer '${layer.id}' has no finite height at ${chart} (${u}, ${v}).`, { at });
    if (Math.abs(h) > bounds[c]) {
      return refuse('relief-over-bound', `Layer '${layer.id}' rises ${Math.abs(h)} mm at ${chart} (${u}, ${v}), above the bound of ${bounds[c]} mm it declares.`,
        { at, observed: Math.abs(h), limit: bounds[c], unit: 'mm' });
    }
    const first = settled.get(id);
    if (first !== undefined) {
      const gap = Math.abs(h - added.get(id)!);
      if (gap > SEAM_TOLERANCE) {
        return refuse('relief-seam-jump', `Layer '${layer.id}' has two heights, ${gap} mm apart, at one point of the surface: ${chart} (${u}, ${v}).`,
          { at, observed: gap, limit: SEAM_TOLERANCE, unit: 'mm', hint: 'Make the layer agree where charts or the two sides of a seam meet.' });
      }
      for (let d = 0; d < 3; d++) positions[3 * i + d] = positions[3 * first + d];
      relief[i] = relief[first];
    } else {
      const total = relief[i] + h, p = mad(at, s.normal, total);
      for (let d = 0; d < 3; d++) positions[3 * i + d] = p[d];
      relief[i] = total;
      settled.set(id, i);
      added.set(id, h);
    }
    bend[i] = bendTowards(relief[i], s.curvature);
    const before = worst;
    worst = foldedRelief(worst, layer.part, chart, u, v, at, relief[i], bend[i]);
    if (worst && worst !== before && layer.most && Math.abs(h) >= Math.abs(relief[i] - h)) {
      const name = layer.most(chart, u, v);
      worst = { ...worst, message: `${worst.message} Effect '${name}' adds most there.`, hint: `Lower the amount of '${name}', limit it to another place, or make the surface flatter.` };
    }
  }
  if (worst) return { status: 'infeasible', issues: [worst] };

  for (let i = 0; i < mesh.pointId.length; i++) {
    const h = covered(i) ? 0 : (added.get(mesh.pointId[i]) ?? 0);
    if (Math.abs(h) > SEAM_TOLERANCE) {
      const at: Vec3 = [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]];
      return refuse('relief-seam-jump', `Layer '${layer.id}' still rises ${h} mm where '${layer.part}' runs into another surface.`,
        { at, observed: Math.abs(h), limit: SEAM_TOLERANCE, unit: 'mm', hint: 'Fade the layer out before the join.' });
    }
  }
  return { status: 'ok', mesh: { ...mesh, positions, relief, bend }, issues: [] };
}

/** Share of a layer, by area, that the fade next to a join takes away. */
export function lostAtJoins(mesh: Mesh, layer: DetailLayer): number {
  if (!layer.asked) return 0;
  const part = mesh.parts.findIndex((p) => p.name === layer.part), charts = mesh.parts[part].charts, seen = new Map<number, [number, number]>();
  const at = (i: number): [number, number] => {
    let x = seen.get(i);
    if (!x) { const place = [charts[mesh.vertexChart[i]].id, mesh.uv[2 * i], mesh.uv[2 * i + 1]] as const; seen.set(i, x = [Math.abs(layer.asked!(...place).h), Math.abs(layer.height(...place).h)]); }
    return x;
  };
  let asked = 0, shown = 0;
  for (let t = 0; t < mesh.trianglePart.length; t++) {
    const three = [0, 1, 2].map((k) => mesh.indices[3 * t + k]);
    if (mesh.trianglePart[t] !== part || three.some((i) => mesh.vertexPart[i] !== part || mesh.vertexChart[i] === NO_CHART)) continue;
    const [p, q, r] = three.map((i) => [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]] as Vec3), area = len(cross(sub(q, p), sub(r, p)));
    for (const i of three) { const [a, s] = at(i); asked += area * a; shown += area * s; }
  }
  return asked > 0 ? 1 - shown / asked : 0;
}

/** Triangles looked at to see how much of a layer a mesh carries. */
const LOOKS = 6000;
/**
 * Share of a layer that is lost between the vertices, by the difference in the middle of the triangles: 0 when the mesh follows it
 * closely, 1 when nothing of it is left. Lines finer than the triangles vanish without a trace in the mesh itself.
 */
export function lostBetween(mesh: Mesh, layer: DetailLayer): number {
  const part = mesh.parts.findIndex((p) => p.name === layer.part), charts = mesh.parts[part].charts, own: number[] = [];
  for (let t = 0; t < mesh.trianglePart.length; t++) if (mesh.trianglePart[t] === part) own.push(t);
  const stride = Math.max(1, Math.floor(own.length / LOOKS));
  let lost = 0, all = 0;
  for (let k = 0; k < own.length; k += stride) {
    const three = [0, 1, 2].map((i) => mesh.indices[3 * own[k] + i]), c = mesh.vertexChart[three[0]];
    if (three.some((i) => mesh.vertexPart[i] !== part || mesh.vertexChart[i] !== c || c === NO_CHART)) continue;
    const h = three.map((i) => layer.height(charts[c].id, mesh.uv[2 * i], mesh.uv[2 * i + 1]).h), middle = [0, 1].map((d) => three.reduce((s, i) => s + mesh.uv[2 * i + d], 0) / 3);
    const [p, q, r] = three.map((i) => [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]] as Vec3), area = len(cross(sub(q, p), sub(r, p)));
    const there = layer.height(charts[c].id, middle[0], middle[1]).h, flat = (h[0] + h[1] + h[2]) / 3;
    lost += area * (there - flat) ** 2;
    all += area * Math.max(there ** 2, h.reduce((s, x) => s + x * x, 0) / 3);
  }
  return all > 0 ? Math.sqrt(lost / all) : 0;
}

/** Least share of a sheet's thickness that must be left where relief is sunk into its two faces. */
const LEFT = 0.1;
/** Where relief sunk into both faces of a thin sheet meets in the middle, if it does. Applying each face by itself cannot see it. */
export function sunkThrough(mesh: Mesh, layers: readonly DetailLayer[], carrier: Carrier): Issue | undefined {
  if (carrier.rest?.open) return thinnest(mesh, layers, carrier, carrier.charts[0].id, 'inner');
  if (carrier.kind !== 'sheet') return undefined;
  // One sheet, or one of several patches, whose charts go by the name of the patch as well.
  for (const { id } of carrier.charts) if (/(^|\.)front$/.test(id)) { const found = thinnest(mesh, layers, carrier, id, id.replace(/front$/, 'back')); if (found) return found; }
  return undefined;
}
function thinnest(mesh: Mesh, layers: readonly DetailLayer[], carrier: Carrier, one: string, two: string): Issue | undefined {
  const wall = !!carrier.rest?.open, part = mesh.parts.findIndex((p) => p.name === carrier.part), front = carrier.charts.findIndex((c) => c.id === one), back = carrier.charts.findIndex((c) => c.id === two);
  if (front < 0 || back < 0) return undefined;
  /** The place on the outside of a wall across from one on its inside, which begins later where the start is solid. */
  const across = (u: number, v: number): number => { const { along } = carrier.rest!.at(two, u, v); let lo = 0, hi = 1; if (Math.abs(carrier.rest!.at(one, u, v).along[0] - along[0]) < 1e-9) return v; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (carrier.rest!.at(one, u, m).along[0] < along[0]) lo = m; else hi = m; } return (lo + hi) / 2; };
  const rise = (chart: string, u: number, v: number): number => layers.reduce((s, l) => s + l.height(chart, u, v).h, 0);
  let worst: { left: number; thick: number; u: number; v: number; outer: number; at: Vec3 } | undefined;
  for (let i = 0; i < mesh.pointId.length; i++) {
    if (mesh.vertexPart[i] !== part || (mesh.vertexChart[i] !== front && mesh.vertexChart[i] !== back)) continue;
    // From the outside of a wall what lies across is only known from inside, where both begin at different places.
    if (wall && mesh.vertexChart[i] === front && carrier.rest!.at(one, mesh.uv[2 * i], mesh.uv[2 * i + 1]).along[0] !== carrier.rest!.at(two, mesh.uv[2 * i], mesh.uv[2 * i + 1]).along[0]) continue;
    const u = mesh.uv[2 * i], v = mesh.uv[2 * i + 1], outer = wall && mesh.vertexChart[i] === back ? across(u, v) : v, sunk = rise(one, u, outer) + rise(two, u, v);
    if (!(sunk < 0)) continue;
    const at = carrier.evaluate(one, u, outer).point, thick = Math.hypot(...sub(at, carrier.evaluate(two, u, v).point)), left = (thick + sunk) / thick;
    if (left < (worst?.left ?? LEFT)) worst = { left, thick, u, v, outer, at };
  }
  if (!worst) return undefined;
  const { u, v, outer, at, thick, left } = worst, low = [rise(one, u, outer), rise(two, u, v)], both = low[0] < 0 && low[1] < 0, name = layers.find((l) => l.most)?.most!(low[0] <= low[1] ? one : two, u, v);
  return {
    code: 'relief-through', parts: [carrier.part], at, observed: Math.max(0, left) * thick, limit: LEFT * thick, unit: 'mm',
    message: `Relief sunk into ${both ? 'the two faces of ' : ''}${wall ? 'the wall of ' : ''}'${carrier.part}' has ${left > 0 ? `only ${(left * thick).toFixed(3)} mm` : 'nothing'} left of its ${thick.toFixed(3)} mm at (${u.toFixed(3)}, ${v.toFixed(3)}).${name ? ` Effect '${name}' is there.` : ''}`,
    hint: `Make the ${wall ? 'wall' : 'sheet'} thicker, or lower the amount${name ? ` of '${name}'` : ''}${both ? ', or keep it on one face with where.face' : ''}.`,
  };
}
