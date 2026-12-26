// Sharp measurement of brush reach across the fold's bend, the hardest place for geodesic support.
// verify.mjs screens every changed vertex with a graph distance that runs up to 0.7 % long. This script takes the
// outermost changed vertices and pulls their paths tight on the level 5 rest triangles instead. A tightened length is
// still an upper bound of the geodesic. The core's own distances are never used.
import { build, createDefaultScene, defaultRequest } from '../../src/core/index.js';
import { at, subset } from './lib/mesh.mjs';
import { restOf } from './lib/measures.mjs';
import { geodesic, straightPath } from './lib/geodesic.mjs';
import { triGrid } from './lib/proximity.mjs';
import { gridOn, anchorsNear, regionId } from './lib/trial.mjs';
import { Report } from './lib/harness.mjs';

const R = new Report('reach');
const fx = createDefaultScene(), base = defaultRequest(fx), radius = 0.3, ids = ['front', 'bend', 'back'].map((n) => regionId(fx, n));
const empty = build({ ...base, strokes: [] }, fx).meshes.eval;
const isFold = (f) => ids.includes(empty.faceRegion[f]), foldGrid = gridOn(empty, isFold);
const [where] = anchorsNear(empty, foldGrid, [[2.39, 0.825, 0.5]]);
const result = build({ ...base, strokes: [{ id: 'bend', kind: 'stamp', stamp: 'dimple', points: [where.anchor], radius, strength: 0.012, falloff: 1, spacing: 0.1 }] }, fx);
const mesh = result.meshes.eval, sub_ = subset(restOf(mesh), isFold), coarse = triGrid(sub_), grid = triGrid(sub_, coarse.cell / 4), source = foldGrid.closest([2.39, 0.825, 0.5]).point;
const seed = grid.closest(source), rough = geodesic(sub_, { steiner: 4 }).run([{ face: seed.face, point: seed.point }], 1.2 * radius);
const faceOf = new Map(); sub_.indices.forEach((v, i) => faceOf.set(v, Math.floor(i / 3)));
const moved = (v) => [0, 1, 2].some((c) => !Object.is(mesh.positions[3 * v + c], mesh.rest[3 * v + c]));
const outer = [...faceOf.keys()].filter(moved).map((v) => [v, rough.vertex(v)]).sort((a, b) => b[1] - a[1]);
const witness = [...mesh.anchorId].indexOf(9357676939);
const judge = [...new Set([...outer.slice(0, 24).map(([v]) => v), witness])].map((v) => {
  const p = straightPath(sub_, grid, { face: seed.face, point: seed.point }, { face: faceOf.get(v), point: at(mesh.rest, v) }, { samples: 64, rounds: 400 });
  return { vertex: v, anchorId: mesh.anchorId[v], length: p.length, moved: moved(v), height: mesh.height[v] };
});
const worst = judge.filter((j) => j.moved).reduce((a, b) => (b.length > a.length ? b : a)), old = judge.find((j) => j.vertex === witness);
R.check('reach', 'build', result.status === 'ok', { requested: 'ok', achieved: result.status, guarantee: 'exact' });
R.check('reach', 'farthest moved vertex, path pulled tight', worst.length <= radius * 1.0005, { requested: `<= ${radius} (+0.05% chord error)`, achieved: worst.length, unit: 'du', witness: worst, samples: judge.length });
R.check('reach', 'earlier counterexample stays still', !old.moved, { requested: 'unmoved', achieved: `${old.moved ? 'moved' : 'unmoved'} at ${old.length.toFixed(5)} du`, witness: old });
R.out.data = { judge, moved: outer.length };
process.exit(R.finish());
