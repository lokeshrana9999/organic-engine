import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 ["function widest(normals: readonly Vec3[]): number {\n  let most = 0;\n  for (let i = 0; i < normals.length; i++) for (let j = 0; j < i; j++) most = Math.max(most, angleOf(normals[i], normals[j]));\n  return most;\n}",
  "/** Largest angle between two of these unit vectors, in radians. */\nfunction widest(normals: readonly Vec3[]): number {\n  let least = 2, a = 0, b = 0;\n  for (let i = 0; i < normals.length; i++) {\n    const [x, y, z] = normals[i];\n    for (let j = 0; j < i; j++) {\n      const n = normals[j], cos = x * n[0] + y * n[1] + z * n[2];\n      if (cos < least) [least, a, b] = [cos, i, j];\n    }\n  }\n  return least > 1 ? 0 : angleOf(normals[a], normals[b]);\n}"],
])();
