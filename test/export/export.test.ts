// Files for other programs, read back by a reader that is not ours.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { BufferAttribute, type BufferGeometry, type Mesh as Shown, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import type { Mesh, Vec3 } from '../../src/contract/types.ts';
import { Studio } from '../../src/engine/studio.ts';
import type { Op } from '../../src/engine/edits.ts';
import { shadingNormals } from '../../src/jobs/packet.ts';
import { buildRecipe } from '../../src/recipe/index.ts';
import { Project, StoreError } from '../../src/store/index.ts';
import { Viewer } from '../../src/view/server.ts';

const folder = mkdtempSync(join(tmpdir(), 'exports-')), studio = new Studio();
after(async () => { await studio.close(); rmSync(folder, { recursive: true, force: true }); });

const p = Project.create(join(folder, 'three kinds'), 'three kinds');
const add = (part: string, spec: Record<string, unknown>): Op => ({ op: 'add', part, spec });
const made = studio.apply(p, { base: p.state().head, ops: [
  add('plate', { type: 'sheet', base: { position: [0, 0, 0], direction: [1, 0, 0] }, length: 80, width: [[0.05, 30], [0.95, 30]], thickness: 2, bend: 40, colour: '#c96f4a' }),
  add('pipe', { type: 'tube', base: { position: [0, 60, 0] }, length: 60, radius: 8, hollow: { wall: 2, open: 'both', colour: '#203040' } }),
  add('post', { type: 'tube', base: { position: [0, 120, 0] }, length: 60, radius: 7 }), add('arm', { type: 'tube', on: { part: 'post', at: 0.5 }, angle: 80, length: 30, radius: 3 }),
  { op: 'set', path: 'detail.vertices', value: 6000 },
] });

interface Read { points: Vec3[]; normals: Vec3[]; faces: Vec3[]; names: string[]; colours: BufferAttribute[] }
/** Every triangle of what was read, in the axes and units it was read in. */
function gather(top: Object3D): Read {
  const out: Read = { points: [], normals: [], faces: [], names: [], colours: [] };
  top.updateMatrixWorld(true);
  top.traverse((o) => {
    const { geometry: g } = o as Shown<BufferGeometry>;
    if (!g) return;
    const at = out.points.length, places = g.getAttribute('position'), normals = g.getAttribute('normal'), index = g.getIndex();
    out.names.push(o.name);
    out.colours.push(g.getAttribute('color') as BufferAttribute);
    for (let v = 0; v < places.count; v++) { out.points.push([places.getX(v), places.getY(v), places.getZ(v)]); out.normals.push([normals.getX(v), normals.getY(v), normals.getZ(v)]); }
    const n = index ? index.count : places.count, c = (i: number): number => at + (index ? index.getX(i) : i);
    for (let i = 0; i < n; i += 3) out.faces.push([c(i), c(i + 1), c(i + 2)]);
  });
  return out;
}
/** Closed surfaces and Euler characteristic once points at one place are one. */
function solid({ points, faces }: { points: readonly Vec3[]; faces: readonly Vec3[] }): { shells: number; euler: number; open: number } {
  const ids = new Map<string, number>(), at = points.map((q) => { const k = q.join(); let i = ids.get(k); if (i === undefined) ids.set(k, (i = ids.size)); return i; }), edges = new Map<string, number>(), up = [...ids.values()], find = (x: number): number => (up[x] === x ? x : (up[x] = find(up[x])));
  let count = 0;
  for (const f of faces) {
    const [a, b, c] = f.map((v) => at[v]);
    if (a === b || b === c || c === a) continue;
    count++;
    for (const [x, y] of [[a, b], [b, c], [c, a]]) { up[find(x)] = find(y); const k = x < y ? `${x} ${y}` : `${y} ${x}`; edges.set(k, (edges.get(k) ?? 0) + (x < y ? 1 : -1)); }
  }
  const used = new Set(faces.flatMap((f) => f.map((v) => at[v])));
  return { shells: new Set([...used].map(find)).size, euler: used.size - edges.size + count, open: [...edges.values()].filter((n) => n !== 0).length };
}
const ours = (m: Mesh): { points: Vec3[]; faces: Vec3[] } => ({ points: Array.from({ length: m.pointId.length }, (_, v): Vec3 => { const i = m.pointId[v]; return [i, 0, 0]; }), faces: Array.from({ length: m.trianglePart.length }, (_, t): Vec3 => [m.indices[3 * t], m.indices[3 * t + 1], m.indices[3 * t + 2]]) });
const box = (points: readonly Vec3[]): [Vec3, Vec3] => [0, 1].map((side) => [0, 1, 2].map((k) => points.reduce((x, q) => (side ? Math.max(x, q[k]) : Math.min(x, q[k])), side ? -Infinity : Infinity)) as unknown as Vec3) as [Vec3, Vec3];

