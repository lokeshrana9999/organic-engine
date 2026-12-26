// Stroke presets, as plain requests. All but transferStamp are drawn on the default scene.

const r9 = (x) => Math.round(x * 1e9) / 1e9;

// Anchor at grid position (u, v), in quads, of a patch whose first coarse triangle is `base` and which has `nu` columns.
function onGrid(base, nu, nv, u, v) {
  const i = Math.min(nu - 1, Math.floor(u)), j = Math.min(nv - 1, Math.floor(v)), s = u - i, t = v - j, face = base + 2 * (j * nu + i);
  const [a, b] = t <= s ? [r9(1 - s), r9(s - t)] : [r9(1 - t), r9(s)];
  return { face: t <= s ? face : face + 1, bary: [a, b, r9(1 - a - b)] };
}
const panel = (x, y) => onGrid(0, 8, 6, (x + 2.95) / 0.5, (y + 1.5) / 0.5); // x, y in du, up to the small limit-surface shift
const fold = (u, v) => onGrid(96, 13, 5, u, v); // u: 0..3 front flank, 4..8 bend, 9..13 back flank
const frontSheet = (u, v) => onGrid(226, 3, 3, u, v);

// points on a circular arc, degrees counter-clockwise from +x
const arc = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, k) => { const a = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });

const work = { mode: 'work', policy: 'enforce' };
const proxy = (triangles) => ({ mode: 'proxy', triangles, policy: 'enforce' });
const request = (id, name, notes, strokes, extra = {}) => ({
  schema: 'clay-request/1', id, name, notes, units: 'du', strokes, budget: { triangles: 40000 }, display: { A: work, B: proxy(12000) }, ...extra,
});

// Sweeps right across the material change at x = -0.45, turns sharply and runs down the blue slip.
const grooveLine = [...arc(-1.38, -0.52, 1.05, 119, 78, 5), [-0.72, 0.41], [-0.33, 0.45], [0.06, 0.58], [0.2, 0.32], [0.24, 0.05], [0.19, -0.22]];
const groove = { id: 'groove-1', name: 'Curved groove', kind: 'groove', points: grooveLine.map(([x, y]) => panel(x, y)), radius: 0.075, strength: 0.034, falloff: 0.88, spacing: 0.075, cornerRadius: 0.075 };

const backside = { id: 'fold-1', name: 'Groove along the bend', kind: 'groove', points: [0.7, 1.6, 2.6, 3.5, 4.3].map((v, k) => fold(3 + [0.42, 0.55, 0.62, 0.55, 0.42][k], v)), radius: 0.1, strength: 0.018, falloff: 0.9, spacing: 0.1, cornerRadius: 0.1 };

const ridgeLine = arc(-1.9, -1.72, 1.35, 122, 40, 10);
const ridge = { id: 'ridge-1', name: 'Raised rib', kind: 'ridge', points: ridgeLine.map(([x, y]) => panel(x, y)), radius: 0.1, strength: 0.045, falloff: 0.95, spacing: 0.1, cornerRadius: 0.1 };
const rings = { id: 'rings-1', name: 'Ring row', kind: 'stamp', stamp: 'ring', points: [panel(-2.45, 1.0), panel(-1.6, 1.08)], radius: 0.18, strength: 0.03, falloff: 0.95, spacing: 0.42 };
const dimples = { id: 'dimples-1', name: 'Dimples', kind: 'stamp', stamp: 'dimple', points: [panel(0.1, -1.0), panel(0.72, -0.62), panel(0.72, 0.4)], radius: 0.095, strength: 0.024, falloff: 0.96, spacing: 0.24 };
const sheetRidge = { id: 'sheet-1', name: 'Sheet rib', kind: 'ridge', points: [[0.5, 0.6], [1.1, 1.05], [1.75, 1.2], [2.4, 1.7]].map(([u, v]) => frontSheet(u, v)), radius: 0.09, strength: 0.022, falloff: 0.95, spacing: 0.09, cornerRadius: 0.09 };

const full = [groove, ridge, rings, dimples, backside, sheetRidge];
const ring = (id, face, extra = {}) => ({ id, name: `Ring on face ${face}`, kind: 'stamp', stamp: 'ring', points: [{ face, bary: [0.34, 0.33, 0.33] }], radius: 0.09, strength: 0.012, falloff: 0.95, spacing: 0.18, ...extra });

const copy = (x) => JSON.parse(JSON.stringify(x));
export const presets = Object.fromEntries(Object.entries({
  showcase: request('showcase', 'Showcase', 'Groove, rib, rings and dimples on the relief; a groove at the fold and a rib on the front sheet.', full, { budget: { triangles: 60000 }, display: { A: work, B: proxy(34000) } }),
  groove: request('groove', 'Groove', 'A narrow groove that crosses coarse edges and the material boundary, with one sharp turn.', [groove]),
  backside: request('backside', 'Backside', 'A groove on the front flank whose reach wraps onto the bend; the back flank and the sheets stay untouched.', [backside]),
  budget40: request('budget40', 'Budget 40k', 'All strokes at 40 000 triangles.', full, { display: { A: work, B: proxy(34000) } }),
  budget120: request('budget120', 'Budget 120k', 'All strokes at 120 000 triangles.', full, { budget: { triangles: 120000 }, display: { A: work, B: proxy(40000) } }),
  transferStamp: request('transferStamp', 'Transfer stamp', 'Ring stamps on the first faces of whatever fixture is loaded.', [ring('ring-1', 0), ring('ring-2', 5), ring('ring-3', 9)]),
}).map(([k, v]) => [k, copy(v)]));
