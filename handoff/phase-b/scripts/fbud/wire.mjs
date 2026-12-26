import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'E:/projects/personal/engine/src/solvers/bud/';
function edit(name, pairs) {
  let t = readFileSync(dir + name, 'utf8').replaceAll('\r\n', '\n');
  for (const [a, b] of pairs) { if (t.split(a).length !== 2) throw new Error(`${name}: ${t.split(a).length - 1} times: ${a.slice(0, 60)}`); t = t.replace(a, () => b); }
  writeFileSync(dir + name, t);
}
edit('relief.ts', [
  ["import { UMAX } from './outline.ts';", "import { buildSkin, type Skin } from './clearance.ts';\nimport { UMAX } from './outline.ts';"],
  ["/** The most the layers of one petal raise a face, or the edge next to it, within a rectangle of the flat pattern. */\nclass Bounds {",
   "/** What the layers of one petal may raise. */\nexport interface FaceBounds {\n  /** Anywhere on the rim. */\n  readonly rim: number;\n  /** A face, or the edge next to it, within a rectangle: `along` in mm, `across` in shares of the half width. */\n  shares(chart: string, along: Vec2, across: Vec2): number;\n}\n\n/** The most the layers of one petal raise a face, or the edge next to it, within a rectangle of the flat pattern. */\nclass Bounds implements FaceBounds {"],
  ['  private readonly rim: number;', '  readonly rim: number;'],
  ["/** Room for the relief on a ring's petals, or null when there is none to make. */", "/** Samples of a ring's petals, with their relief's bounds, for measuring the gaps that the fit leaves. */\nexport function buildSkins(rg: Ring, layers: readonly DetailLayer[]): Skin[] {\n  return rg.petals.map((p) => {\n    const mine = layers.filter((l) => l.part === p.id);\n    return buildSkin(rg, p, mine.length ? new Bounds(p, mine) : null);\n  });\n}\n\n/** Room for the relief on a ring's petals, or null when there is none to make. */"],
]);
edit('types.ts', [
  ["import type { Pads } from './pads.ts';", "import type { Skin } from './clearance.ts';\nimport type { Pads } from './pads.ts';"],
  ['  pads: Pads | null;\n', "  pads: Pads | null;\n  /** Samples for measuring real gaps; there for every ring as soon as any ring of the bud has pads. */\n  skins: Skin[] | null;\n  /** The largest shortfall that measuring found and the fit could not mend, against its own petals and all rings inside it. */\n  tight: Demand;\n"],
]);
edit('field.ts', [['root: { amount: 0 }, pads: null,', 'root: { amount: 0 }, pads: null, skins: null, tight: { amount: 0 },']]);
edit('fit.ts', [
  ["import { outline } from './outline.ts';", "import { freedom, sampleRing, tightPlaces } from './clearance.ts';\nimport { outline } from './outline.ts';"],
  ['/** Start from demands found by an earlier exact check. */', `/**
 * What the rules above miss: measures the gaps on the smooth surface with the relief's bounds on it and
 * asks for the rest where one falls short. The last measurement stays in \`rg.tight\`.
 */
function gapDemand(rg: Ring, inner: readonly Ring[], record: boolean): number {
  sampleRing(rg);
  rg.tight = { amount: 0 };
  let worst = 0;
  for (const t of tightPlaces(rg, inner, rg.clearance - GAP_TOL)) {
    const short = rg.clearance - t.gap, own = t.ringA === t.ringB;
    if (short > rg.tight.amount) {
      const skin = t.ringA.skins![t.petalA];
      rg.tight = {
        amount: short, inner: t.ringA.petals[t.petalA].id, outer: t.ringB.petals[t.petalB].id, ring: t.ringA, at: skin.node[t.a],
        s: skin.s[Math.floor(t.a / skin.columns)] / skin.s[skin.rows - 1], expected: rg.clearance, observed: t.gap,
      };
    }
    if (record) continue;
    // The place on this ring: its spacing grows for two of its own petals, and all of it moves out for a petal inside.
    const mine = t.ringA === rg ? { petal: t.petalA, sample: t.a } : { petal: t.petalB, sample: t.b };
    const ramp = freedom(rg, mine.petal, mine.sample);
    if (ramp < ROOT || (own && rg.dir === 0)) continue;
    const at = rg.skins![mine.petal].node[mine.sample], s = rg.sig[Math.floor(at / rg.NC)];
    worst = Math.max(worst, short);
    if (own) raise(rg, rg.E2, s, rg.phi[at], Math.min(E_STEP, short / rg.gapRow[Math.floor(at / rg.NC)]) / ramp);
    else raise(rg, rg.D2, s, rg.phi[at], short / ramp);
  }
  return worst;
}

/** Start from demands found by an earlier exact check. */`],
  ["const RELIEF_TOL = 0.01;     // mm; the bounds themselves are wider than the relief by far more\n", "const RELIEF_TOL = 0.01;     // mm; the bounds themselves are wider than the relief by far more\nconst GAP_TOL = 0.01;        // mm; how far a measured gap may stay below the clearance\nconst GAP_PASSES = 12;       // further passes a ring may take for gaps that only measuring finds\n"],
  ['rg.demand = { amount: 0 }; rg.root = { amount: 0 };', 'rg.demand = { amount: 0 }; rg.root = { amount: 0 }; rg.tight = { amount: 0 };'],
  ['    let done = false;\n    for (let it = 0; it < iterations; it++) {', '    const inner = rings.slice(r + 1);\n    let done = false, measured = 0;\n    for (let it = 0; it < iterations + measured; it++) {'],
  ['      if (w <= 0 && d <= 0) { done = true; break; }\n', `      if (w <= 0 && d <= 0) {
        if (!rg.skins || measured >= GAP_PASSES || !(gapDemand(rg, inner, false) > 0)) { done = true; break; }
        measured++;
        if (rg.E2.some((x) => x > 0)) { w = 1; rg.eOn = true; }
        if (rg.D2.some((x) => x > 0)) { d = 1; rg.dOn = true; }
      }
`],
  ['      if (found.left.amount > 0.03) found.converged = false;\n    }\n', '      if (found.left.amount > 0.03) found.converged = false;\n    }\n    if (rg.skins && (!done || measured >= GAP_PASSES)) gapDemand(rg, inner, true);\n'],
]);
edit('solve.ts', [
  ["import { buildPads } from './relief.ts';", "import { buildPads, buildSkins } from './relief.ts';"],
  ['    for (const rg of rings) rg.pads = buildPads(rg, layers);\n', '    for (const rg of rings) rg.pads = buildPads(rg, layers);\n    if (rings.some((rg) => rg.pads)) for (const rg of rings) rg.skins = buildSkins(rg, layers);\n'],
]);
