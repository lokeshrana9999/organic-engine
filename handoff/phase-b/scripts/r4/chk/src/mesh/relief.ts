// Raises a part's vertices by a detail layer, along the exact surface normal.
import { NO_CHART, type Carrier, type DetailLayer, type Issue, type Mesh, type Vec2, type Vec3 } from '../contract/types.ts';
import { mad } from '../math/vec.ts';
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
    worst = foldedRelief(worst, layer.part, chart, u, v, at, relief[i], bend[i]);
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
