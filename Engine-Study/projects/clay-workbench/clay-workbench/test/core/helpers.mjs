import { readFileSync } from 'node:fs';
import * as core from '../../src/core/index.js';

export const D = core.ANCHOR_DENOMINATOR;
export const clone = (x) => JSON.parse(JSON.stringify(x));
export const fixtureFile = (n) => JSON.parse(readFileSync(new URL(`../../fixtures/${n}`, import.meta.url)));
export const scene = core.createDefaultScene();
export const minimal = core.createMinimalScene();
export const plain = (vertices, faces, extra = {}) => ({ schema: 'clay-fixture/1', name: 't', units: 'du', vertices, faces, ...extra });

// Flat or bent nu x nv quad sheet.
export function sheet(nu, nv, at, extra = {}) {
  const vertices = [], faces = [], id = (i, j) => j * (nu + 1) + i;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) vertices.push(at(i, j));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) faces.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]);
  return plain(vertices, faces, { corners: [id(0, 0), id(nu, 0), id(nu, nv), id(0, nv)], ...extra });
}
export const octahedron = plain([[1, 0, 0], [-1, 0, 0], [0, 1.2, 0], [0, -1, 0], [0, 0, 0.9], [0, 0, -1]],
  [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]]);
export const tetrahedron = plain([[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]], [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]]);
// Open fan with border valences 2, 3 and 5 and an interior vertex of valence 5.
export const fan = plain([[0, 0, 0.4], [1, 0, 0], [0.3, 1, 0.1], [-0.8, 0.6, 0], [-0.8, -0.6, 0.2], [0.3, -1, 0], [1.3, 1.1, 0], [1.6, 0.4, 0.3], [1.5, -0.6, 0.1]],
  [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 1], [1, 6, 2], [1, 7, 6], [1, 8, 7]]);

export const vec = (a, i) => [a[3 * i], a[3 * i + 1], a[3 * i + 2]];
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const anchorOf = (m, v) => ({ face: m.anchorFace[v], bary: [m.anchorBary[3 * v] / D, m.anchorBary[3 * v + 1] / D, m.anchorBary[3 * v + 2] / D] });

const grids = new Map();
export function restMesh(fixture, level) {
  const k = `${fixture.name}${fixture.vertices.length}|${level}`;
  if (!grids.has(k)) grids.set(k, core.subdivideUniform(fixture, level));
  return grids.get(k);
}
// anchor of the level-5 rest vertex nearest a 3D point, optionally limited to one region
export function near(fixture, p, region = null) {
  const m = restMesh(fixture, 5);
  let best = Infinity, at = -1;
  const ok = new Uint8Array(m.anchorId.length);
  for (let f = 0; f < m.faceId.length; f++) if (region === null || m.faceRegion[f] === region) for (let k = 0; k < 3; k++) ok[m.indices[3 * f + k]] = 1;
  for (let v = 0; v < ok.length; v++) { if (!ok[v]) continue; const d = dist(vec(m.rest, v), p); if (d < best) { best = d; at = v; } }
  return anchorOf(m, at);
}

// Topology audit written independently of src/: counts from indices alone.
export function audit(m) {
  const E = new Map(), I = m.indices, bad = { nonManifold: 0, flipped: 0, degenerate: 0 };
  const nV = m.positions.length / 3;
  for (let f = 0; f < I.length / 3; f++) for (let k = 0; k < 3; k++) {
    const a = I[3 * f + k], b = I[3 * f + ((k + 1) % 3)];
    if (a === b) bad.degenerate++;
    const key = Math.min(a, b) * nV + Math.max(a, b), e = E.get(key) ?? { n: 0, s: 0 };
    e.n++; e.s += a < b ? 1 : -1; E.set(key, e);
  }
  const border = [];
  for (const [key, e] of E) { if (e.n > 2) bad.nonManifold++; else if (e.n === 2 && e.s !== 0) bad.flipped++; else if (e.n === 1) border.push([Math.floor(key / nV), key % nV]); }
  return { ...bad, border, euler: nV - E.size + I.length / 3 };
}
