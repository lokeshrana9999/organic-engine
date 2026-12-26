import { readFileSync, writeFileSync, cpSync, readdirSync } from 'node:fs';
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
  [`  // Flat triangles sag between the points of the lattice, so where those touch look in between too.
  let faceMin = Infinity, faceAt: Vec3 | null = null;
`, `  // Flat triangles sag between the points of the lattice, so where those touch look in between too. The
  // distances and normals at two corners tell how deep the middle of their edge sags. It is measured when
  // that is deeper than what was found so far, or near the tolerance, or when it may be something else.
  let faceMin = Infinity, faceAt: Vec3 | null = null;
  const sag = (a: number, b: number): number => ((faces[3 * a] - faces[3 * b]) * (normals[3 * a] - normals[3 * b]) + (faces[3 * a + 1] - faces[3 * b + 1]) * (normals[3 * a + 1] - normals[3 * b + 1]) + (faces[3 * a + 2] - faces[3 * b + 2]) * (normals[3 * a + 2] - normals[3 * b + 2])) / 8;
  const passes = (a: number, b: number, c: number): boolean => {
    // In the middle of a triangle the three edges' sags add up to 8/9 of their mean times three halves.
    const deep = c < 0 ? sag(a, b) : (4 * (sag(a, b) + sag(b, c) + sag(c, a))) / 9, room = c < 0 ? (perPoint[a] + perPoint[b]) / 2 : (perPoint[a] + perPoint[b] + perPoint[c]) / 3;
    const reach = 2 * near + Math.abs(faces[3 * a] - faces[3 * b]) + Math.abs(faces[3 * a + 1] - faces[3 * b + 1]) + Math.abs(faces[3 * a + 2] - faces[3 * b + 2]);
    return deep >= 0 && room - deep > faceMin - 1e-4 && room - 1.5 * deep > -0.75 * leaf.limits.penetration && Math.min(elsewhere[a], elsewhere[b]) > reach;
  };
`],
  [`(c < 0 || perPoint[c] < near))) return;
`, `(c < 0 || perPoint[c] < near)) || passes(a, b, c)) return;
`],
  [`  /** Least at a lattice point, and least in the middle of an edge or a triangle between points that touch. */`, `  /** Least at a lattice point, and least, to 1e-4 mm, in the middle of an edge or a triangle between points that touch. */`],
]);
// The solver as it was, runnable next to the new one.
const old = '../fix06-before/';
for (const f of readdirSync(old)) if (f.endsWith('.ts')) writeFileSync(old + f, readFileSync(old + f, 'utf8').replace(/'\.\.\/\.\.\//g, "'file:///E:/projects/personal/engine/src/"));
