// Standalone generator for the transfer sleeve and the negative fixtures. No src/ imports, fixed seeds.
// Usage: node scripts/fixtures/make-transfer.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const OUT = fileURLToPath(new URL('../../fixtures/', import.meta.url)); mkdirSync(OUT, { recursive: true });
const rng = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = (a, r) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const write = (name, o) => { writeFileSync(OUT + name + '.json', JSON.stringify(o) + '\n'); console.log(name.padEnd(36), `${o.vertices?.length ?? '-'} v  ${o.faces?.length ?? '-'} f`); };

const NU = 16, NV = 10, LEN = 2.4;
// Asymmetric cross-section and slight taper: symmetry must not hide a seam or orientation mistake.
const shape = (i, j) => { const a = 2 * Math.PI * (i % NU) / NU, t = j / NV, r = 0.62 + 0.05 * Math.cos(2 * a + 0.4) + 0.03 * Math.sin(3 * a) - 0.07 * t; return [r * Math.cos(a) + 0.08 * Math.sin(3 * t), LEN * (t - 0.5), r * Math.sin(a)]; };

function sleeve({ name, seed, loop }) {
  const rand = rng(seed), id = (i, j) => j * (NU + 1) + i; // columns 0 and NU are the two sides of the seam
  const V = [], UV = []; for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) { V.push(shape(i, j)); UV.push([i / NU, j / NV]); }
  let F = []; for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), d = id(i, j + 1); F.push([a, d, c], [a, c, b]); } // outward normals
  const reg = f => { const v = f.reduce((s, q) => s + UV[q][1], 0) / 3; return v < 0.3 ? 1 : v < 0.7 ? 2 : 3; };
  let R = F.map(reg);
  const loopIds = loop === 'patch' ? [id(9, 4), id(10, 4), id(11, 4), id(12, 5), id(12, 6), id(11, 6), id(10, 6), id(9, 5)] : Array.from({ length: NU }, (_, i) => id(i, 7));
  const ek = (a, b) => a < b ? `${a},${b}` : `${b},${a}`, keep = new Set(loopIds.map((a, k) => ek(a, loopIds[(k + 1) % loopIds.length])));
  if (loop === 'ring') keep.add(ek(id(NU - 1, 7), id(NU, 7)));
  const facesOn = (a, b) => F.flatMap((f, k) => f.includes(a) && f.includes(b) ? [k] : []);
  const weld = v => v % (NU + 1) === NU && v < (NU + 1) * (NV + 1) ? v - NU : v;
  const valence = () => { const n = new Map(); for (const f of F) for (let k = 0; k < 3; k++) { const a = weld(f[k]), b = weld(f[(k + 1) % 3]); for (const [x, y] of [[a, b], [b, a]]) { if (!n.has(x)) n.set(x, new Set()); n.get(x).add(y); } } return n; };
  const flip = (a, b) => { if (keep.has(ek(a, b))) return false; const s = facesOn(a, b); if (s.length !== 2 || R[s[0]] !== R[s[1]]) return false; let [p, q] = s; const has = f => { const k = F[f].indexOf(a); return F[f][(k + 1) % 3] === b; }; if (!has(p)) [p, q] = [q, p]; const c = F[p].find(x => x !== a && x !== b), d = F[q].find(x => x !== a && x !== b); if (facesOn(c, d).length) return false; F[p] = [a, d, c]; F[q] = [d, b, c]; return true; };
  const split = (a, b) => { if (keep.has(ek(a, b))) return false; const s = facesOn(a, b); if (s.length !== 2) return false; const m = V.length; V.push(V[a].map((x, k) => (x + V[b][k]) / 2)); UV.push(UV[a].map((x, k) => (x + UV[b][k]) / 2)); for (const f of s) { const g = F[f], k = g.findIndex((x, i) => ek(x, g[(i + 1) % 3]) === ek(a, b)), [x, y, z] = [g[k], g[(k + 1) % 3], g[(k + 2) % 3]]; F[f] = [x, m, z]; F.push([m, y, z]); R.push(R[f]); } return true; };
  // Stay inside the seam columns and clear of the loop, so the edits never change what is declared.
  let flips = 0, splits = 0;
  for (let n = 0; n < 4000 && flips < 26; n++) { const f = F[Math.floor(rand() * F.length)], k = Math.floor(rand() * 3), a = f[k], b = f[(k + 1) % 3], c = valence(); const o = facesOn(a, b).map(q => F[q].find(x => x !== a && x !== b)); if (o.length !== 2 || c.get(weld(a)).size < 6 && c.get(weld(b)).size < 6 || c.get(weld(a)).size < 5 || c.get(weld(b)).size < 5 || o.some(x => c.get(weld(x)).size > 7)) continue; const L = (x, y) => Math.hypot(...V[x].map((p, i) => p - V[y][i])); if (L(...o) > 1.7 * L(a, b)) continue; if (flip(a, b)) flips++; }
  for (let n = 0; n < 400 && splits < 7; n++) { const f = F[Math.floor(rand() * F.length)], k = Math.floor(rand() * 3), a = f[k], b = f[(k + 1) % 3], c = valence(), o = facesOn(a, b).map(q => F[q].find(x => x !== a && x !== b)); if (o.some(x => c.get(weld(x)).size > 7)) continue; if (split(a, b)) splits++; }
  const hist = {}; for (const [v, s] of valence()) { const j = V[v][1]; if (Math.abs(Math.abs(j) - LEN / 2) > 1e-9) hist[s.size] = (hist[s.size] ?? 0) + 1; }
  // Independent indexing: neither vertex nor face order reveals the grid.
  const vo = shuffle(V.map((_, i) => i), rand), to = []; vo.forEach((o, n) => { to[o] = n; });
  const fo = shuffle(F.map((_, i) => i), rand), rot = fo.map(() => Math.floor(rand() * 3));
  const turn = (t, k) => [0, 1, 2].map(i => t[(i + k) % 3]);
  const o = { schema: 'clay-fixture/1', name, units: 'du', vertices: vo.map(i => V[i]), faces: fo.map((f, n) => turn(F[f], rot[n]).map(v => to[v])), faceId: fo.map(f => 5000 + 3 * f), material: fo.map(f => R[f] === 3 ? 12 : 11), region: fo.map(f => 20 + R[f]),
    materials: { 11: { name: 'Body slip' }, 12: { name: 'Collar slip' } }, regions: { 21: { name: 'Foot' }, 22: { name: 'Belly' }, 23: { name: 'Collar' } },
    protectedLoops: [{ id: 1, name: loop === 'patch' ? 'Inlay rim' : 'Collar ring', vertices: loopIds.map(v => to[v]), closed: true }],
    cornerUV: fo.map((f, n) => turn(F[f], rot[n]).map(v => UV[v])), identifications: Array.from({ length: NV + 1 }, (_, j) => rand() < 0.5 ? [to[id(0, j)], to[id(NU, j)]] : [to[id(NU, j)], to[id(0, j)]]) };
  console.log('  interior valences', JSON.stringify(hist), `flips ${flips} splits ${splits}`);
  return o;
}
write('transfer-sleeve', sleeve({ name: 'Transfer sleeve', seed: 20240611, loop: 'patch' }));
// Harder variant: the protected loop itself runs through the seam and is a path only after identification.
write('transfer-sleeve-ringloop', sleeve({ name: 'Transfer sleeve, loop through the seam', seed: 77, loop: 'ring' }));

