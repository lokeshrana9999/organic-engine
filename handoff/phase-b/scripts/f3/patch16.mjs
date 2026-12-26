import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/obstacle.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
swap(`halve that stretch. A walk from a smooth stretch into a rough one is
   * 'gone': the rough one is searched by itself.
   */`, `halve that stretch. A walk that leaves least..most, in v, is 'gone': what lies there is searched by itself.
   */`);
swap(`j: number, start: number): 'found' | 'gone' | 'lost' => {`, `j: number, start: number, least: number, most: number): 'found' | 'gone' | 'lost' => {`);
swap(`    if (descend(px, py, pz, ends[j] + step, false) && closer()) return 'found';
    const smooth = !roughAt(ends[j] + step);
`, `    // A step may also have thrown it to another ring altogether.
    if (descend(px, py, pz, ends[j] + step, false) && closer() && place >= least && place <= most) return 'found';
`);
swap(`      if (smooth && roughAt(up)) return 'gone';`, `      if (up < least || up > most) return 'gone';`);
swap(`    let floor = Infinity, got = Infinity, doubt = Infinity;
`, `    let floor = Infinity, got = Infinity, doubt = Infinity, gone = false;
    // A smooth stretch goes on into its smooth neighbours, a run of rough ones ends where it ends.
    const smooth = !rough[from], least = (smooth && from > 0 && !rough[from - 1] ? from - 1 : from) / SEEDS, most = (smooth && to + 1 < SEEDS && !rough[to + 1] ? to + 2 : to + 1) / SEEDS;
`);
swap(`descendFrom(px, py, pz, j, d);
      if (end === 'gone') { floor = Infinity; continue; }`, `descendFrom(px, py, pz, j, d, least, most);
      if (end === 'gone') { gone = true; continue; }`);
swap(`(got > floor + SETTLED && floor < Infinity)`, `(got > floor + SETTLED && floor < Infinity && !gone)`);
writeFileSync(file, t);
