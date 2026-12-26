// Verifier: every request of the study's scripts/sweep.mjs, rewritten from that file, own conversion and own crossing count.
// node sweep.mjs <shard> <of> <out>
import { appendFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { ROOT, check, crossings } from './lib.mjs';
const c = await import(ROOT + 'vendor/study/clay/core/index.js'), fx = c.createMinimalScene(), base = c.defaultRequest(fx);
const [shard, of, out] = [+process.argv[2], +process.argv[3], process.argv[4]];
// Anchors as the builder states them; compare.mjs checks them against the study's own result list.
const points = [{ face: 1, bary: [0.15994643547526402, 0.5601195071728048, 0.2799340573519312] }, { face: 3, bary: [0, 0.09999817575078812, 0.9000018242492118] }, { face: 7, bary: [0.5601376758147845, 0.2399187245886712, 0.1999435995965444] }];
const nominal = { radius: 0.1, strength: 0.03, falloff: 0.8, spacing: 0.05, budget: 12000 }, range = { radius: [0.02, 0.3], strength: [0, 0.12], falloff: [0.05, 1], spacing: [0.005, 0.2], budget: [200, 40000] }, keys = Object.keys(nominal), jobs = [];
const push = (tag, n, p, kind, stamp) => jobs.push({ tag, n, req: { ...base, id: 'sweep', budget: { triangles: Math.round(p.budget) }, strokes: [{ id: 's', kind, ...(kind === 'stamp' ? { stamp: stamp ?? 'dimple' } : {}), points, radius: p.radius, strength: p.strength, falloff: p.falloff, spacing: p.spacing }] } });
for (const k of keys) for (let i = 0; i <= 100; i++) push(`${k} fwd ${i} =`, 2, { ...nominal, [k]: range[k][0] + (range[k][1] - range[k][0]) * i / 100 }, k === 'spacing' ? 'stamp' : 'groove');
for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) for (const x of [0, 1]) for (const y of [0, 1]) for (const kind of ['groove', 'stamp']) push(`extremes ${kind} ${keys[i]}=${range[keys[i]][x]} ${keys[j]}=${range[keys[j]][y]}`, 1, { ...nominal, [keys[i]]: range[keys[i]][x], [keys[j]]: range[keys[j]][y] }, kind);
{ let s = 987654321; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; for (let i = 0; i < 200; i++) { const p = {}; for (const k of keys) p[k] = range[k][0] + (range[k][1] - range[k][0]) * rnd(); const kind = ['groove', 'ridge', 'stamp', 'stamp'][Math.floor(rnd() * 4)], stamp = kind === 'stamp' && rnd() < 0.5 ? 'ring' : undefined; push(`mixed ${i} `, 1, p, kind, stamp); } }
const MM = 10; writeFileSync(out, '');
jobs.forEach((j, at) => {
  if (at % of !== shard) return;
  const r = c.build(j.req, fx), w = r.status === 'ok' ? r.meshes.work : null, line = { tag: j.tag, n: j.n, status: r.status };
  if (w) {
    const n = w.height.length, I = w.indices, R = w.rest, N = w.restNormals, bend = new Float64Array(n), tp = Uint16Array.from(w.faceComponent), vp = new Uint16Array(n); for (let i = 0; i < I.length; i++) vp[I[i]] = tp[(i - i % 3) / 3];
    for (let i = 0; i < I.length; i++) { const t = i - i % 3, a = I[i]; for (const b of [I[t + (i + 1) % 3], I[t + (i + 2) % 3]]) { if (a === b) continue; let x = 0, l = 0; for (let k = 0; k < 3; k++) { const d = R[3 * b + k] - R[3 * a + k]; x += d * (N[3 * b + k] - N[3 * a + k]); l += d * d; } bend[a] = Math.max(bend[a], (w.height[a] < 0 ? x : -x) / l); } }
    const names = [...new Set(tp)].sort().map((k) => `sheet${k}`);
    const s = { mesh: { units: 'mm', parts: names.map((name) => ({ name, kind: 'sheet', closed: false, charts: [{ id: 'c', periodic: [false, false], restSize: [10, 10] }] })), positions: w.positions.map((x) => x * MM), indices: Uint32Array.from(I), trianglePart: tp, vertexPart: vp, vertexChart: new Uint16Array(n), uv: new Float64Array(2 * n).fill(0.5), pointId: Uint32Array.from({ length: n }, (_, i) => i), surfaceNormals: N.slice(), relief: w.height.map((h) => h * MM), bend: bend.map((k) => k / MM) }, contacts: names.length === 2 ? [{ a: names[0], b: names[1] }] : [], joins: [] };
    const q = check(s); line.valid = q.valid; line.tris = I.length / 3; line.parts = names.length; line.states = q.contacts.map((x) => x.state).join(); line.bad = q.items.filter((i) => !['pass', 'skipped'].includes(i.outcome)).map((i) => `${i.name}:${i.outcome}:${i.issues.map((x) => x.code)}`); line.own = crossings(w.positions, I).length; line.hash = createHash('sha256').update(w.positions).digest('hex').slice(0, 12);
  }
  appendFileSync(out, JSON.stringify(line) + '\n');
});
