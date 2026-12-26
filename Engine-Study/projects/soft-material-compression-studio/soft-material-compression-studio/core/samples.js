// Sample generators. All samples share one topology (a box surface grid) and differ only in the
// projector that places a box-surface point on the true sample surface.

const FACES = [
  // u × v points outward, which fixes the triangle orientation for all faces at once.
  { name: 'top', prefix: 'T', u: 0, v: 1, w: 2, side: 1 },
  { name: 'bottom', prefix: 'D', u: 1, v: 0, w: 2, side: -1 },
  { name: 'left', prefix: 'L', u: 2, v: 1, w: 0, side: -1 },
  { name: 'right', prefix: 'R', u: 1, v: 2, w: 0, side: 1 },
  { name: 'front', prefix: 'F', u: 0, v: 2, w: 1, side: -1 },
  { name: 'back', prefix: 'B', u: 2, v: 0, w: 1, side: 1 },
];

/** Grid lines on [-half, half]: equal-angle spacing in the rounding zones, uniform between. */
function gridLines(half, radius, roundSegments, coreSegments) {
  const inner = half - radius;
  const lines = [];
  for (let i = roundSegments; radius > 0 && i > 0; i--) {
    lines.push(-inner - radius * Math.tan((Math.PI / 4) * (i / roundSegments)));
  }
  for (let i = 0; i <= coreSegments; i++) lines.push(inner * ((2 * i) / coreSegments - 1));
  for (let i = 1; radius > 0 && i <= roundSegments; i++) {
    lines.push(inner + radius * Math.tan((Math.PI / 4) * (i / roundSegments)));
  }
  lines[0] = -half;
  lines[lines.length - 1] = half;
  return lines;
}

/** Closest-direction projection of a box-surface point onto the box with rounded edges and corners. */
function roundedBoxProjector(half, radius) {
  return (p) => {
    if (radius === 0) return [...p];
    const inner = p.map((v, k) => Math.max(radius - half[k], Math.min(half[k] - radius, v)));
    const d = p.map((v, k) => v - inner[k]);
    const scale = radius / Math.hypot(...d);
    return inner.map((v, k) => v + d[k] * scale);
  };
}

const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function blockSample(id, name, radius, lines) {
  const half = [40, 25, 15];
  const project = roundedBoxProjector(half, radius);
  return {
    id, name, half, lines: lines(half),
    project: (p) => { const q = project(p); return [q[0], q[1], q[2] + half[2]]; },
  };
}

function pearSample() {
  const half = [40, 25, 15], radius = 13;
  const project = roundedBoxProjector(half, radius);
  return {
    id: 'pear', name: 'Lying pear', half,
    lines: [gridLines(40, radius, 6, 22), gridLines(25, radius, 6, 10), gridLines(15, radius, 6, 2)],
    project: (p) => {
      const [x, y, z] = project(p);
      const thin = smoothstep(-18, 34, x);
      const height = 1 - 0.43 * thin;
      // The width narrows earlier than the height, which gives the neck.
      const width = 1 - 0.45 * smoothstep(-24, 22, x);
      const up = (z + 15) / 30;
      const dome = 1 - 0.2 * up * (y / 25) ** 2;
      return [x, y * width, 30 * up * height * dome];
    },
  };
}

const SAMPLES = {
  'rectangular-block': () => blockSample('rectangular-block', 'Rectangular calibration block', 0,
    (h) => [gridLines(h[0], 0, 0, 32), gridLines(h[1], 0, 0, 20), gridLines(h[2], 0, 0, 12)]),
  'rounded-block': () => blockSample('rounded-block', 'Rounded gel block', 6,
    (h) => [gridLines(h[0], 6, 3, 28), gridLines(h[1], 6, 3, 16), gridLines(h[2], 6, 3, 8)]),
  pear: pearSample,
};

export const sampleKinds = Object.keys(SAMPLES);

