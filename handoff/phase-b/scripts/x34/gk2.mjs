import { readFileSync, writeFileSync } from 'node:fs';
const f = 'E:/projects/personal/engine/test/library/gasket.ts';
let s = readFileSync(f, 'utf8');
for (const [a, b] of [
 [` * solid every material that may touch something is a part of its own, and the rest is one more.
 *
 * The contract has no word for a hinge, where two neighbouring faces may be folded flat onto each other. Allowing
 * the contact of two parts allows that too, so where they share an edge it is only passed on for a declared hinge.
 */`, ` * solid the materials of a side that may touch something are one part and the rest is another. The contract has
 * no word for a hinge, where two neighbouring faces may be folded flat onto each other, so that is not passed on.
 */`],
 ['b: number; hinge?: boolean }[];', 'b: number }[];'],
 ['material = allowed.has(ids[t]) ? ids[t] : -1;', 'may = allowed.has(ids[t]);'],
 ['materials[i] === material);', 'touch[i] === may);'],
 ['materials: number[] = [];\n  const tri', 'touch: boolean[] = [];\n  const tri'],
 ["${own ?? 'foreign'}.${body}.${material < 0 ? 'rest' : material}", "${own ?? 'foreign'}.${body}.${may ? 'touch' : 'rest'}"],
 ['materials.push(material);', 'touch.push(may);'],
]) { if (s.split(a).length !== 2) throw new Error(a.slice(0, 90)); s = s.replace(a, () => b); }
const i = s.indexOf('  const edges = new Map<string, number>()'), j = s.indexOf('  return { mesh, contacts');
s = s.slice(0, i) + '  const contacts = names.flatMap((a, i) => names.flatMap((b, j) => (i < j && touch[i] && touch[j] && sides[i] !== sides[j] ? [{ a, b }] : [])));\n' + s.slice(j);
writeFileSync(f, s);
