import { readFileSync, writeFileSync } from 'node:fs';
const f = 'E:/projects/personal/engine/test/library/gasket.ts';
let s = readFileSync(f, 'utf8');
for (const [a, b] of [
 ['  allowedPairs: { a: number; b: number }[];', '  allowedPairs: { a: number; b: number; hinge?: boolean }[];'],
 [` * A snapshot as the checker takes it. Each connected solid is split into the faces that may touch another
 * side ('touch') and the rest, since an allowance in the contract holds for whole parts.
 */`, ` * A snapshot as the checker takes it. An allowance in the contract holds for whole parts, so in each connected
 * solid every material that may touch something is a part of its own, and the rest is one more.
 *
 * The contract has no word for a hinge, where two neighbouring faces may be folded flat onto each other. Allowing
 * the contact of two parts allows that too, so where they share an edge it is only passed on for a declared hinge.
 */`],
 ['const names: string[] = [], bodies: number[] = [], sides: (string | null)[] = [], touch: boolean[] = [];', 'const names: string[] = [], bodies: number[] = [], sides: (string | null)[] = [], materials: number[] = [];'],
 ['own = side.get(ids[t]) ?? null, may = allowed.has(ids[t]);', 'own = side.get(ids[t]) ?? null, material = allowed.has(ids[t]) ? ids[t] : -1;'],
 ['touch[i] === may);', 'materials[i] === material);'],
 ["part = names.push(`${own ?? 'foreign'}${new Set(bodies).size}${may ? '.touch' : '.rest'}`) - 1;\n      bodies.push(body); sides.push(own); touch.push(may);", "part = names.push(`${own ?? 'foreign'}.${body}.${material < 0 ? 'rest' : material}`) - 1;\n      bodies.push(body); sides.push(own); materials.push(material);"],
 ["  const contacts = names.flatMap((a, i) => names.flatMap((b, j) => (i < j && touch[i] && touch[j] && sides[i] !== sides[j] ? [{ a, b }] : [])));", `  const edges = new Map<string, number>(), neighbours = new Set<string>();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const x = I[3 * t + k], y = I[3 * t + ((k + 1) % 3)], other = edges.get(\`\${y},\${x}\`);
    edges.set(\`\${x},\${y}\`, trianglePart[t]);
    if (other !== undefined) neighbours.add(\`\${other},\${trianglePart[t]}\`).add(\`\${trianglePart[t]},\${other}\`);
  }
  const contacts = names.flatMap((a, i) => names.flatMap((b, j) => {
    const pair = s.allowedPairs.find((p) => p.a === materials[i] && p.b === materials[j]);
    return pair && (pair.hinge || !neighbours.has(\`\${i},\${j}\`)) ? [{ a, b }] : [];
  }));`],
 ["interval?: { motion: { type: string; deviation?: number }; frames", "interval?: { frames"],
 ["  const { frames, motion } = f.interval as NonNullable<Fixture['interval']>;\n  const strays = motion.type === 'linear' ? 0 : motion.deviation === undefined ? Infinity : motion.deviation * MM;\n", "  // Between two frames everything moves straight, that is part of the contract. A motion that does not, or may not, cannot be put to it.\n  const { frames } = f.interval as NonNullable<Fixture['interval']>;\n"],
 [", strays ? { strays } : {}).item;", ").item;"],
 [" * the study's own; here they are only put into the terms of the contract. What counts as keeping a verdict\n// was", " * the study's own"],
].slice(0, -1)) { if (s.split(a).length !== 2) throw new Error(a.slice(0, 90)); s = s.replace(a, () => b); }
writeFileSync(f, s);
