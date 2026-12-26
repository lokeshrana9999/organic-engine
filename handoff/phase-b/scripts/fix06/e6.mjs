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
  [`      const clears = (lift: number): boolean => {
        fillSection(half, cup, curl, lift, buf);
        for (let k = step; k <= SECTION_STEPS; k += step) {
          const x`, `      let failed = step;
      const clears = (lift: number): boolean => {
        fillSection(half, cup, curl, lift, buf);
        // The step that failed last is the likeliest to fail again, so it comes first.
        for (let n = 0, k = failed; n <= SECTION_STEPS / step; n++, k = n * step) {
          if (n && k === failed) continue;
          const x`],
  [`if (!(seenRoom[k] >= need)) return false;`, `if (!(seenRoom[k] >= need)) { failed = k; return false; }`],
  [`    for (let g = 0; g < 2; g++) for (let j = 0, last = -1; j <= A; j++) {
      const v = g * sheet + i * row + j;
`, `    for (const g of leaf.route.face === 'back' ? [1, 0] : [0, 1]) for (let j = 0, last = -1; j <= A; j++) {
      const v = g * sheet + i * row + j, twin = v < sheet ? v + sheet : v - sheet;
      if (j !== A / 2 && perPoint[twin] >= -near && elsewhere[twin] > 2 * blade.thickness) {
        // The other face rests here and this one lies straight above it: the plane it rests on tells the distance.
        const above = perPoint[twin] + (faces[3 * v] - faces[3 * twin]) * normals[3 * twin] + (faces[3 * v + 1] - faces[3 * twin + 1]) * normals[3 * twin + 1] + (faces[3 * v + 2] - faces[3 * twin + 2]) * normals[3 * twin + 2];
        if (above > near && above > 0.8 * blade.thickness) { atLeast[v] = 0.9 * above; continue; }
      }
`],
  [`      if (d < near) {
        // Asked`, `      if (d < CLOSE) {
        // Asked`],
]);
edit('skin.ts', [
  [`      const twin = v < sheet ? v + sheet : v - sheet;
      let w = v;
      if (Number.isNaN(normals[3 * v])) {
        if (Number.isNaN(normals[3 * twin])) { ask(v); if (atLeast[v] > reach) continue; } else w = twin;
      }
`, `      const w = witness(v);
      if (atLeast[v] > reach) continue;
`],
  [`elsewhere[w] >= reach + (w === v ? 0 : 2 * half))) return false;`, `elsewhere[w] >= reach + (w === v ? 0 : far(v, w)))) return false;`],
  [`        const q = k[j], back = q < sheet ? q + sheet : q - sheet;
        if (Number.isNaN(perPoint[q]) && Number.isNaN(perPoint[back])) ask(q);
        const known = Number.isNaN(perPoint[q]) ? back : q;
        concave`, `        const known = witness(k[j]);
        concave`],
  [`  const k = new Int32Array(4), m`, `  /** A place whose closest point on the support is known: v itself, or the same place on the other face. */
  const witness = (v: number): number => {
    if (!Number.isNaN(normals[3 * v])) return v;
    const twin = v < sheet ? v + sheet : v - sheet;
    if (!Number.isNaN(normals[3 * twin])) return twin;
    ask(v);
    return v;
  };
  const k = new Int32Array(4), m`],
]);
