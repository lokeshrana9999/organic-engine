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
edit('skin.ts', [
  [`      k[0] = o + a + 1; k[1] = o + a; k[2] = o + b + 1; k[3] = o + b;
`, `      k[0] = o + a + 1; k[1] = o + a; k[2] = o + b + 1; k[3] = o + b;
      if (atLeast[k[0]] > most && atLeast[k[1]] > most && atLeast[k[2]] > most && atLeast[k[3]] > most) continue;
`],
  [`    const v0 = i / S, v1 = (i + 1) / S, a = i * row, b = a + row;
    for (let g`, `    const v0 = i / S, v1 = (i + 1) / S, a = i * row, b = a + row;
    // Half a cell is at most half a column and half a station along the skin. The rest is for stretch and thickness.
    const most = 0.9 * (Math.max(widths[i], widths[i + 1]) / A + ds);
    for (let g`],
]);
