// node one.ts <case> [runs] [spoil]   One JSON line: my own measurements, the hash of each run and what the checker says.
import { measure, sha } from './libv.ts';
import { cases } from './cases.ts';
const E = 'file:///E:/projects/personal/engine/';
const { manifoldJoin } = await import(process.env.JOIN ?? E + 'src/join/index.ts');
const { check } = await import(E + 'src/check/index.ts');
const { surfaceLookup } = await import(E + 'src/mesh/index.ts');
const [name, runs = '1', spoil = ''] = process.argv.slice(2), c = cases[name];
const out: any = { name, spoil: spoil || undefined }, hashes: string[] = [];
let first: any, inp: any;
for (let i = 0; i < +runs; i++) {
  const a = c.a(), b = c.b(), input = { a: { mesh: a.tessellate(c.e), carrier: a }, b: { mesh: b.tessellate(c.e), carrier: b }, join: { a: a.part, b: b.part, radius: c.r }, edge: c.e };
  const before = sha(input.a.mesh) + sha(input.b.mesh), t = performance.now();
  let r: any; try { r = await manifoldJoin.join(input); } catch (e: any) { r = { status: 'THREW', issues: [String(e.stack).slice(0, 600)] }; }
  out.joinMs ??= Math.round(performance.now() - t);
  if (sha(input.a.mesh) + sha(input.b.mesh) !== before) out.inputChanged = true;
  hashes.push(r.status === 'ok' ? sha(r.mesh) : r.status);
  first ??= r; inp ??= input;
}
out.runs = +runs; out.hashes = [...new Set(hashes)].map((h) => h.slice(0, 16)); out.status = first.status;
if (first.status !== 'ok') out.issues = first.issues.map((i: any) => (typeof i === 'string' ? i : { code: i.code, message: i.message }));
else {
  let mesh = first.mesh;
  out.inTriangles = (inp.a.mesh.indices.length + inp.b.mesh.indices.length) / 3;
  if (spoil) mesh = spoiled(mesh, spoil);
  const rep = check({ mesh, contacts: [], joins: [inp.join], resolve: surfaceLookup([inp.a.carrier, inp.b.carrier]) });
  out.checker = { valid: rep.valid, bad: rep.items.filter((i: any) => i.outcome !== 'pass' && i.outcome !== 'skipped').map((i: any) => ({ item: i.name, outcome: i.outcome, issues: i.issues.slice(0, 2).map((x: any) => `${x.code}: ${x.message} observed ${x.observed} at ${x.at?.map((y: number) => y.toFixed(2))}`) })), join: rep.items.find((i: any) => i.name === 'join')?.measured, crossing: rep.items.find((i: any) => i.name === 'self-crossing')?.measured, address: rep.items.find((i: any) => i.name === 'address')?.measured };
  out.mine = measure(mesh, inp.a.carrier, inp.b.carrier, c.r, Math.max(0.12, Math.min(c.r / 5, c.e / 1.5)), [inp.a.mesh, inp.b.mesh]);
}
console.log(JSON.stringify(out));

/** Known damage, to see that my own measuring can say no. */
function spoiled(m: any, how: string): any {
  const s = { ...m, positions: m.positions.slice(), indices: m.indices.slice(), uv: m.uv.slice(), trianglePart: m.trianglePart.slice() };
  if (how === 'hole') { s.indices = s.indices.slice(3); s.trianglePart = s.trianglePart.slice(1); }
  if (how === 'slide') for (let i = 1; i < s.uv.length; i += 2) s.uv[i] = Math.min(1, s.uv[i] + 0.01);
  if (how === 'dent') { const p = m.pointId[m.vertexChart.findIndex((x: number) => x === 0xffff)]; for (let v = 0; v < m.pointId.length; v++) if (m.pointId[v] === p) for (let d = 0; d < 3; d++) s.positions[3 * v + d] += 0.15 * m.surfaceNormals[3 * v + d]; }
  if (how === 'poke') { const p = m.pointId[m.vertexChart.findIndex((x: number) => x === 0xffff)]; for (let v = 0; v < m.pointId.length; v++) if (m.pointId[v] === p) for (let d = 0; d < 3; d++) s.positions[3 * v + d] -= 15 * m.surfaceNormals[3 * v + d]; }
  return s;
}
