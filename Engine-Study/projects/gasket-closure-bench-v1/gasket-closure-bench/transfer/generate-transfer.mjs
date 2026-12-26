// Transfer fixture: a curved gasket that runs around a 90 degree corner.
//
// Written independently of the main generator. Shares only the snapshot format.
//
// Construction
//  1. A centreline in the unrolled cover plane: leg, rounded corner, leg.
//  2. Lengthwise rails at different offsets, each with its own irregular node
//     spacing. Neighbouring rails are zipped into an unstructured triangulation.
//  3. The plane is wrapped onto a 20 degree cylinder with a slight ripple, so
//     the mating sheet is not planar. Then an arbitrary rotation and translation.
//  4. Only now are coordinates rounded to a binary grid. Both sides copy the
//     same rounded sheet vertices, so contact positions are bitwise equal.
//  5. Each side splits its own random choice of edges at their midpoints. On the
//     grid of step 4 these midpoints are exact, so every small triangle lies
//     exactly in the plane of its parent. The sides end up with unequal meshes
//     that still coincide exactly.
//
// Usage: node transfer/generate-transfer.mjs [--out <folder>]

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSnapshot, serializeSnapshot } from '../src/core/snapshot.js';

export const SHAPE = {
  legIn: 0.42, legOut: 0.46, cornerRadius: 0.3, coverAngleDeg: 20, ripple: 0.012,
  halfContact: 0.07, spacing: 0.065, referenceHalfWidth: 0.5,
  axis: [0.36, -0.48, 0.8], turnDeg: 37, shift: [1.7, -2.3, 0.9], seed: 20251,
};
const TURN = Math.PI / 2;
const cornerStart = SHAPE.legIn;
const cornerMid = SHAPE.legIn + (SHAPE.cornerRadius * TURN) / 2;
const cornerEnd = SHAPE.legIn + SHAPE.cornerRadius * TURN;
const seamLength = cornerEnd + SHAPE.legOut;

// Rows that every contact rail shares. The defects start and end exactly here.
const SLIT = 0.006;   // half-width of the narrow corner gap, about a tenth of the mesh spacing
const OPENING = 0.11; // half-width of the hairline region
const COLUMNS = [-OPENING, -SLIT, 0, SLIT, OPENING].map((d) => cornerMid + d);

// Local distance of side A from the mating sheet, by variant, at a contact node.
// `rail` counts the contact rails from 0 (inside rim) to `last` (outside rim).
export const VARIANTS = {
  closed: () => 0,
  defect: (s) => (Math.abs(s - cornerMid) < SLIT / 2 ? 0.003 : 0),
  hairline: (s) => (Math.abs(s - cornerMid) < OPENING - 1e-9 ? 5e-7 : 0),
  crossing: (s, rail, last) => (Math.abs(s - cornerMid) < SLIT / 2 ? (rail === 0 || rail === last ? 0.004 : -0.004) : 0),
};

const SIDES = {
  A: { sign: 1, ids: { band: 71, border: 64, inside: 58, outside: 59, back: 90, stub: 45 }, label: 'lid' },
  B: { sign: -1, ids: { band: 23, border: 37, inside: 12, outside: 19, back: 88, stub: 66 }, label: 'tray' },
};
const NAMES = { band: 'lip', border: 'guard', inside: 'inner-flank', outside: 'outer-flank', back: 'crown', stub: 'stub' };
const ROLES = { band: 'band', border: 'border', inside: 'inside', outside: 'outside', back: 'back', stub: 'body' };

// Rails around the section behind the contact strip: offset t, height h, material of the strip that ends there.
const REAR = [
  [0.095, 0.012, 'band'], [0.122, 0.04, 'border'], [0.138, 0.085, 'border'], [0.138, 0.15, 'outside'], [0.1, 0.18, 'back'],
  [0, 0.19, 'back'], [-0.1, 0.18, 'back'], [-0.138, 0.15, 'back'], [-0.138, 0.085, 'inside'], [-0.122, 0.04, 'border'], [-0.095, 0.012, 'border'],
];

