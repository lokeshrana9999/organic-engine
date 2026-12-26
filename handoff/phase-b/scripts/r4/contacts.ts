// Fourth review, contacts and motion. Truth is by construction or by the separating-axis test written here.
import { check, checkInterval, checkClip } from 'file:///E:/projects/personal/engine/src/check/index.ts';
import { box, contact, map, merge, rename, subject, type Piece } from 'file:///E:/projects/personal/engine/test/check/shapes.ts';

type V = [number, number, number];
const brief = (r: any): string => r.items.filter((i: any) => i.outcome !== 'pass' && i.outcome !== 'skipped').map((i: any) => `${i.name}:${i.outcome}:${i.issues.map((x: any) => x.code).join('/')}`).join(' | ');
const say = (what: string, s: any): void => { const r = check(s); console.log(r.valid ? 'ACCEPTED' : 'refused ', what, JSON.stringify(r.contacts), brief(r)); };

// C3: a shell wholly inside a thin leaf, outvoted by an honest pad of the same part.
for (const thick of [0.03, 0.036]) for (const size of [0.3, 1, 2]) for (const pad of [0, 3, 6]) {
  const leaf = box('leaf', [-15, -15, -thick], [15, 15, 0]);
  const flake = box('b', [8, 8, -thick / 2 - 0.002], [8 + size, 8.03 + size, -thick / 2 + 0.004]);
  const shells = pad ? [box('b', [-pad, -pad * 1.01, -0.005], [pad, pad, 4]), flake] : [flake];
  say(`C3 ${size} mm flake inside a ${thick} leaf, pad half width ${pad}`, subject([leaf, merge('b', shells)], contact('leaf', 'b')));
}

/** Wedge-shaped rim: a slab whose thickness falls to 0 at x = 0, angle `deg`; thorn point pokes down through it. */
for (const deg of [6, 10, 16, 35]) for (const t of [0.008, 0.012]) for (const out of [0.002, 0.005]) for (const half of [15, 30]) {
  const k = Math.tan(deg * Math.PI / 180), L = 3;
  // Top at z = 0, underside at z = -k x.
  const pts: V[] = [[0, -5, 0], [0, 5, 0], [L, -5, 0], [L, 5, 0], [L, -5, -k * L], [L, 5, -k * L]];
  const leaf: Piece = { name: 'leaf', points: pts, triangles: [[0, 2, 3], [0, 3, 1], [0, 1, 5], [0, 5, 4], [2, 4, 5], [2, 5, 3], [0, 4, 2], [1, 3, 5]] };
  const x0 = t / k, r = 4 * Math.tan(half * Math.PI / 180), tip = -(t + out);
  const n = 7, points: V[] = [[x0, 0.031, tip], [x0, 0.031, tip + 4]], triangles: [number, number, number][] = [];
  for (let i = 0; i < n; i++) { const a = 0.2 + 2 * Math.PI * i / n; points.push([x0 + r * Math.cos(a), 0.031 + r * Math.sin(a), tip + 4]); triangles.push([0, 2 + (i + 1) % n, 2 + i], [1, 2 + i, 2 + (i + 1) % n]); }
  say(`C4 wedge ${deg} deg, ${t} thick at the thorn, tip ${out} out of the far side, thorn half angle ${half}`, subject([leaf, { name: 'thorn', points, triangles }], contact('leaf', 'thorn')));
}

