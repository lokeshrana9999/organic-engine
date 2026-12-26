import { RestMap, evaluateRest } from './restmap.js';
import { makeWarp } from './warp.js';
import { activeLayers, evaluateLayer, makePoints } from './layers.js';
import { resolveRequest, validateRequest } from './schema.js';

/**
 * Heights in mm of the layers carried by shading only, on a (u, |v|) grid for each half. They never move a
 * vertex and never appear in sections or exports; a viewer may use them to perturb normals.
 * Values are stored row by row in u: index = j * nu + i, with u = i / (nu - 1), |v| = j / (nv - 1).
 * @returns {{nu:number, nv:number, left:Float32Array, right:Float32Array, units:"mm", layers:string[], diagnostics:object[]}}
 */
export function bakeShadingDetail(request, fixture, { nu = 1024, nv = 256 } = {}) {
  const left = new Float32Array(nu * nv), right = new Float32Array(nu * nv), checked = validateRequest(request, fixture);
  const out = { nu, nv, left, right, units: 'mm', layers: [], diagnostics: checked.diagnostics };
  if (!checked.ok) return out;
  const { reference: ref, layers, map } = resolveRequest(request, fixture);
  const reference = { map: new RestMap(ref.form, ref.outline, ref.stem, ref.kind), warp: makeWarp(ref.warp) };
  const shown = activeLayers(layers).filter((l) => l.carrier === 'shading' && l.strength !== 0);
  out.layers = shown.map((l) => l.id);
  if (!shown.length) return out;
  for (const [side, grid] of [[1, left], [-1, right]]) {
    const addresses = new Float64Array(2 * nu * nv);
    for (let j = 0, k = 0; j < nv; j++) for (let i = 0; i < nu; i++) { addresses[k++] = i / (nu - 1); addresses[k++] = (side * j) / (nv - 1); }
    const points = makePoints(evaluateRest(map, addresses), map);
    for (const layer of shown) {
      const { m, h } = evaluateLayer(layer, reference, map, points);
      // Same stack rule as the geometry, among the shading layers.
      for (let k = 0; k < grid.length; k++) {
        const t = grid[k], b = layer.blend === 'add' ? t + h[k] : layer.blend === 'max' ? Math.max(t, h[k]) : h[k];
        if (m[k] !== 0) grid[k] = t + m[k] * (b - t);
      }
    }
  }
  return out;
}
