import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/obstacle.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
swap(`    // The surface is at least \`score - slack\` from p along a stretch, and somewhere at most \`most\`.
    let most = Infinity;`, `    // The surface is at least \`score - slack\` from p along a stretch. Beside the seed whose middle is closest
    // to p it is at most \`most\` away. Other seeds say nothing about that: next to a sudden step in the radius,
    // p may lie closer to the axis than the thick part is wide and still be outside.
    let most = Infinity, closest = Infinity;`);
swap(`      // Level with a narrow ring says nothing about the surface beside it.
      if (!rough[i] && d - seed[k + 4] < most) most = d - seed[k + 4];`, `      if (d < closest) { closest = d; most = rough[i] ? Infinity : d - seed[k + 4]; }`);
swap(`    distance = Infinity;
    let inside = false, doubt = Infinity;
    let sx = NaN, sy = NaN, sz = NaN, sn = NaN, tn = NaN, un = NaN, sf = NaN, sv = NaN;
    const keep = (d: number): void => {
      const within = (px - X) * nx + (py - Y) * ny + (pz - Z) * nz < 0;
      // Inside one stretch is inside the body, however close the outside of another one is.
      if (within === inside ? d >= distance : inside) return;
      inside = within;
      distance = d; sx = X; sy = Y; sz = Z; sn = nx; tn = ny; un = nz; sf = phi; sv = place;
    };
`, `    distance = Infinity;
    inside = false;
    sx = sy = sz = sn = tn = un = sf = sv = NaN;
    let doubt = Infinity;
`);
t = t.replaceAll('keep(d);', 'keep(px, py, pz, d);');
swap(`keep(Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2));`, `keep(px, py, pz, Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2));`);
swap(`  /** Closest point to p. Leaves NaN`, `  // The best of the searches so far.
  let inside = false, sx = NaN, sy = NaN, sz = NaN, sn = NaN, tn = NaN, un = NaN, sf = NaN, sv = NaN;
  const keep = (px: number, py: number, pz: number, d: number): void => {
    const within = (px - X) * nx + (py - Y) * ny + (pz - Z) * nz < 0;
    // Inside one stretch is inside the body, however close the outside of another one is.
    if (within === inside ? d >= distance : inside) return;
    inside = within;
    distance = d; sx = X; sy = Y; sz = Z; sn = nx; tn = ny; un = nz; sf = phi; sv = place;
  };
  /** Closest point to p. Leaves NaN`);
writeFileSync(file, t);
const g = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/f3/truth.ts';
t = readFileSync(g, 'utf8');
swap(`'oval', 'smooth'][seed % 6]`, `'oval', 'smooth', 'step'][seed % 7]`);
swap(`  rad.push([1, R * b(0.7, 1.1)]);`, `  if (kind === 'step') { const w = b(1, 12), z = b(0.2, 0.8) * L, q = R * b(0.2, 0.7); P(z - w / 2, R); P(z + w / 2, q); rad.push([1, q]); } else rad.push([1, R * b(0.7, 1.1)]);`);
writeFileSync(g, t);