// I1: a wire with 3, 5 or 6 sides falls right through another one.
const wire = (name: string, sides: number, r: number, along: 0 | 1, z: number): Piece => {
  const points: V[] = [], triangles: [number, number, number][] = [];
  for (const end of [-2, 2.1]) for (let i = 0; i < sides; i++) { const a = Math.PI / 2 + 2 * Math.PI * i / sides, c = r * Math.cos(a), h = z + r * Math.sin(a); points.push(along ? [-c, end, h] : [end, c, h]); }
  for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; triangles.push([i, j, j + sides], [i, j + sides, i + sides]); if (i && j) triangles.push([0, j, i], [sides, sides + i, sides + j]); }
  return { name, points, triangles };
};
const volume = (p: Piece): number => p.triangles.reduce((s, [a, b, c]) => { const [A, B, C] = [p.points[a], p.points[b], p.points[c]]; return s + (A[0] * (B[1] * C[2] - B[2] * C[1]) + A[1] * (B[2] * C[0] - B[0] * C[2]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6; }, 0);
const outward = (p: Piece): Piece => (volume(p) < 0 ? { ...p, triangles: p.triangles.map(([a, b, c]) => [a, c, b]) } : p);
for (const sides of [3, 4, 5, 6]) for (const r of [0.004, 0.0048]) {
  const at = (z: number) => subject([outward(wire('low', sides, r, 0, 0)), outward(wire('up', sides, r, 1, z))], contact('low', 'up'));
  const top = 2 * r + 0.0001, a = at(top), b = at(-top), mids = [0.25, 0.5, 0.75].map((u) => check(at(top - 2 * top * u)));
  const r1 = checkInterval(a, b);
  const clip = checkClip([{ time: 0, subject: at(5) }, { time: 1, subject: a }, { time: 2, subject: b }, { time: 3, subject: at(-5) }]);
  console.log(r1.outcome === 'pass' ? 'ACCEPTED' : 'refused ', `I1 ${sides}-sided wires of radius ${r} pass through each other`, 'ends valid', check(a).valid, check(b).valid, 'still mid frames valid', mids.map((x) => x.valid).join(), 'clip from 5 mm above to 5 mm below:', clip.item.outcome, r1.issues.map((i) => i.code).join());
}

// I2: a leaf whose upper and lower skin are two joined parts; something falls through it.
for (const thick of [0.004, 0.008]) for (const kind of ['wire3', 'thorn']) {
  const slab = box('x', [-3, -3, -thick], [3, 3, 0]);
  const up: Piece = { name: 'upper', points: slab.points, triangles: slab.triangles.slice(2) }, low: Piece = { name: 'lower', points: slab.points, triangles: slab.triangles.slice(0, 2) };
  const thing = (z: number): Piece => {
    if (kind === 'wire3') return map(outward(wire('thing', 3, 0.004, 1, z)), ([x, y, q]) => [x + 0.013, y * 0.5, q]);
    const p: V[] = [[0.1, 0.07, z]], tr: [number, number, number][] = [];
    for (let i = 0; i < 5; i++) p.push([0.1 + 2 * Math.cos(1.2566 * i + 0.3), 0.07 + 2 * Math.sin(1.2566 * i + 0.3), z + 3]);
    p.push([0.1, 0.07, z + 3]);
    for (let i = 0; i < 5; i++) tr.push([0, 1 + (i + 1) % 5, 1 + i], [6, 1 + i, 1 + (i + 1) % 5]);
    return { name: 'thing', points: p, triangles: tr };
  };
  const at = (z: number) => subject([up, low, thing(z)], { fused: [['upper', 'lower']], joins: [{ a: 'upper', b: 'lower', radius: 3 }], contacts: [{ a: 'upper', b: 'thing' }, { a: 'lower', b: 'thing' }] });
  const from = kind === 'wire3' ? 0.0021 : 0.001, to = kind === 'wire3' ? -thick - 0.0041 : -thick - 0.004;
  const s0 = at(from), s1 = at(to), r = checkInterval(s0, s1), end = check(s1), mid = check(at((from + to) / 2));
  console.log(r.outcome === 'pass' ? 'ACCEPTED' : 'refused ', `I2 ${kind} through a ${thick} leaf of two skins`, 'end contacts', JSON.stringify(end.contacts), 'mid contacts', JSON.stringify(mid.contacts), 'end penetration item', end.items.find((i) => i.name === 'penetration')?.outcome, r.issues.map((i) => `${i.code} ${i.message}`).join(' ; ').slice(0, 250));
}
// I3: a closed body turned inside out by the motion.
const tet: Piece = { name: 't', points: [[0, 0, -1], [3, 0, -1], [0, 3, -1], [1, 1, 2]], triangles: [[0, 2, 1], [0, 1, 3], [1, 2, 3], [0, 3, 2]] };
for (const [name, p] of [['tetra', tet], ['box', rename(box('t', [0, 0, -1], [2, 2, 1]), 't')]] as const) {
  const r = checkInterval(subject([p]), subject([map(p, ([x, y, z]) => [x, y, -z])]));
  console.log(r.outcome === 'pass' ? 'ACCEPTED' : 'refused ', `I3 ${name} turned inside out`, r.issues.map((i) => i.code).join());
}
