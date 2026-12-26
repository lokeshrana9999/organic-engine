import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'E:/projects/personal/engine/src/solvers/bud/';
function edit(name, pairs) {
  let t = readFileSync(dir + name, 'utf8');
  for (const [a, b] of pairs) { if (t.split(a).length !== 2) throw new Error(`${name}: ${t.split(a).length - 1} times: ${a.slice(0, 60)}`); t = t.replace(a, () => b); }
  writeFileSync(dir + name, t);
}
edit('fit.ts', [
  ['    if (!enabled) continue;\n', '    const inner = rings.slice(r + 1);\n    if (!enabled) { if (rg.skins) gapDemand(rg, inner, true); continue; }\n'],
  ['    const inner = rings.slice(r + 1);\n    let done = false', '    let done = false'],
]);
edit('solve.ts', [
  ["  /** 'ok' means the solver found nothing wrong on its own coarse mesh, without relief. It is no verdict. */",
   "  /**\n   * 'ok' means the solver found nothing wrong: no crossing on its own coarse mesh, and with relief no gap\n   * on its samples more than 0.01 mm short of the clearance. It is no verdict.\n   */"],
  ['  if (crossings.length) {\n    const w', `  for (const rg of rings) {
    const t = rg.tight;
    if (!(t.amount > 0) || (issues.some((i) => i.code === 'relief-at-root') && isFixed(t))) continue;
    fail(!request.fit.enabled || isFixed(t) ? 'infeasible' : 'numerical-failure', {
      code: 'gap-too-small', parts: [t.inner!, t.outer!], at: point(t.ring!, t.at!), observed: t.observed, limit: t.expected, unit: 'mm',
      message: \`With their relief, \${t.inner} and \${t.outer} are \${t.observed!.toFixed(3)} mm apart at \${Math.round(100 * t.s!)}% of the length, where \${t.expected} mm is asked for.\${t.observed! < 0 ? ' Below 0 they overlap.' : ''}\`,
      hint: request.fit.enabled ? 'Lower the relief there, or move it away from where the petals are packed.' : 'Turn the contact fit on.',
    });
  }
  if (crossings.length) {
    const w`],
  ['/** True when both petals of a crossing are at', `/** True when the smallest gap is next to the attachment, where nothing may move. */
const isFixed = (d: Demand): boolean => (d.ring!.sig[Math.floor(d.at! / d.ring!.NC)] - d.ring!.a) / (0.13 * d.ring!.maxL) < 0.3;

/** True when both petals of a crossing are at`],
]);
