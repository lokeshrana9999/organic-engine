// Table rows for the research note, from the final runs.
import { readFileSync } from 'node:fs';
const read = (n) => readFileSync(`final/${n}.txt`, 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
const bare = new Map(read('bare').map((r) => [r.opening, r]));
for (const m of [0, 1, 2].flatMap((k) => read('mark' + k)).sort((a, b) => a.opening - b.opening)) {
  const b = bare.get(m.opening), g = (x, y) => (100 * (x / y - 1)).toFixed(2) + '%';
  console.log(`| ${m.opening} | ${m.solver} | ${m.valid} | ${m.selfCrossing.crossingPairs} | ${m.touching} | ${m.receptacle} | ${m.gap} (${b.gap}) | ${b.radius} | ${m.radius} | ${g(m.radius, b.radius)} | ${m.radiusWithRelief} | ${g(m.radiusWithRelief, b.radiusWithRelief)} | ${m.passes} | ${m.ms.solve} (${b.ms.solve}) |`);
}
