import { checkMesh, checkLabels } from './mesh.js';
import { TriangleTree } from './bvh.js';
import { cameraBasis, cameraRay } from './camera.js';

/**
 * Order in which rays meet labelled sheets. rays: [{origin, direction}]. labels: per face (default mesh.faceComponent,
 * else 0). Returns one entry per ray: {key, tie, hits: [{t, label, front, triangle}]}.
 *   key  e.g. '0+|2-': label, then + for a front-facing or - for a back-facing hit, nearest first.
 *   tie  two different labels lie within tieTol (relative, default 1e-9) of the same depth. Their order is then
 *        undefined; they are joined by '=' in label order instead of reporting whichever rounding put first.
 */
export function branchOrder(mesh, rays, labels = null, { tieTol = 1e-9, tree = null } = {}) {
  checkMesh(mesh, 'branchOrder');
  const lab = checkLabels(labels ?? mesh.faceComponent, mesh.indices.length / 3, 'branchOrder');
  const T = tree ?? new TriangleTree(mesh.positions, mesh.indices);
  return rays.map((r) => trace(T, lab, r, tieTol));
}

function trace(T, lab, { origin: o, direction: d }, tieTol) {
  const n = T.cast(o[0], o[1], o[2], d[0], d[1], d[2]), hits = [];
  for (let i = 0; i < n; i++) {
    const triangle = T.tri[T.hitSlot[i]];
    hits.push({ t: T.hitT[i], label: lab ? lab[triangle] : 0, front: T.hitFront[i] === 1, triangle });
  }
  let key = '', tie = false;
  for (let i = 0; i < n;) {
    let j = i + 1;
    while (j < n && hits[j].t - hits[j - 1].t <= tieTol * (1 + hits[j].t)) j++;
    const group = hits.slice(i, j).sort((a, b) => a.label - b.label || (a.front === b.front ? 0 : a.front ? -1 : 1));
    if (group.some((h) => h.label !== group[0].label)) tie = true;
    key += (key ? '|' : '') + group.map((h) => h.label + (h.front ? '+' : '-')).join('=');
    i = j;
  }
  return { key, tie, hits };
}

/**
 * Compare sheet order seen from a camera on a grid of rays through cell centres. A ray is stable when the reference
 * gives the same order at the centre and at four offsets of jitterPx (+-x, +-y), with no depth ties; only stable rays
 * can count as changed, because near an outline any small and acceptable shift alters the order. For the same reason a
 * ray is unstable when the test mesh gives the reference's order at one of those offsets: the outline then lies within
 * jitterPx, on whichever mesh resolves it. How far outlines may move is the silhouette measure's business.
 *
 * Returns {changed, stable, unstable, unstableChanged, empty, rays, status, witnesses: [{x, y, ref, test, refTriangles,
 * testTriangles}] (at most 20)}. `empty` counts stable rays that miss both meshes; status is 'empty' when no ray hits
 * anything, so nothing was verified. This samples grid[0]*grid[1] rays: a change between rays can be missed.
 */
export function compareBranchOrder(refMesh, testMesh, camera, { labelsRef = null, labelsTest = null, grid = [48, 32], jitterPx = 1, tieTol = 1e-9 } = {}) {
  checkMesh(refMesh, 'compareBranchOrder'); checkMesh(testMesh, 'compareBranchOrder');
  const [nx, ny] = grid;
  if (!(nx >= 1 && ny >= 1)) throw new RangeError('compareBranchOrder: grid must be at least 1x1');
  const la = checkLabels(labelsRef ?? refMesh.faceComponent, refMesh.indices.length / 3, 'compareBranchOrder');
  const lb = checkLabels(labelsTest ?? testMesh.faceComponent, testMesh.indices.length / 3, 'compareBranchOrder');
  const basis = cameraBasis(camera);
  const TA = new TriangleTree(refMesh.positions, refMesh.indices), TB = new TriangleTree(testMesh.positions, testMesh.indices);
  const offsets = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const out = { changed: 0, stable: 0, unstable: 0, unstableChanged: 0, empty: 0, rays: nx * ny, status: 'ok', witnesses: [] };
  let anyHit = false;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = (i + 0.5) * basis.width / nx, y = (j + 0.5) * basis.height / ny, ray = cameraRay(basis, x, y);
    const a = trace(TA, la, ray, tieTol), b = trace(TB, lb, ray, tieTol);
    if (a.key || b.key) anyHit = true;
    const stable = !a.tie && offsets.every(([dx, dy]) => trace(TA, la, cameraRay(basis, x + dx * jitterPx, y + dy * jitterPx), tieTol).key === a.key);
    if (!stable) { out.unstable++; if (a.key !== b.key) out.unstableChanged++; continue; }
    if (a.key !== b.key && offsets.some(([dx, dy]) => trace(TB, lb, cameraRay(basis, x + dx * jitterPx, y + dy * jitterPx), tieTol).key === a.key)) { out.unstable++; out.unstableChanged++; continue; }
    out.stable++;
    if (!a.key && !b.key) out.empty++;
    if (a.key === b.key) continue;
    out.changed++;
    if (out.witnesses.length < 20) out.witnesses.push({ x, y, ref: a.key, test: b.key, refTriangles: a.hits.map((h) => h.triangle), testTriangles: b.hits.map((h) => h.triangle) });
  }
  if (!anyHit) out.status = 'empty';
  return out;
}