function random(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(n, rnd) {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return order;
}

const add = (a, b, k = 1) => a.map((x, i) => x + k * b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const n = Math.hypot(...a); return a.map((x) => x / n); };

/** Unrolled cover plane: position and direction of the centreline at length s. */
function centreline(s) {
  const { legIn, cornerRadius: r } = SHAPE;
  if (s <= cornerStart) return { u: s, v: 0, dir: [1, 0] };
  const a = Math.min((s - cornerStart) / r, TURN);
  const beyond = Math.max(0, s - cornerEnd);
  const dir = s >= cornerEnd ? [0, 1] : [Math.cos(a), Math.sin(a)];
  return { u: legIn + r * Math.sin(a), v: r * (1 - Math.cos(a)) + beyond, dir };
}

const coverExtent = SHAPE.legIn + SHAPE.cornerRadius;
const coverRadius = coverExtent / ((SHAPE.coverAngleDeg * Math.PI) / 180);

/** Seam length s, offset t (inside of the corner is negative), height h over the mating sheet. */
function local(s, t, h) {
  const c = centreline(s);
  const u = c.u + t * c.dir[1], v = c.v - t * c.dir[0];
  const psi = (u - coverExtent / 2) / coverRadius;
  const r = coverRadius + SHAPE.ripple * Math.sin(4 * u + 0.4) * Math.cos(3 * v) + h;
  return { p: [r * Math.sin(psi), r * Math.cos(psi) - coverRadius, v], up: [Math.sin(psi), Math.cos(psi), 0] };
}

function rotation(axis, deg) {
  const k = unit(axis), a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return (v) => {
    const kv = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
    return v.map((x, i) => x * c + kv[i] * s + k[i] * dot(k, v) * (1 - c));
  };
}

/** Irregular nodes on [0, L], keeping the given fixed rows and a minimum distance to them. */
function railNodes(count, fixed, rnd) {
  const step = seamLength / count;
  const free = Array.from({ length: count - 1 }, (_, i) => (i + 1 + 0.5 * (rnd() - 0.5)) * step);
  const keep = [0, seamLength, ...fixed];
  return [...keep, ...free.filter((s) => keep.every((k) => Math.abs(s - k) > 0.4 * step))].sort((a, b) => a - b);
}

/** Triangulate between two rails by always taking the shorter diagonal. */
function zip(P, Q, emit) {
  let i = 0, k = 0;
  while (i + 1 < P.length || k + 1 < Q.length) {
    const viaP = i + 1 < P.length ? Math.hypot(P[i + 1].s - Q[k].s, P[i + 1].t - Q[k].t) : Infinity;
    const viaQ = k + 1 < Q.length ? Math.hypot(Q[k + 1].s - P[i].s, Q[k + 1].t - P[i].t) : Infinity;
    if (viaP <= viaQ) { emit(P[i].id, P[i + 1].id, Q[k].id); i++; } else { emit(P[i].id, Q[k + 1].id, Q[k].id); k++; }
  }
}

/** Split marked edges at their midpoints. All neighbours follow, so the mesh stays closed. */
function split(mesh, share, rnd) {
  const mid = new Map();
  const halve = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (!mid.has(key)) {
      const p = mesh.points[a], q = mesh.points[b];
      mid.set(key, rnd() < share ? mesh.points.push(p.map((x, i) => (x + q[i]) / 2)) - 1 : -1);
    }
    return mid.get(key);
  };
  const out = [];
  for (const { v, m } of mesh.tris) {
    const w = [halve(v[0], v[1]), halve(v[1], v[2]), halve(v[2], v[0])];
    const count = w.filter((x) => x >= 0).length;
    // Turn the triangle so that the cases below need only one orientation.
    const r = count === 1 ? w.findIndex((x) => x >= 0) : count === 2 ? (w.findIndex((x) => x < 0) + 1) % 3 : 0;
    const [a, b, c] = [v[r], v[(r + 1) % 3], v[(r + 2) % 3]];
    const [ab, bc, ca] = [w[r], w[(r + 1) % 3], w[(r + 2) % 3]];
    const parts = count === 0 ? [[a, b, c]]
      : count === 1 ? [[a, ab, c], [ab, b, c]]
        : count === 2 ? [[ab, b, bc], [a, ab, bc], [a, bc, c]]
          : [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
    for (const p of parts) out.push({ v: p, m });
  }
  mesh.tris = out;
}

/** Build one variant. `scale` multiplies all lengths before rounding, so contact stays exact at any scale. */
export function generateTransfer({ variant = 'closed', scale = 1, seed = SHAPE.seed } = {}) {
  const lift = VARIANTS[variant];
  if (!lift) throw new RangeError(`unknown variant ${variant}`);
  const turn = rotation(SHAPE.axis, SHAPE.turnDeg);
  const place = (p) => add(turn(p), SHAPE.shift).map((x) => x * scale);
  // Coordinates stay below 4 * scale. 46 fraction bits at scale 1 leave spare
  // mantissa bits for the exact midpoints and stay near Float64 roundoff.
  const grid = 2 ** (46 - Math.ceil(Math.log2(scale)));
  const world = (s, t, h) => place(local(s, t, h).p).map((x) => Math.round(x * grid) / grid);

  // The mating sheet: contact rails common to both sides.
  const rnd = random(seed);
  const b = SHAPE.halfContact;
  const base = seamLength / SHAPE.spacing;
  const sheet = [-b, -b / 3, b / 3, b].map((t, rail) => railNodes(Math.round(base * [0.95, 1.1, 1, 1.2][rail]), COLUMNS, rnd).map((s) => {
    const free = rail % 3 !== 0 && s > 0 && s < seamLength && !COLUMNS.includes(s);
    const offset = t + (free ? 0.012 * (rnd() - 0.5) : 0);
    return { s, t: offset, p: world(s, offset, 0) };
  }));
  const last = sheet.length - 1;

  const all = { points: [], tris: [] };
  for (const [name, { sign, ids }] of Object.entries(SIDES)) {
    const own = random(seed + (name === 'A' ? 101 : 202));
    const mesh = { points: [], tris: [] };
    const put = (p) => mesh.points.push(p) - 1;
    // The unrolled plane (u, v) maps to world (x, z), so "along the seam" x "to
    // the outside" points up, into side A. Its triangles are turned around.
    const tri = (m) => (x, y, z) => mesh.tris.push({ v: sign > 0 ? [x, z, y] : [x, y, z], m: ids[m] });

    const rails = sheet.map((nodes, rail) => nodes.map(({ s, t, p }) => {
      const d = name === 'A' ? lift(s, rail, last) : 0;
      return { s, t, id: put(d === 0 ? p : world(s, t, d)) };
    }));
    for (const [t, h] of REAR) {
      const count = Math.round(base * (h > 0.1 ? 0.6 : 0.85) * (0.9 + 0.2 * own()));
      rails.push(railNodes(count, [], own).map((s) => ({ s, t, id: put(world(s, t, sign * h)) })));
    }
    rails.forEach((P, j) => {
      const Q = rails[(j + 1) % rails.length];
      const material = j < last ? 'band' : j - last < REAR.length ? REAR[j - last][2] : 'band';
      // Zip piecewise between common rows, so a defect cannot spread past its rows.
      const rows = [0, ...(j < last ? COLUMNS : []), seamLength];
      for (let k = 0; k + 1 < rows.length; k++) {
        const part = (R) => R.filter(({ s }) => s >= rows[k] && s <= rows[k + 1]);
        zip(part(P), part(Q), tri(material));
      }
    });
    for (const s of [0, seamLength]) {
      const ring = rails.map((R) => (s === 0 ? R[0] : R[R.length - 1]).id);
      const centre = put(world(s, 0, sign * 0.1));
      ring.forEach((v, j) => { const w = ring[(j + 1) % ring.length]; tri('stub')(...(s === 0 ? [v, w, centre] : [w, v, centre])); });
    }
    split(mesh, name === 'A' ? 0.3 : 0.2, own);
    split(mesh, name === 'A' ? 0.1 : 0.2, own);

    const start = all.points.length;
    all.points.push(...mesh.points);
    all.tris.push(...mesh.tris.map(({ v, m }) => ({ v: v.map((x) => x + start), m })));
  }

  // Neither vertex nor triangle order may carry meaning.
  const mix = random(seed + 303);
  const vertexOrder = shuffled(all.points.length, mix), newIndex = [];
  vertexOrder.forEach((old, i) => { newIndex[old] = i; });
  const triangles = shuffled(all.tris.length, mix).map((i) => {
    const { v, m } = all.tris[i], r = Math.floor(mix() * 3);
    return { v: [0, 1, 2].map((k) => newIndex[v[(k + r) % 3]]), m };
  });

  const rows = [...new Set([...Array.from({ length: 25 }, (_, i) => (i === 24 ? seamLength : (seamLength * i) / 24)), ...COLUMNS])].sort((x, y) => x - y);
  const eps = 1e-5;
  const stations = rows.map((s) => {
    const { p, up } = local(s, 0, 0);
    const across = unit(add(local(s, eps, 0).p, local(s, -eps, 0).p, -1));
    const normal = unit(add(up, across, -dot(up, across)));
    return { p: place(p), across: turn(across), normal: turn(normal) };
  });
  const seamAt = (s) => {
    let sum = 0;
    for (let i = 1; i < rows.length && rows[i] <= s; i++) sum += Math.hypot(...add(stations[i].p, stations[i - 1].p, -1));
    return sum;
  };

  const { A, B } = SIDES;
  const materials = [];
  for (const [side, { ids, label }] of [['B', B], ['A', A]]) for (const [k, id] of Object.entries(ids)) materials.push({ id, name: `${label}.${NAMES[k]}`, side, role: ROLES[k] });
  const touch = ({ ids }) => [ids.band, ids.stub];
  const snapshot = createSnapshot({
    name: `corner-${variant}${scale === 1 ? '' : `-x${scale}`}`,
    referenceHalfWidth: SHAPE.referenceHalfWidth * scale,
    arrays: {
      positions: Float64Array.from(vertexOrder.flatMap((i) => all.points[i])),
      indices: Uint32Array.from(triangles.flatMap((t) => t.v)),
      materialIds: Uint32Array.from(triangles, (t) => t.m),
      triangleIds: Uint32Array.from(triangles, (_, i) => 5000 + i),
    },
    materials: materials.sort((x, y) => x.id - y.id),
    // The stubs close the ends; they meet the other side along the end line only.
    allowedPairs: touch(B).flatMap((b0) => touch(A).map((a) => ({ a: b0, b: a, hinge: false }))),
    forbiddenPairs: [{ a: A.ids.border, b: B.ids.border }],
    seal: {
      surfaceA: [A.ids.band, A.ids.border], surfaceB: [B.ids.band, B.ids.border],
      contactA: [A.ids.band], contactB: [B.ids.band],
      inside: { materials: [A.ids.inside, B.ids.inside], loops: [] },
      outside: { materials: [A.ids.outside, B.ids.outside], loops: [] },
      stations,
    },
    topology: { id: `transfer:${seed}`, rebind: null },
    provenance: { generator: 'transfer-corner', request: { variant, scale, seed }, fixture: 'corner', achieved: null },
  });
  return { snapshot, seamAt, columns: COLUMNS };
}

/** Outcomes from the construction alone. No detector result enters here. */
export function expectedCases() {
  const range = (scale, half) => {
    const { seamAt } = generateTransfer({ scale });
    return [seamAt(cornerMid - half), seamAt(cornerMid + half)];
  };
  // Station planes are straight while the rows bend slightly with the cover;
  // points off the centreline are therefore displaced by up to about 1e-4.
  const tol = 2e-4;
  const defect = (kind, half, scale = 1) => {
    const s = range(scale, half);
    return { kind, s, tol: tol * scale, width: s[1] - s[0] };
  };
  const at = (variant, scale = 1) => ({ file: `corner-${variant}${scale === 1 ? '' : `-x${scale}`}.json`, parameters: { variant, scale, seed: SHAPE.seed } });
  const slit = {
    verdict: 'open', path: 'leak', endpoints: { start: true, end: true },
    reason: `Side A is lifted by 0.003 on one row at the middle of the corner and returns to the sheet ${SLIT} to either side. The slit crosses the whole contact strip.`,
  };
  return [
    { id: 'corner-closed', ...at('closed'), expected: { verdict: 'closed', path: 'sealed', endpoints: { start: true, end: true }, defect: null, reason: 'Both sides use the same mating sheet over the whole strip, with different exact subdivisions.' } },
    { id: 'corner-defect', ...at('defect'), expected: { ...slit, defect: defect('open', SLIT) } },
    { id: 'corner-defect-x100', ...at('defect', 100), expected: { ...slit, defect: defect('open', SLIT, 100), reason: `${slit.reason} All lengths are 100 times larger.` } },
    { id: 'corner-hairline', ...at('hairline'), expected: { verdict: 'open', path: 'leak', codes: ['sub-tolerance-gap'], endpoints: { start: true, end: true }, defect: defect('open', OPENING), reason: 'All contact nodes of side A inside the region are lifted by 5e-7. That is below the uncertainty of 5e-6 but a positive gap in exact coordinates.' } },
    { id: 'corner-hairline-measured', ...at('hairline'), policy: { mode: 'measured' }, expected: { verdict: 'unresolved', path: 'unresolved', codes: ['sub-tolerance'], defect: null, reason: 'The same file read as measured data: a gap of 5e-7 lies inside the uncertainty of 5e-6, so it is neither contact nor a proven gap.' } },
    { id: 'corner-crossing', ...at('crossing'), expected: { verdict: 'fault', codes: ['transversal'], defect: defect('crossing', SLIT), reason: 'On the middle row the rims of side A are lifted by 0.004 while its inner nodes are pushed 0.004 below the sheet. The faces between them cut through side B.' } },
  ];
}

export function writeTransfer(folder) {
  mkdirSync(folder, { recursive: true });
  const cases = expectedCases();
  for (const { file, parameters } of new Map(cases.map((c) => [c.file, c])).values()) {
    writeFileSync(join(folder, file), JSON.stringify(serializeSnapshot(generateTransfer(parameters).snapshot)) + '\n');
  }
  const note = 'Written from the construction in transfer/generate-transfer.mjs, not from detector output. Lengths along the seam count along the station polyline.';
  writeFileSync(join(folder, 'expected.json'), JSON.stringify({ schema: 'gasket-closure-transfer-expected', version: '1.0.0', note, cases }, null, 2) + '\n');
  return cases;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const flag = process.argv.indexOf('--out');
  const folder = flag > 0 ? resolve(process.argv[flag + 1]) : join(dirname(fileURLToPath(import.meta.url)), '..', 'examples', 'transfer');
  for (const c of writeTransfer(folder)) console.log(`${c.id}: expected ${c.expected.verdict} (${c.file})`);
}