function boxSurface(sample) {
  const { lines } = sample;
  const ids = new Map();
  const params = [];
  const vertex = (ijk) => {
    const key = ijk.join();
    if (!ids.has(key)) {
      ids.set(key, params.length);
      params.push(ijk.map((i, k) => lines[k][i]));
    }
    return ids.get(key);
  };
  const indices = [], regionIds = [];
  FACES.forEach((face, region) => {
    const nu = lines[face.u].length - 1, nv = lines[face.v].length - 1;
    const w = face.side > 0 ? lines[face.w].length - 1 : 0;
    const at = (i, j) => { const q = [0, 0, 0]; q[face.u] = i; q[face.v] = j; q[face.w] = w; return vertex(q); };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
      // Diagonals mirror about both face centre lines, so a symmetric press gives a symmetric mesh.
      if ((2 * i < nu) === (2 * j < nv)) indices.push(a, b, c, a, c, d);
      else indices.push(a, b, d, b, c, d);
      regionIds.push(region, region);
    }
  });
  return { params, indices, regionIds };
}

/** Anchor lattice per face as fractions of the box face, kept off the very edges. */
const ANCHOR_GRID = { top: [9, 6], left: [3, 6], right: [6, 3], front: [9, 3], back: [3, 9] };

function placeAnchors(sample, mesh) {
  const anchors = [];
  FACES.forEach((face, region) => {
    const counts = ANCHOR_GRID[face.name];
    if (!counts) return;
    const [hu, hv] = [sample.half[face.u], sample.half[face.v]];
    for (let i = 0; i < counts[0]; i++) for (let j = 0; j < counts[1]; j++) {
      const u = hu * 0.86 * ((2 * i) / (counts[0] - 1) - 1);
      const v = hv * 0.86 * ((2 * j) / (counts[1] - 1) - 1);
      const hit = locate(mesh, region, face, u, v);
      // Name by the world axes: first index along X (or Y on the ends), second along the other.
      const [first, second] = face.u < face.v ? [i, j] : [j, i];
      const pad = (n) => String(n + 1).padStart(2, '0');
      anchors.push({ id: `${face.prefix}-${pad(first)}-${pad(second)}`, ...hit, group: face.name });
    }
  });
  return anchors.sort((a, b) => (a.group === b.group ? (a.id < b.id ? -1 : 1) : 0));
}

/** Triangle and barycentric coordinates of a face point, found in the flat box parametrisation. */
function locate({ params, indices, regionIds }, region, face, u, v) {
  for (let t = 0; t < regionIds.length; t++) {
    if (regionIds[t] !== region) continue;
    const [a, b, c] = [0, 1, 2].map((e) => params[indices[3 * t + e]]);
    const abu = b[face.u] - a[face.u], abv = b[face.v] - a[face.v];
    const acu = c[face.u] - a[face.u], acv = c[face.v] - a[face.v];
    const det = abu * acv - abv * acu;
    const pu = u - a[face.u], pv = v - a[face.v];
    const beta = (pu * acv - pv * acu) / det, gamma = (abu * pv - abv * pu) / det;
    const bary = [1 - beta - gamma, beta, gamma];
    if (Math.min(...bary) < -1e-12) continue;
    return { materialId: indices[3 * t + bary.indexOf(Math.max(...bary))], triangle: t, bary };
  }
  throw new Error('Anchor point is not on its face');
}

/** One 1→4 split. Child 3 is the middle triangle; children 0..2 touch the parent corners. */
function subdivide({ params, indices, regionIds }) {
  const next = { params: params.slice(), indices: [], regionIds: [], parents: [] };
  const middles = new Map();
  const middle = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (!middles.has(key)) {
      middles.set(key, next.params.length);
      next.params.push(params[a].map((v, k) => (v + params[b][k]) / 2));
    }
    return middles.get(key);
  };
  for (let t = 0; t < regionIds.length; t++) {
    const [a, b, c] = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]];
    const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
    next.indices.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    for (let e = 0; e < 4; e++) { next.regionIds.push(regionIds[t]); next.parents.push(t); }
  }
  return next;
}

