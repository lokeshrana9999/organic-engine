// The recipe of the short pouch, worked out from its sizes: one shell of patches, and two flaps that grow on the inside of the
// panel with the mouth. Nothing in the engine uses this. The `.json` files beside it are the operations as they were sent.
//
// Places are given as x, across the pouch, u, from the root of the long flap towards that of the short one, and h, up from the
// middle of the front panel, whose inner face is at h = WALL / 2, all in mm. The mirrored pouch is turned over in u.
type V = [number, number, number];
/** Thickness of the shell and of the flaps. */
const WALL = 2, T = 2;
/** `a` and `b`: how far the straight end of the long and the short flap reaches, up to a constant of 4 mm for the short one. `open`: how many degrees the long flap is swung off the mouth. `damage`: one edge of the long flap, `left` at +x and `right` at -x as seen from inside, lifted by `lift` mm, or a slit through it over the mouth. */
export interface P { a: number; b: number; open?: number; vertices?: number; mouth?: number; damage?: string; lift?: number }
const p = (x: number, u: number, h: number): V => [x, h, -u];
const A = { root: -14.5, e0: 4, r1: 2, beta: 50, r2: 3, end: 9 }; // u of root line, straight start, middle radii, dip, u of the leg's face towards B
const Bu = 9; // face of B towards A
function shell(mouth = 3): Record<string, any> {
  const points: any = {}, curves: any = {}, patches: any = {}, cuts: any = {}, X = 20, U = 22, H = 16;
  // Rows of the front panel, of the back panel and of the pocket, from the top down.
  const front = [-U, -8, 6, U], back = [-U, -1, 17, U];
  front.forEach((u, k) => { points[`fl${k}`] = p(-X, u, 0); points[`fr${k}`] = p(X, u, 0); });
  back.forEach((u, k) => { points[`bl${k}`] = p(-X, u, H); points[`br${k}`] = p(X, u, H); });
  const ring = (n: string, x: number, u0: number, u1: number, h: number): void => { points[n + 1] = p(-x, u0, h); points[n + 2] = p(x, u0, h); points[n + 3] = p(x, u1, h); points[n + 4] = p(-x, u1, h); };
  ring('m', 6, -mouth, mouth, 0); ring('o', 14, 3.5, 14, H); ring('s', 14, 3.5, 14, H + 14);
  const line = (n: string, from: string, to: string, join: string, through?: V[]): void => { curves[n] = { from, to, join, ...(through ? { through } : {}) }; };
  const straight = (n: string, from: string, to: string, join: string): void => line(n, from, to, join, [0.25, 0.5, 0.75].map((t) => points[from].map((q: number, k: number) => q + t * (points[to][k] - q)) as V));
  for (const s of ['f', 'b']) {
    for (let k = 0; k < 4; k++) (k % 3 ? straight : line)(`${s}${k}`, `${s}l${k}`, `${s}r${k}`, 'crease');
    for (const side of ['l', 'r']) for (let k = 0; k < 3; k++) line(`${s}${side}${k}${k + 1}`, `${s}${side}${k}`, `${s}${side}${k + 1}`, 'crease');
  }
  for (const side of ['l', 'r']) for (let k = 0; k < 4; k++) line(`w${side}${k}`, `f${side}${k}`, `b${side}${k}`, k % 3 ? 'smooth' : 'crease');
  for (const [n, join] of [['m', 'smooth'], ['o', 'crease'], ['s', 'crease']]) for (let i = 1; i <= 4; i++) line(`${n}${i}${i % 4 + 1}`, n + i, `${n}${i % 4 + 1}`, join, n === 'm' && i % 2 === 0 ? [p(i === 2 ? 8 : -8, 0, 0)] : undefined);
  const frame = (s: string): string[] => [`${s}l1`, `${s}r1`, `${s}r2`, `${s}l2`], round = (s: string): string[] => [`${s}1`, `${s}r12`, `-${s}2`, `-${s}l12`];
  for (const [s, n, name] of [['f', 'm', 'seat'], ['b', 'o', 'bay']]) {
    frame(s).forEach((q, k) => line(`${n}${s}${k + 1}`, `${n}${k + 1}`, q, 'smooth'));
    round(s).forEach((edge, k) => { const j = (k + 1) % 4, i = k + 1; patches[`${name}-${['top', 'right', 'low', 'left'][k]}`] = { sides: [`${n}${i}${j + 1}`, `${n}${s}${j + 1}`, edge.startsWith('-') ? edge.slice(1) : `-${edge}`, `-${n}${s}${i}`] }; });
    for (const [k, w] of [[0, 'top'], [2, 'low']] as const) patches[`${s === 'f' ? 'front' : 'back'}-${w}`] = { sides: [`${s}${k}`, `${s}r${k}${k + 1}`, `-${s}${k + 1}`, `-${s}l${k}${k + 1}`] };
  }
  for (const [side, name] of [['l', 'left'], ['r', 'right']]) for (let k = 0; k < 3; k++) patches[`${name}-${k + 1}`] = { sides: [`f${side}${k}${k + 1}`, `w${side}${k + 1}`, `-b${side}${k}${k + 1}`, `-w${side}${k}`] };
  patches.top = { sides: ['f0', 'wr0', '-b0', '-wl0'] }; patches.low = { sides: ['f3', 'wr3', '-b3', '-wl3'] };
  for (let i = 1; i <= 4; i++) line(`os${i}`, `o${i}`, `s${i}`, 'crease');
  for (let i = 1; i <= 4; i++) { const j = i % 4 + 1; patches[`pocket-${i}`] = { sides: [`o${i}${j}`, `os${j}`, `-s${i}${j}`, `-os${i}`] }; }
  patches['pocket-end'] = { sides: ['s12', 's23', 's34', 's41'] };
  // The two lines that the flaps grow along: across the middle 24 mm of a strip of the front panel. The shares were read off the
  // built patch, whose addresses don't run evenly in mm.
  const root = (n: string, patch: string, u: number): void => {
    cuts[`${n}a`] = { patch, by: 'along', at: 0.17924335, into: [`${n}-1`, `${n}-rest`] }; cuts[`${n}b`] = { patch: `${n}-rest`, by: 'along', at: (0.82075665 - 0.17924335) / (1 - 0.17924335), into: [`${n}-2`, `${n}-3`] }; cuts[`${n}-root`] = { patch: `${n}-2`, by: 'across', at: u, into: [`${n}-over`, `${n}-under`] };
  };
  root('long', 'front-top', 0.5); root('short', 'front-low', 0.2605151941);
  return { type: 'patches', thickness: WALL, points, curves, patches, cuts };
}
/** The middle line of flap A: straight, a turn over, straight down, back, flat, the leg. Counted from the inner face. */
function flapA(leg: number): { length: number; parts: [string, number, number][] } {
  const rad = Math.PI / 180, b = A.beta * rad, target = T / 2 - 0.01; // middle line above the inner face; 0.01 mm deep, so that it rests on the panel for sure
  const h1 = A.e0 + A.r1 * Math.cos(b); // after turning 90+b with radius r1: height e0 + r1*sin(90+b)
  const dip2 = A.r2 * (1 - Math.cos(b));
  const slope = (h1 - dip2 - target) / Math.sin(b);
  const u1 = A.r1 * (1 + Math.sin(b)) + slope * Math.cos(b) + A.r2 * Math.sin(b); // u passed since the root line
  const r3 = 2, uLeg = Bu - 0.5 - T / 2 - (A.root + u1) - r3 + 0.01; // flat length
  const L: [string, number, number][] = [['up', A.e0, 0], ['over', A.r1 * (Math.PI / 2 + b), 90 + A.beta], ['slope', slope, 0], ['back', A.r2 * b, -A.beta], ['flat', uLeg, 0], ['turn', r3 * Math.PI / 2, -90], ['leg', leg, 0]];
  return { length: L.reduce((s, x) => s + x[1], 0), parts: L };
}
export function recipe(o: P): any {
  const { parts: L, length } = flapA(o.a), effects: any = {}; let s = 0;
  for (const [n, l, deg] of L) { if (deg) effects[n] = { do: 'bend', amount: n === 'over' ? deg - (o.open ?? 0) : n === 'turn' ? deg + (o.open ?? 0) : deg, where: { along: [s / length, (s + l) / length], soft: 0.07 / length } }; s += l; }
  const bLen = o.b + 4;
  const R: any = { format: 1, detail: { vertices: o.vertices ?? 8000 }, parts: {
    shell: shell(o.mouth),
    long: { type: 'sheet', on: { part: 'shell', face: 'back', curve: ['long-root'] }, angle: 90, length, thickness: T, outline: 'smooth', width: [[0.5, 24 - T], [0.95, 24 - T]], tipRadius: 1.5, effects },
    short: { type: 'sheet', on: { part: 'shell', face: 'back', curve: ['short-root'] }, angle: 90, length: bLen, thickness: T, outline: 'smooth', width: [[0.5, 24 - T], [0.95, 24 - T]], tipRadius: 1.5 },
  },
  places: { inside: { part: 'shell' }, cover: { part: 'long' }, face: { part: 'short', face: 'back', along: [0.3, 1] }, leg: { part: 'long', face: 'front', along: [0.9, 1] } },
  rules: [{ name: 'seat', a: 'cover', b: 'inside', is: 'must', area: 160 }, { name: 'legs', a: 'long', b: 'short', is: 'may' }],
  seals: { shut: { rule: 'seat', from: [0, -20, 0], to: [0, 10, 14] } } };
  const F: any = {}; let q = 0; for (const [n, l] of L) { F[n] = [q / length, (q + l) / length]; q += l; }
  if (o.damage === 'left' || o.damage === 'right') effects.lift = { do: 'displace', amount: o.lift ?? -0.4, where: { along: [F.back[0], F.turn[0] + 0.3 * (F.turn[1] - F.turn[0])].map((x: number) => +x.toFixed(4)), soft: 0.08, across: o.damage === 'left' ? [0.25, 1] : [-1, -0.25], softAcross: 0.3 } };
  if (o.damage === 'slit') R.parts.slit = { type: 'hole', on: { part: 'long', at: +(F.flat[0] + (6 / 11.47) * (F.flat[1] - F.flat[0])).toFixed(4) }, radius: 1, oval: 5, round: 0.3 };
  for (const n of ['long', 'short']) R.parts[n].material = { stretch: 0.03, squeeze: 0.03, keepVolume: 0.03 };
  return R;
}

/** The mirror image in the plane u = 0: every point moved over, every outline run the other way round. */
export function mirrored(r: any): any {
  const m = structuredClone(r), sh = m.parts.shell, neg = (s: string): string => (s.startsWith('-') ? s.slice(1) : `-${s}`), flip = (q: V): V => [q[0], q[1], -q[2]];
  for (const k in sh.points) sh.points[k] = flip(sh.points[k]);
  for (const c of Object.values<any>(sh.curves)) if (c.through) c.through = c.through.map(flip);
  for (const p of Object.values<any>(sh.patches)) p.sides = [neg(p.sides[0]), ...p.sides.slice(1).reverse().map(neg)];
  for (const c of Object.values<any>(sh.cuts)) if (c.by === 'along') { c.at = 1 - c.at; c.into.reverse(); }
  for (const s of Object.values<any>(m.seals ?? {})) { s.from = flip(s.from); s.to = flip(s.to); }
  return m;
}
