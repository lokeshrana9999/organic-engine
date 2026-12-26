import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/test/solvers/leaf/obstacle.test.ts';
let t = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const a = '  const p: Vec3 = [6, 0, 20], d = on.clearance(p), other = on.elsewhere(p, Infinity);\n  assert.ok(Math.abs(d - 2) < 0.5 && other > 15 && other < 21, `${d} ${other}`);\n';
if (t.split(a).length !== 2) throw new Error('not found');
t = t.replace(a, () => `  /** Distance from p to the arm that lies in this range of v, by looking everywhere on it. */
  const arm = (p: Vec3, from: number): number => {
    let least = Infinity;
    for (let i = 0; i <= 1500; i++) for (let j = 0; j < 180; j++) least = Math.min(least, len(sub(p, hook.evaluate('side', j / 180, from + (0.4 * i) / 1500).point)));
    return least;
  };
  const p: Vec3 = [6, 0, 20], d = on.clearance(p), other = on.elsewhere(p, Infinity);
  assert.ok(Math.abs(d - arm(p, 0)) < 0.01, \`\${d}\`);
  assert.ok(Math.abs(other - arm(p, 0.6)) < 0.01, \`\${other}\`);
`);
writeFileSync(file, t);