const sheet = (n, off = [0, 0, 0]) => { const v = [], f = []; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v.push([i / n + off[0], j / n + off[1], 0.05 * Math.sin(3 * i / n) + off[2]]); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; f.push([a, a + 1, a + n + 2], [a, a + n + 2, a + n + 1]); } return { v, f }; };
const fx = (name, vertices, faces, extra = {}) => ({ schema: 'clay-fixture/1', name, units: 'du', vertices, faces, material: faces.map(() => 1), region: faces.map(() => 1), materials: { 1: { name: 'Clay' } }, regions: { 1: { name: 'Sheet' } }, protectedLoops: [], ...extra });
const M = []; const neg = (file, o, expect, witness, why) => { write(file, o); M.push({ file: file + '.json', expect, witness, why }); };
{ const { v, f } = sheet(3); v.push([0.5, 0.5, 0.6]); f.push([5, 6, 16]); neg('negative-nonmanifold-edge', fx('Fin on an interior edge', v, f), { status: 'invalid-input' }, { edge: [5, 6] }, 'three faces share one edge'); }
{ const { v, f } = sheet(3); f[7] = [f[7][0], f[7][2], f[7][1]]; neg('negative-orientation', fx('One face wound backwards', v, f), { status: 'invalid-input' }, { face: 7 }, 'neighbours disagree on orientation'); }
{ const a = sheet(3), b = sheet(3, [1, 0, 0.05 * Math.sin(3)]), o = a.v.length; b.v.forEach((p, i) => { if (i % 4 === 0) b.v[i] = a.v[i + 3].slice(); }); neg('negative-undeclared-seam', fx('Coincident seam left undeclared', [...a.v, ...b.v], [...a.f, ...b.f.map(t => t.map(x => x + o))]), { status: 'ok', warning: true, components: 2, boundaryLoops: 2 }, { pairs: [0, 1, 2, 3].map(j => [j * 4 + 3, o + j * 4]) }, 'touching borders must stay open and be reported, never welded'); }
{ const { v, f } = sheet(3); v[9] = [v[9][0], null, v[9][2]]; neg('negative-nan-vertex', fx('Missing coordinate (JSON has no NaN)', v, f), { status: 'invalid-input' }, { vertex: 9 }, 'non-finite coordinate; the suite also injects a real NaN'); }
{ const { v, f } = sheet(3); neg('negative-protected-loop', fx('Protected loop skips across faces', v, f, { protectedLoops: [{ id: 1, name: 'Broken', vertices: [5, 6, 10, 13], closed: true }] }), { status: 'invalid-input' }, { edge: [10, 13] }, 'consecutive loop vertices are not joined by an edge'); }
{ const a = sheet(3), b = sheet(3, [1, 0, 0]), o = a.v.length; b.v.forEach((p, i) => { if (i % 4 === 0) b.v[i] = a.v[i + 3].slice(); }); b.v[8] = [b.v[8][0] + 0.01, b.v[8][1], b.v[8][2]]; neg('negative-identification-mismatch', fx('Declared pair 0.01 du apart', [...a.v, ...b.v], [...a.f, ...b.f.map(t => t.map(x => x + o))], { identifications: [0, 1, 2, 3].map(j => [j * 4 + 3, o + j * 4]) }), { status: 'invalid-input' }, { pair: [11, o + 8] }, 'identified vertices do not coincide'); }
writeFileSync(OUT + 'negative-manifest.json', JSON.stringify({ schema: 'clay-negatives/1', cases: M }, null, 1) + '\n');
