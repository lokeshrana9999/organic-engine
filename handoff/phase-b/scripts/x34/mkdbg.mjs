// Copy of the current checker with a trace in the join item, for looking at single edges.
import { cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
const S = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/', E = 'E:/projects/personal/engine/';
rmSync(S + 'dbg/src', { recursive: true, force: true });
cpSync(E + 'src/check', S + 'dbg/src/check', { recursive: true }); cpSync(E + 'src/contract', S + 'dbg/src/contract', { recursive: true });
cpSync(E + 'vendor/study/gasket', S + 'dbg/vendor/study/gasket', { recursive: true }); cpSync(E + 'package.json', S + 'dbg/package.json');
const f = S + 'dbg/src/check/join.ts'; let t = readFileSync(f, 'utf8');
const put = (a, b) => { if (t.split(a).length !== 2) throw new Error(a); t = t.replace(a, () => b); };
put(`    const added = (edge: SeamEdge, crease: Crease): Crease | undefined => {`, `    const added = (edge: SeamEdge, crease: Crease): Crease | undefined => { const r = added0(edge, crease); (globalThis as any).trace?.({ m, edge, crease, out: r, runs: slant(edge).toFixed(2), fold: foldAngle(m, edge), claims: [claims(edge.from), claims(edge.to)], blended: [blended(m, edge.from), blended(m, edge.to)], lines: () => furtherOut(m, edge, claims, OUT * allowed(edge), leaves).map((x) => ({ x, fold: foldAngle(m, x) })) }); return r; };
    const added0 = (edge: SeamEdge, crease: Crease): Crease | undefined => {`);
writeFileSync(f, t);
