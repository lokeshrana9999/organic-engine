// Regular grids on the simplest exact fillet: a round branch (radius 2.2) standing square on a wide round pad, joined by a
// quarter circle of radius f. The profile is line, arc, line: tangent throughout by construction. Points are spaced
// evenly along the profile at `step`, with a shift, so the ends of the arc fall anywhere inside a step.
const R = 'file:///E:/projects/personal/engine/';
const { check } = await import('file:///C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/x34/dbg/src/check/index.ts');
const { subject, turned } = await import(R + 'test/check/shapes.ts');
const r = 2.2, tally: Record<string, number[]> = {}; let shown = 0;
for (const share of [.3]) for (const n of [1, 3]) for (const sides of [16, 32]) for (const shift of [0, .25, .5, .75]) {
  const f = share * r, arc = f * Math.PI / 2, step = arc / n;
  // s = 0 in the middle of the arc; up the branch for s > 0.
  const at = (s: number): [number, number] => {
    if (s > arc / 2) return [r, f + (s - arc / 2)];
    if (s < -arc / 2) return [r + f + (-s - arc / 2), 0];
    const a = Math.PI / 4 + (s / arc) * Math.PI / 2; // 0 at the pad, 90 degrees at the branch
    return [r + f - f * Math.sin(a), f - f * Math.cos(a)];
  };
  const k = Math.ceil((arc / 2 + r) / step) + 1, row = (j: number) => at((j + shift) * step), low: [number, number][] = [], high: [number, number][] = [];
  for (let j = -k; j <= 0; j++) low.push(row(j)); for (let j = 0; j <= k; j++) high.push(row(j));
  const edge0 = low[0], blend = (p: any) => { const q = Math.hypot(p[0], p[1]); return p[2] > 1e-9 && q > r + 1e-9 && q < r + f; };
  // The pad goes on, rounded under by a flat bottom 3 mm down.
  low.unshift([edge0[0] + 1, -3], [edge0[0] + 1, -1.5]);
  const a = { ...turned('pad', low, sides, true, false), blend }, b = { ...turned('branch', high, sides, false, true), blend };
  const s = subject([a, b], { fused: [['pad', 'branch']], joins: [{ a: 'pad', b: 'branch', radius: Math.min(r, low.at(-1)![0]) }] });
  (globalThis as any).reset(n, sides, shift); const c = check(s), it = c.items.find((x: any) => x.name === 'join'), crease = it.issues.find((x: any) => x.code === 'join-crease'), other = c.items.filter((x: any) => x.outcome === 'fail' && x.name !== 'join').length + it.issues.filter((x: any) => x.code === 'blend-too-wide' || x.code === 'bad-declaration').length;
  const x = (tally[`f/r ${share} steps on the arc ${String(n).padStart(2)}, ${90 / n} deg each`] ??= [0, 0, 0, 0]);
  x[crease ? 0 : it.outcome === 'unresolved' ? 1 : c.valid ? 2 : 3]++;
  if ((crease && n >= 4 && shown++ < 12) || other) console.log(`f/r ${share} n ${n} sides ${sides} shift ${shift}`, JSON.stringify(c.items.flatMap((y: any) => y.issues.map((z: any) => [y.name, z.code, +z.observed?.toFixed(2), z.at?.map((q: number) => +q.toFixed(2))]))));
}
console.log('crease / open / valid / other'); for (const [k, v] of Object.entries(tally)) console.log(k, v.join(' '));
