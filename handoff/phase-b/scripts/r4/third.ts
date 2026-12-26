// Fourth review, third round: motion scan, exact truths for the wedge, still clips of accepted faults.
import { check, checkInterval } from 'file:///E:/projects/personal/engine/src/check/index.ts';
import { box, contact, map, merge, subject, type Piece } from 'file:///E:/projects/personal/engine/test/check/shapes.ts';
type V = [number, number, number];
const rnd = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const thorn = (x: number, y: number, z: number, sides: number, r: number, h: number, turn: number): Piece => {
  const p: V[] = [[x, y, z]], tr: [number, number, number][] = [];
  for (let i = 0; i < sides; i++) { const a = turn + 2 * Math.PI * i / sides; p.push([x + r * Math.cos(a), y + r * Math.sin(a), z + h]); }
  p.push([x, y, z + h]);
  for (let i = 0; i < sides; i++) tr.push([0, 1 + (i + 1) % sides, 1 + i], [sides + 1, 1 + i, 1 + (i + 1) % sides]);
  return { name: 'thorn', points: p, triangles: tr };
};
const skins = (slab: Piece, two: boolean, lowCount: (t: [number, number, number]) => boolean): Piece[] =>
  two ? [{ ...slab, name: 'upper', triangles: slab.triangles.filter((t) => !lowCount(t)) }, { ...slab, name: 'lower', triangles: slab.triangles.filter(lowCount) }] : [slab];
const more = (two: boolean): any => (two ? { fused: [['upper', 'lower']], joins: [{ a: 'upper', b: 'lower', radius: 3 }], contacts: [{ a: 'upper', b: 'thorn' }, { a: 'lower', b: 'thorn' }] } : contact('leaf', 'thorn'));
const pen = (s: any): string | undefined => check(s).items.find((i) => i.name === 'penetration')?.outcome;

const tally: Record<string, number> = {}, errors = new Map<string, number>(), seen: Record<string, number> = {};
const note = (k: string) => { tally[k] = (tally[k] ?? 0) + 1; };
for (let seed = 1; seed <= 300; seed++) for (const two of [false, true]) for (const kind of ['down', 'ridge']) {
  const next = rnd(seed), p = (a: number, b: number) => a + (b - a) * next();
  const T = p(0.003, 0.014), out = p(0.001, 0.005), x = p(-1, 1), y = p(-2, 2), sides = 3 + Math.floor(p(0, 5)), r = p(0.5, 3), h = p(1, 3), turn = p(0, 6);
  let a: any, b: any, mid: any;
  if (kind === 'down') {
    const slab = box('leaf', [-3, -3, -T], [3, 3, 0]), at = (z: number) => subject([...skins(slab, two, (t) => t.every((i) => slab.points[i][2] < 0)), thorn(x, y, z, sides, r, h, turn)], more(two));
    a = at(0.001); b = at(-T - out); mid = b;
  } else {
    // A leaf bent into a ridge along y. The thorn moves level across it: clear on both sides, through it at the ridge.
    const s = p(0.1, 0.5), pts: V[] = [], n = 3;
    for (const yy of [-3, 3]) for (const xx of [-3, 0, 3]) for (const z of [-T, 0]) pts.push([xx, yy, z - s * Math.abs(xx)]);
    const id = (j: number, i: number, k: number) => 6 * j + 2 * i + k, tr: [number, number, number][] = [], q = (A: number, B: number, C: number, D: number) => tr.push([A, B, C], [A, C, D]);
    for (let i = 0; i + 1 < n; i++) { q(id(0, i, 1), id(0, i + 1, 1), id(1, i + 1, 1), id(1, i, 1)); q(id(0, i, 0), id(1, i, 0), id(1, i + 1, 0), id(0, i + 1, 0)); q(id(0, i, 0), id(0, i + 1, 0), id(0, i + 1, 1), id(0, i, 1)); q(id(1, i + 1, 0), id(1, i, 0), id(1, i, 1), id(1, i + 1, 1)); }
    q(id(1, 0, 0), id(0, 0, 0), id(0, 0, 1), id(1, 0, 1)); q(id(0, 2, 0), id(1, 2, 0), id(1, 2, 1), id(0, 2, 1));
    const slab: Piece = { name: 'leaf', points: pts, triangles: tr }, d = Math.min(1.5, (T + out + 0.05) / s), slim = Math.min(r, h * 0.9 / Math.max(1, s));
    const at = (xx: number) => subject([...skins(slab, two, (t) => t.every((i) => i % 2 === 0)), thorn(xx, y, -T - out, sides, slim, h, turn)], more(two));
    a = at(-d); b = at(d); mid = at(0);
  }
  const m = pen(mid); if (m !== 'fail' || pen(a) !== 'pass' || (kind === 'ridge' && pen(b) !== 'pass')) { note(`${kind}, ${two ? 'two skins' : 'one part'}: not usable`); continue; }
  const q = checkInterval(a, b), k = `${kind}, ${two ? 'two skins' : 'one part'}: ${q.outcome === 'pass' ? 'ACCEPTED' : q.outcome}`; note(k);
  for (const i of q.issues) if (i.code === 'internal-error') errors.set(i.message, (errors.get(i.message) ?? 0) + 1);
  if (q.outcome === 'pass' && (seen[k] = (seen[k] ?? 0) + 1) <= 4) console.log(k, 'seed', seed, 'leaf', T.toFixed(4), 'tip below it', out.toFixed(4), 'sides', sides, 'still check at the end of dive or at the ridge:', m, 'other end', kind === 'ridge' ? pen(b) : '-');
}
console.log('motion tally', JSON.stringify(tally));
console.log('internal errors', JSON.stringify([...errors]));

// The accepted flake, in a clip in which it slides about inside the leaf.
const leaf = box('leaf', [-15, -15, -0.036], [15, 15, 0]), at = (d: number) => subject([leaf, map(merge('b', [box('b', [-3, -3.1, -0.005], [3, 3.1, 4]), box('b', [8, 8, -0.02], [9, 9.03, -0.014])]), ([x, y, z]) => [x + d, y, z])], contact('leaf', 'b'));
console.log('C3 flake inside leaf: still', checkInterval(at(0), at(0)).outcome, 'sliding 1 mm', checkInterval(at(0), at(1)).outcome, 'frames valid', check(at(0)).valid, check(at(1)).valid);

// The same plate alone and with a pad, for the clearest cases of round two: which pad size starts to hide it?
for (const pad of [0, 0.5, 1, 2, 3, 4, 8]) { const f = box('b', [8, 8, -0.02], [9, 9.03, -0.014]), r = check(subject([leaf, pad ? merge('b', [box('b', [-pad, -pad * 1.01, -0.005], [pad, pad, 4]), f]) : f], contact('leaf', 'b'))); console.log('C3 pad half width', pad, r.valid ? 'ACCEPTED' : r.contacts[0].state); }
