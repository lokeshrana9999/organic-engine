import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
const f = new URL('./lib.ts', import.meta.url); let s = readFileSync(f, 'utf8');
// the same address reading on the parts before they were joined, as the baseline
const a = s.indexOf('  const share: any = {}; let lost'), b = s.indexOf('  R.addressShare = share;');
let body = s.slice(a, b);
s = s.slice(0, a) + '  const base: any = {}; let lost: V | undefined;\n  const share: any = shares(mesh, [0, 1], G, T, ok, (c) => { lost ??= c; });\n  if (inputs) for (const side of [0, 1]) { const im = inputs[side], IT: [V, V, V][] = [], IG = new Grid(cell); for (let t = 0; t < im.indices.length / 3; t++) { IT.push(tri(im, t)); IG.put(t, IT[t]); } base[carriers[side].part] = shares(im, side ? [-1, 0] : [0, -1], IG, IT, new Uint8Array(im.pointId.length).fill(1), () => {})[carriers[side].part]; }\n  R.addressShareBeforeJoin = base;\n' + s.slice(b);
body = body.replace('  const share: any = {}; let lost: V | undefined;\n', '').replace('for (const side of [0, 1]) {', 'for (const side of [0, 1]) { if (which[side] < 0) continue;').replace('const pi = side;', 'const pi = which[side];').replace('else lost ??= c;', 'else miss(c);');
s = s.replace('  // ---- addresses by area of the exact part\n', `  // ---- addresses by area of the exact part
  const shares = (mesh: any, which: number[], G: Grid, T: [V, V, V][], ok: Uint8Array, miss: (c: V) => void): any => { const share: any = {};
${body}  return share; };
`);
s = s.replace('radius: number, fineEdge: number) {', 'radius: number, fineEdge: number, inputs?: any[]) {');
writeFileSync(f, s);
const o = new URL('./one.ts', import.meta.url); let t = readFileSync(o, 'utf8');
t = t.replace('c.e / 1.5)));', 'c.e / 1.5)), [inp.a.mesh, inp.b.mesh]);').replace("await import(E + 'src/join/index.ts')", "await import(process.env.JOIN ?? E + 'src/join/index.ts')");
writeFileSync(o, t);
// copies of the join with finer facets on the strip, everything else as it is: a crease keeps its angle, a rounding does not
for (const k of [2, 4]) {
  const to = new URL(`./fine${k}/`, import.meta.url); mkdirSync(to, { recursive: true });
  for (const n of readdirSync('E:/projects/personal/engine/src/join')) {
    let c = readFileSync('E:/projects/personal/engine/src/join/' + n, 'utf8').replaceAll("'../", "'file:///E:/projects/personal/engine/src/").replace("'manifold-3d'", "'file:///E:/projects/personal/engine/node_modules/manifold-3d/manifold.js'");
    if (n === 'blend.ts') { const d = c; c = c.replace('COLUMN_TURN = (12 * Math.PI)', `COLUMN_TURN = (${12 / k} * Math.PI)`).replace('ROW_TURN = (7 * Math.PI)', `ROW_TURN = (${7 / k} * Math.PI)`).replace('ROUNDS = 4', 'ROUNDS = 7'); if (d === c) throw 1; }
    writeFileSync(new URL(n, to), c);
  }
}
