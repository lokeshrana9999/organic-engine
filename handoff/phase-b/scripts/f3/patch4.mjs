import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/obstacle.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
swap(`body until the distance grows again, and halve that stretch.
   */`, `body until the distance grows again, and halve that stretch. A walk from a smooth stretch into a rough one is
   * 'gone': the rough one is searched by itself.
   */`);
swap(`j: number, start: number): boolean => {
    const closer`, `j: number, start: number): 'found' | 'gone' | 'lost' => {
    const closer`);
swap(`    if (descend(px, py, pz, ends[j] + step, false) && closer()) return true;
    let down`, `    if (descend(px, py, pz, ends[j] + step, false) && closer()) return 'found';
    const smooth = !roughAt(ends[j] + step);
    let down`);
swap(`    if (!Number.isFinite(slope)) return false;`, `    if (!Number.isFinite(slope)) return 'lost';`);
swap(`      if (visit(px, py, pz, up) * slope <= 0) break;
      if (i === WALK || up === down) return false;`, `      if (smooth && roughAt(up)) return 'gone';
      if (visit(px, py, pz, up) * slope <= 0) break;
      if (i === WALK || up === down) return 'lost';`);
swap(`    return closer();
  };`, `    return closer() ? 'found' : 'lost';
  };`);
swap(`  const landedRough = (): boolean => rough[Math.min(SEEDS - 1, Math.floor(place * SEEDS))] === 1;
`, ``);
swap(`  /**
   * Goes to the closest point of the ring at v`, `  const roughAt = (v: number): boolean => rough[Math.min(SEEDS - 1, Math.floor(v * SEEDS))] === 1;
  /**
   * Goes to the closest point of the ring at v`);
t = t.replaceAll('landedRough()', 'roughAt(place)');
swap(`      if (!descendFrom(px, py, pz, j, d)) { if (low < doubt) doubt = low; continue; }`, `      const end = descendFrom(px, py, pz, j, d);
      if (end === 'gone') { floor = Infinity; continue; }
      if (end === 'lost') { if (low < doubt) doubt = low; continue; }`);
swap(`    if (doubt < got || got > floor + SETTLED) return NaN;`, `    if (doubt < got || (got > floor + SETTLED && floor < Infinity)) return NaN;`);
writeFileSync(file, t);