function toFixture(sample, mesh, level, anchors) {
  const positions = new Float64Array(3 * mesh.params.length);
  mesh.params.forEach((p, i) => positions.set(sample.project(p), 3 * i));
  const id = (l) => (l === 0 ? sample.id : `${sample.id}-L${l}`);
  return {
    schema: 'smcs.fixture/1', id: id(level), name: sample.name, units: 'mm',
    mesh: {
      positions,
      indices: Uint32Array.from(mesh.indices),
      // Subdivision only appends vertices, so a vertex keeps its ID at every level.
      materialIds: Uint32Array.from(mesh.params, (_, i) => i),
      regionIds: Uint16Array.from(mesh.regionIds),
    },
    regions: FACES.map((face, i) => ({ id: i, name: face.name })),
    anchors,
    refinement: {
      level,
      parentTriangles: level === 0 ? null : Uint32Array.from(mesh.parents),
      parentFixture: level === 0 ? null : id(level - 1),
    },
  };
}

/** createSample('rounded-block', {level: 1}) → smcs.fixture/1 with typed arrays. */
export function createSample(kind, { level = 0 } = {}) {
  if (!Object.hasOwn(SAMPLES, kind)) throw new RangeError(`Unknown sample kind: ${kind}`);
  if (!Number.isInteger(level) || level < 0 || level > 3) throw new RangeError(`Level must be 0..3, got ${level}`);
  const sample = SAMPLES[kind]();
  let mesh = boxSurface(sample);
  let fixture = toFixture(sample, mesh, 0, placeAnchors(sample, mesh));
  for (let l = 1; l <= level; l++) {
    mesh = subdivide(mesh);
    const finer = toFixture(sample, mesh, l, []);
    finer.anchors = rebindAnchors(fixture, finer).anchors;
    fixture = finer;
  }
  return fixture;
}

/**
 * Carries anchors from a fixture to its direct refinement. The anchor keeps its ID and its
 * material point (same barycentric place on the parent triangle); triangle and weights are new.
 */
export function rebindAnchors(oldFixture, newFixture) {
  const parents = newFixture.refinement.parentTriangles;
  if (!parents || newFixture.refinement.parentFixture !== oldFixture.id) {
    throw new Error(`${newFixture.id} is not a direct refinement of ${oldFixture.id}`);
  }
  const children = new Map();
  parents.forEach((p, t) => { if (!children.has(p)) children.set(p, []); children.get(p).push(t); });
  const table = [], anchors = [];
  for (const anchor of oldFixture.anchors) {
    const [a, b, c] = anchor.bary;
    const child = a >= 0.5 ? 0 : b >= 0.5 ? 1 : c >= 0.5 ? 2 : 3;
    const bary = [
      [2 * a - 1, 2 * b, 2 * c], [2 * a, 2 * b - 1, 2 * c], [2 * a, 2 * b, 2 * c - 1],
      [1 - 2 * c, 1 - 2 * a, 1 - 2 * b],
    ][child];
    const triangle = children.get(anchor.triangle)[child];
    const heaviest = newFixture.mesh.indices[3 * triangle + bary.indexOf(Math.max(...bary))];
    const next = { ...anchor, triangle, bary, materialId: newFixture.mesh.materialIds[heaviest] };
    anchors.push(next);
    table.push({
      id: anchor.id,
      from: { triangle: anchor.triangle, bary: anchor.bary, materialId: anchor.materialId },
      to: { triangle, bary, materialId: next.materialId },
    });
  }
  return { from: oldFixture.id, to: newFixture.id, table, anchors };
}

/** Negative fixture: the same mesh with one triangle missing. */
export function damageFixture(fixture, triangleIndex) {
  const { mesh } = fixture;
  if (!(triangleIndex >= 0 && triangleIndex < mesh.regionIds.length)) throw new RangeError('No such triangle');
  const keep = (array, width) => array.filter((_, i) => Math.floor(i / width) !== triangleIndex);
  return {
    ...fixture,
    id: `${fixture.id}-damaged`, name: `${fixture.name} (triangle ${triangleIndex} missing)`,
    mesh: { ...mesh, indices: keep(mesh.indices, 3), regionIds: keep(mesh.regionIds, 1) },
    anchors: fixture.anchors.filter((a) => a.triangle !== triangleIndex)
      .map((a) => (a.triangle > triangleIndex ? { ...a, triangle: a.triangle - 1 } : a)),
    refinement: { level: fixture.refinement.level, parentTriangles: null, parentFixture: null },
  };
}