for (const format of ['glb', 'obj'] as const) test(`${format} read back by three has the same size, axes, surfaces, normals and colours`, async () => {
  const got = await made;
  assert.ok(got.status === 'committed' && got.validity === 'valid', JSON.stringify(got));
  const r = p.resolve(), out = await studio.export(p, r, format), bytes = readFileSync(out.file), mesh = buildRecipe(r.recipe).ok!.mesh, normals = shadingNormals(mesh);
  assert.deepEqual([out.status, out.bytes, out.file.endsWith(`.${format}`)], ['valid', bytes.length, true]);
  const top = format === 'glb' ? (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')).scene : new OBJLoader().parse(bytes.toString('utf8')), read = gather(top);
  assert.deepEqual(read.names, ['plate', 'pipe', 'post', 'arm']);

  // Back into millimetres with +Z up.
  const back = ([x, y, z]: Vec3, by: number): Vec3 => (format === 'glb' ? [x * by, -z * by, y * by] : [x, y, z]), points = read.points.map((q) => back(q, 1000));
  const whole = Array.from({ length: mesh.pointId.length }, (_, v): Vec3 => [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]]), [a, b] = [box(whole), box(points)], size = Math.hypot(...a[1].map((x, k) => x - a[0][k]));
  for (const side of [0, 1]) for (const k of [0, 1, 2]) assert.ok(Math.abs(a[side][k] - b[side][k]) < 1e-4 * size, `${a} ${b}`);

  // The surfaces, and that each looks outwards: what they enclose is above 0.
  const { shells, euler, open } = solid(read), wanted = solid(ours(mesh));
  assert.deepEqual({ shells, euler, open }, wanted);
  // A plate and a joined pair are balls, a pipe with two ends is a ring: three surfaces, 2 + 2 + 0.
  assert.deepEqual([shells, euler, open], [3, 4, 0]);
  const volume = (list: readonly Vec3[], faces: readonly Vec3[]): number => faces.reduce((n, f) => { const [p0, p1, p2] = f.map((v) => list[v]); return n + (p0[0] * (p1[1] * p2[2] - p1[2] * p2[1]) + p0[1] * (p1[2] * p2[0] - p1[0] * p2[2]) + p0[2] * (p1[0] * p2[1] - p1[1] * p2[0])) / 6; }, 0), mm3 = volume(whole, ours(mesh).faces);
  assert.ok(mm3 > 0 && Math.abs(volume(points, read.faces) / mm3 - 1) < 1e-4);

  // Normals, corner by corner: both list the triangles part by part in the order of the mesh.
  const order = mesh.parts.flatMap((_, i) => Array.from(mesh.trianglePart.keys()).filter((t) => mesh.trianglePart[t] === i));
  assert.equal(order.length, read.faces.length);
  let worst = 0;
  order.forEach((t, i) => { for (let k = 0; k < 3; k++) { const v = mesh.indices[3 * t + k], n = back(read.normals[read.faces[i][k]], 1), c = [0, 1, 2].reduce((s, j) => s + n[j] * normals[3 * v + j], 0) / Math.hypot(...n); worst = Math.max(worst, Math.acos(Math.min(1, c)) * 180 / Math.PI); } });
  assert.ok(worst < 0.1, `${worst} degrees`);

  // The wall of the pipe has two colours, the plate its own. glTF keeps light, not what the screen shows.
  const light = (hex: number): number => (hex / 255 <= 0.04045 ? hex / 255 / 12.92 : ((hex / 255 + 0.055) / 1.055) ** 2.4), [red] = read.colours[0].array;
  assert.ok(Math.abs(red - light(0xc9)) < 1e-3, `${red}`);
  assert.equal(new Set(Array.from({ length: read.colours[1].count }, (_, v) => read.colours[1].getX(v).toFixed(3))).size, 2);
});

