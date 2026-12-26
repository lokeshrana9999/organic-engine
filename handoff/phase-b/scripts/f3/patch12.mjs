import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'E:/projects/personal/engine/src/solvers/leaf/';
let t = '';
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
const edit = (f, g) => { t = readFileSync(dir + f, 'utf8'); g(); writeFileSync(dir + f, t); };
edit('measure.ts', () => {
  swap(`        fillSection(half, cup, curl, lift, buf);
        return roomAt(k) -`, `        fill(lift);
        return roomAt(k) -`);
  swap(`        fillSection(half, cup, curl, lift, buf);
        // The step that`, `        fill(lift);
        // The step that`);
  swap(`      let failed = tightest[side > 0 ? 0 : 1];
`, `      let failed = tightest[side > 0 ? 0 : 1], filled = NaN;
      const fill = (lift: number): void => {
        if (lift !== filled) fillSection(half, cup, curl, lift, buf);
        filled = lift;
      };
`);
  // One set of sections for the stretch and the lattice.
  swap(`export function measureStretch(leaf: Leaf, segments: readonly Segment[], margins: Margins): Stretch {
  const { stations: S, across: A } = leaf.sampling, { blade } = leaf, H = A / 2, ds = blade.length / S, stride = SECTION_STEPS / H, row = A + 1;
  const x = new Float64Array((S + 1) * row), z = new Float64Array((S + 1) * row), cosine = new Float64Array((S + 1) * row), sine = new Float64Array((S + 1) * row), hw = new Float64Array(S + 1), buf = halfSection();
  for (let i = 0; i <= S; i++) {
    hw[i] = widthAt(blade, ds * i) / 2;
    for (const side of [1, -1] as const) {
      sectionAt(leaf, margins, i, ds * i, side, buf);
      for (let m = 0; m <= H; m++) {
        const k = i * row + H + side * m;
        x[k] = side * buf.x[m * stride];
        z[k] = buf.z[m * stride];
        cosine[k] = Math.cos(buf.a[m * stride]);
        sine[k] = side * Math.sin(buf.a[m * stride]);
      }
    }
  }
`, `export function measureStretch(leaf: Leaf, segments: readonly Segment[], sections: Sections): Stretch {
  const { stations: S, across: A } = leaf.sampling, { blade } = leaf, H = A / 2, ds = blade.length / S, row = A + 1, { x, z, cosine, sine, half: hw } = sections;
`);
  swap(`import { SECTION_STEPS, fillSection, halfSection, sectionAt, sideTerms, widthAt, type Lattice, type Margins } from`, `import { SECTION_STEPS, fillSection, halfSection, sideTerms, widthAt, type Lattice, type Margins, type Sections } from`);
  swap(`  for (const side of [1, -1] as const) {
    const cut = new`, `  for (const side of [1, -1] as const) {
    if (side < 0 && leaf.controls.curlLeft === leaf.controls.curlRight) { margins.openRight.set(margins.openLeft); break; }
    const cut = new`);
});
edit('blade.ts', () => {
  swap(`/**
 * The solved shape: the middle`, `/** Every section at the lattice's columns, row by row: place, direction across the blade, and half the width by station. */
export interface Sections {
  x: Float64Array;
  z: Float64Array;
  cosine: Float64Array;
  sine: Float64Array;
  half: Float64Array;
}

export function sectionsOf(leaf: Leaf, margins: Margins): Sections {
  const { stations: S, across: A } = leaf.sampling, { blade } = leaf, row = A + 1, H = A / 2, stride = SECTION_STEPS / H, n = (S + 1) * row, buf = halfSection();
  const out: Sections = { x: new Float64Array(n), z: new Float64Array(n), cosine: new Float64Array(n), sine: new Float64Array(n), half: new Float64Array(S + 1) };
  for (let i = 0; i <= S; i++) {
    const s = (blade.length * i) / S;
    out.half[i] = widthAt(blade, s) / 2;
    for (const side of [1, -1] as const) {
      sectionAt(leaf, margins, i, s, side, buf);
      for (let m = side > 0 ? 0 : 1; m <= H; m++) {
        const k = i * row + H + side * m, a = buf.a[m * stride];
        out.x[k] = side * buf.x[m * stride];
        out.z[k] = buf.z[m * stride];
        out.cosine[k] = Math.cos(a);
        out.sine[k] = side * Math.sin(a);
      }
    }
  }
  return out;
}

/**
 * The solved shape: the middle`);
  swap(`export function buildLattice(leaf: Leaf, frames: readonly Pose[], margins: Margins): Lattice {
  const { stations: S, across: A } = leaf.sampling, { blade } = leaf, row = A + 1, H = A / 2, stride = SECTION_STEPS / H, n = 3 * (S + 1) * row;`, `export function buildLattice(leaf: Leaf, frames: readonly Pose[], sections: Sections): Lattice {
  const { stations: S, across: A } = leaf.sampling, { blade } = leaf, row = A + 1, H = A / 2, n = 3 * (S + 1) * row;`);
  swap(`  const widths = new Float64Array(S + 1), buf = halfSection();
  for (let i = 0; i <= S; i++) {
    const s = (blade.length * i) / S, { P, B, N } = frames[i];
    widths[i] = widthAt(blade, s);
    for (const side of [1, -1] as const) {
      sectionAt(leaf, margins, i, s, side, buf);
      for (let m = side > 0 ? 0 : 1; m <= H; m++) {
        const k = 3 * (i * row + H + side * m), x = side * buf.x[m * stride], z = buf.z[m * stride], a = buf.a[m * stride], c = Math.cos(a), sn = side * Math.sin(a);
        for (let d = 0; d < 3; d++) {
          middle[k + d] = P[d] + x * B[d] + z * N[d];
          acrossway[k + d] = c * B[d] + sn * N[d];
        }
      }
    }
  }`, `  const widths = new Float64Array(S + 1);
  for (let i = 0; i <= S; i++) {
    const { P, B, N } = frames[i];
    widths[i] = 2 * sections.half[i];
    for (let j = 0; j <= A; j++) {
      const at = i * row + j, k = 3 * at, x = sections.x[at], z = sections.z[at], c = sections.cosine[at], sn = sections.sine[at];
      for (let d = 0; d < 3; d++) {
        middle[k + d] = P[d] + x * B[d] + z * N[d];
        acrossway[k + d] = c * B[d] + sn * N[d];
      }
    }
  }`);
});
edit('index.ts', () => {
  swap(`const lattice = buildLattice(leaf, frames, margins), faces`, `const sections = sectionsOf(leaf, margins), lattice = buildLattice(leaf, frames, sections), faces`);
  swap(`measureStretch(leaf, chain, margins)`, `measureStretch(leaf, chain, sections)`);
  swap(`import { buildLattice, facesOf }`, `import { buildLattice, facesOf, sectionsOf }`);
});
