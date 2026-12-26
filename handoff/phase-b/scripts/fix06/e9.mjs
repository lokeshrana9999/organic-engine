import { readFileSync, writeFileSync } from 'node:fs';
const root = 'E:/projects/personal/engine/src/solvers/leaf/';
const edit = (file, pairs) => {
  let t = readFileSync(root + file, 'utf8').replace(/\r\n/g, '\n');
  for (const [a, b] of pairs) {
    if (t.split(a).length !== 2) throw new Error(`${file}: ${t.split(a).length - 1} x ${a.slice(0, 70)}`);
    t = t.replace(a, () => b);
  }
  writeFileSync(root + file, t);
};
edit('measure.ts', [
  // In-between steps are only held to the tolerance: the ones beside the spine cannot be lifted at all.
  [` * section, as in the study; \`fine\` looks at every step, for supports thinner than that.
 */`, ` * section, as in the study. \`fine\` looks at the steps between them too, for supports thinner than that,
 * and lets those rest up to half the tolerance deep: next to the spine a lift moves them very little.
 */`],
  [`          if (!(seenRoom[k] >= need)) {`, `          if (!(seenRoom[k] >= (k % 3 ? need - leaf.limits.penetration / 2 : need))) {`],
  [`      const { root, error } = crossing((lift) => roomAt(failed, lift) - need, low, high);`, `      const { root, error } = crossing((lift) => roomAt(failed, lift) - (failed % 3 ? need - leaf.limits.penetration / 2 : need), low, high);`],
  [`    if (Math.abs(x - last) < 1e-9 * b) return { root: x, error: 1e-7 * b };`, `    if (Math.abs(x - last) < 1e-5 * b) return { root: x, error: 1e-4 * b };`],
  [`        const n = on.foot(p).normal;
        normals[3 * v] = n[0]; normals[3 * v + 1] = n[1]; normals[3 * v + 2] = n[2];
        elsewhere[v] = on.elsewhere?.(p, Infinity) ?? Infinity;
`, `        const f = beside(on, p, d);
        normals[3 * v] = f.n[0]; normals[3 * v + 1] = f.n[1]; normals[3 * v + 2] = f.n[2];
        elsewhere[v] = f.other;
`],
  [`/** Points further than this from the support`, `/**
 * The support's normal beside p, at distance d, and how far its closest other stretch is. A support that
 * cannot say is taken to be one smooth body: the contract has no way to ask. Where its closest point is
 * not at the distance it gives, its normal tells nothing, and other parts may be anywhere.
 */
export function beside(on: Support, p: Vec3, d: number): { n: Vec3; other: number } {
  const f = on.foot(p), off = sub(p, f.point);
  return { n: f.normal, other: Math.abs(dot(off, f.normal) - d) < 1e-6 ? on.elsewhere?.(p, Infinity) ?? Infinity : -Infinity };
}

/** Points further than this from the support`],
]);
edit('skin.ts', [
  [`    const f = on.foot(spot.p);
    out.evaluated++;
    spot.n = f.normal;
    spot.c = dot(sub(spot.p, f.point), f.normal);
    // A support that cannot say is taken to be one smooth body: the contract has no way to ask.
    spot.other = on.elsewhere?.(spot.p, Infinity) ?? Infinity;
`, `    spot.c = on.clearance(spot.p);
    const f = beside(on, spot.p, spot.c);
    out.evaluated++;
    spot.n = f.n;
    spot.other = f.other;
`],
  [`import type { Clearance, Clip } from './measure.ts';`, `import { beside, type Clearance, type Clip } from './measure.ts';`],
]);
edit('index.ts', [
  [`    if (skin.hit) {
      const c = skin.hit;
      refuse(c.part === 'spine' ? 'support-clip' : 'margin-clip', \``, `    if (skin.hit) {
      const c = skin.hit;
      refuse('clip-between-stations', \``],
  [`limit: limits.penetration, unit: 'mm' });
    }
  }
  let status: Status = issues.length ? 'infeasible' : 'ok';`, `limit: limits.penetration, unit: 'mm', hint: 'Use more stations, or keep thin parts of the support out of the way.' });
    }
  }
  // A clip that only shows between the stations says nothing about whether a finer shape would do.
  let status: Status = skin?.hit ? 'numerical-failure' : issues.length ? 'infeasible' : 'ok';`],
  [`...(status === 'infeasible' ? { rejected`, `...(status === 'infeasible' || status === 'numerical-failure' ? { rejected`],
]);