const refused = (code: string) => (e: unknown): boolean => e instanceof StoreError && e.code === code;
const files = (q: Project): string[] => (existsSync(join(q.folder, 'exports')) ? readdirSync(join(q.folder, 'exports')).sort() : []);

test('what is not valid, or no longer counts, is refused, and an earlier file stays as it was', async () => {
  const q = Project.create(join(folder, 'two'), 'two'), ball = (x: number): Op => add(`ball${x}`, { type: 'solid', base: { position: [x, 0, 0] }, length: 20, sections: [{ at: 0.5, width: 20, height: 20 }] });
  const good = await studio.apply(q, { base: q.state().head, ops: [ball(0), ball(40), { op: 'set', path: 'detail.vertices', value: 2000 }] });
  assert.ok(good.status === 'committed' && good.validity === 'valid', JSON.stringify(good));
  const first = await studio.export(q, q.resolve(), 'glb'), before = readFileSync(first.file), names = files(q);

  const bad = await studio.apply(q, { base: q.state().head, ops: [{ op: 'set', path: 'parts.ball40.base.position.0', value: 12 }] });
  assert.ok(bad.status === 'committed' && bad.validity === 'invalid');
  await assert.rejects(studio.export(q, q.resolve(), 'glb'), refused('not-valid'));
  await assert.rejects(studio.export(q, q.resolve(), 'glb'), (e: Error) => !e.message.includes(first.file));
  assert.deepEqual([files(q), readFileSync(first.file).equals(before)], [names, true]);

  const draft = await studio.export(q, q.resolve(), 'glb', { draft: true }), text = readFileSync(draft.file).toString('latin1');
  assert.ok(draft.status === 'draft' && draft.file.endsWith('-draft.glb') && text.includes('"status":"draft"') && text.includes('(draft, not valid)'));
  assert.match(readFileSync((await studio.export(q, q.resolve(), 'obj', { draft: true })).file, 'utf8'), /DRAFT: this shape is not valid/);

  // The verdict of an earlier checker: on record, and it no longer counts.
  const old = q.resolve(good.revision!), report = join(q.folder, 'reports', `${old.id}.json`), said = JSON.parse(readFileSync(report, 'utf8'));
  writeFileSync(report, JSON.stringify({ ...said, checker: 'older' }));
  await assert.rejects(studio.export(Project.open(q.folder), old, 'glb'), (e: Error) => refused('not-valid')(e) && /no longer counts/.test(e.message));
  // A verdict on another shape: nothing is written in its name.
  writeFileSync(report, JSON.stringify({ ...said, report: { ...said.report, subjectHash: 'other' } }));
  await assert.rejects(studio.export(Project.open(q.folder), old, 'obj'), refused('another-shape'));
  assert.deepEqual([files(q).filter((f) => !f.includes('draft')), readFileSync(first.file).equals(before)], [names, true]);
});

test('the viewer hands the file over, and says why it does not', async () => {
  await made;
  const viewer = await new Viewer(studio).start(0);
  try {
    const page = viewer.address(p.folder), base = page.replace('/a/', '/api/'), head = p.state().head, got = await fetch(`${base}/export/${head}/glb`);
    assert.equal(got.status, 200);
    assert.match(got.headers.get('content-disposition')!, /attachment; filename="three kinds-.*\.glb"/);
    assert.equal(new DataView(await got.arrayBuffer()).getUint32(0, true), 0x46546c67);
    const none = await fetch(`${base}/export/${p.versions().at(-1)!.id}/obj`);
    assert.deepEqual([none.status, typeof (await none.json()).error], [409, 'string']);
  } finally { await viewer.stop(); }
});
