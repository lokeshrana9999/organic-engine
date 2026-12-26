// Verifier: the 41 gasket fixtures through the checker by a plain mapping: one part per material of each connected solid,
// contacts exactly the study's allowed material pairs. Shared vertices keep one point id.
import { ROOT, check, checkClip } from './lib.mjs';
const { fixtures } = await import(ROOT + 'vendor/study/gasket/fixtures/index.js');
const MM = Number(process.argv[2] ?? 10);
function adapt(s) {
  const P = s.arrays.positions.data, I = s.arrays.indices.data, M = s.arrays.materialIds.data, nt = M.length, n = P.length / 3;
  const r = Array.from({ length: n }, (_, i) => i), find = (x) => { while (r[x] !== x) x = r[x] = r[r[x]]; return x; };
  for (let t = 0; t < nt; t++) { r[find(I[3 * t + 1])] = find(I[3 * t]); r[find(I[3 * t + 2])] = find(I[3 * t]); }
  const parts = new Map(), pm = [], pb = [], vid = new Map(), from = [], vp = [], idx = [], tp = [];
  for (let t = 0; t < nt; t++) {
    const b = find(I[3 * t]), key = `m${M[t]}.${b}`; if (!parts.has(key)) { parts.set(key, parts.size); pm.push(M[t]); pb.push(b); }
    const p = parts.get(key); tp.push(p);
    for (let k = 0; k < 3; k++) { const q = `${p}/${I[3 * t + k]}`; if (!vid.has(q)) { vid.set(q, from.length); from.push(I[3 * t + k]); vp.push(p); } idx.push(vid.get(q)); }
  }
  const edges = new Map(); for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) { const a = I[3 * t + k], b = I[3 * t + (k + 1) % 3], b0 = find(a); edges.set(b0, (edges.get(b0) ?? new Map())); const e = edges.get(b0), q = a < b ? `${a},${b}` : `${b},${a}`; e.set(q, (e.get(q) ?? 0) + (a < b ? 1 : -1)); }
  const closed = pb.map((b) => [...edges.get(b).values()].every((x) => x === 0));
  const N = new Float64Array(3 * from.length).map((_, i) => (i % 3 === 1 ? 1 : 0));
  const contacts = []; const names = [...parts.keys()];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (s.allowedPairs.some((a) => (a.a === pm[i] && a.b === pm[j]) || (a.b === pm[i] && a.a === pm[j]))) contacts.push({ a: names[i], b: names[j] });
  return { mesh: { units: 'mm', parts: names.map((name, i) => ({ name, kind: 'bulk', closed: closed[i], charts: [{ id: 'c', periodic: [false, false], restSize: [1, 1] }] })), positions: Float64Array.from(from.flatMap((v) => [P[3 * v] * MM, P[3 * v + 1] * MM, P[3 * v + 2] * MM])), indices: Uint32Array.from(idx), trianglePart: Uint16Array.from(tp), vertexPart: Uint16Array.from(vp), vertexChart: new Uint16Array(from.length), uv: new Float64Array(2 * from.length).fill(0.5), pointId: Uint32Array.from(from), surfaceNormals: N, relief: new Float64Array(from.length), bend: new Float64Array(from.length) }, contacts, joins: [] };
}
let same = 0, falsePass = 0;
for (const f of fixtures) {
  let verdict, why;
  if (f.category === 'static') {
    const r = check(adapt(f.make())), items = r.items.filter((i) => ['topology', 'self-crossing', 'penetration'].includes(i.name)), b = items.filter((i) => i.outcome !== 'pass');
    verdict = !b.length ? 'accepted' : b.some((i) => i.outcome === 'fail') ? 'refused' : 'unresolved';
    why = [...new Set(b.flatMap((i) => i.issues.map((x) => x.code)))].join('+') + ' [' + [...new Set(r.contacts.filter((c) => c.declared).map((c) => c.state))].join(',') + ']';
  } else {
    const r = checkClip(f.interval.frames.map((x) => ({ time: x.t, subject: adapt(x.snapshot) }))).item;
    verdict = r.outcome === 'pass' ? 'accepted' : r.outcome === 'fail' ? 'refused' : 'unresolved'; why = [...new Set(r.issues.map((x) => x.code))].join('+');
  }
  // What each study verdict means here: fault -> refused; open/closed/clear/allowed-contact -> accepted; unresolved -> unresolved (stills: not refused).
  const want = (v) => (v === 'fault' ? 'refused' : v === 'unresolved' ? 'unresolved' : 'accepted'), wants = [f.expected.verdict, ...(f.expected.alternatives ?? []).map((a) => a.verdict).filter(Boolean)].map(want);
  const ok = wants.includes(verdict) || (f.category === 'static' && wants.includes('unresolved') && verdict === 'accepted');
  if (ok) same++; if (f.expected.verdict === 'fault' && verdict === 'accepted') falsePass++;
  console.log(`${ok ? 'same  ' : 'DIFFER'} ${f.id}: study ${f.expected.verdict}, checker ${verdict} ${why}`);
}
console.log(`fixtures ${fixtures.length}, same ${same}, faults accepted ${falsePass}, scale ${MM}`);
