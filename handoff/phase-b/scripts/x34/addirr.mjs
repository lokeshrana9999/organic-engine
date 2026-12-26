import { readFileSync, writeFileSync } from 'node:fs';
const f = 'E:/projects/personal/engine/test/check/irregular.test.ts';
let s = readFileSync(f, 'utf8');
if (s.includes('rolling ball')) throw new Error('already there');
s = s.trimEnd() + `

/** A branch of radius r standing on a ball of 3.5 mm, joined by the fillet a rolling ball of radius f leaves: exact, since all three share an axis. */
function filleted(r: number, f: number): Shape {
  const big = 3.5, cx = r + f, cz = Math.sqrt((big + f) ** 2 - cx ** 2), ball: Field = (p) => len(p) - big, twig = rod([0, 0, 0], [0, 0, cz + 3 * r], r);
  // Between the points where the rolling ball touches: beside the branch below its middle, and off the ball.
  const field: Field = (p) => {
    const x = Math.hypot(p[0], p[1]);
    return p[2] < cz && x < cx && x * cz < p[2] * cx * 1 && Math.hypot(x - cx, p[2] - cz) < 2 * f ? Math.max(f - Math.hypot(x - cx, p[2] - cz), -f) : Math.min(ball(p), twig(p));
  };
  const top = cz + 4 * r + 0.7;
  return { field, lo: [-4.2, -4.2, -4.2], hi: [4.2, 4.2, top], split: (p) => twig(p) - ball(p), radius: r, band: 0.4 * f };
}

test('the fillet of a rolling ball, 0.3 to 1 radius wide, is never called creased; with a crease in it, it never passes', () => {
  const r = 1.6;
  let smooth = 0;
  for (const [share, edges] of [[0.3, [0.5, 0.35]], [0.45, [0.5, 0.35, 0.25]], [0.65, [0.5, 0.35, 0.25, 0.17]], [1, [0.5, 0.35, 0.25, 0.17, 0.12]]] as const) {
    for (const edge of edges) for (const exact of [false, true]) {
      const shape = filleted(r, share * r), what = \`\${share} radii, edge \${edge} of it, \${exact ? 'cut along the seam' : 'as it comes'}\`;
      const plain = check(cut(shape, edge * share * r, 10, 0, exact));
      assert.ok(!codes(plain, 'join').includes('join-crease'), \`\${what}: \${show(plain)}\`);
      if (plain.valid) smooth++;
      const kinked = check(cut(shape, edge * share * r, 10, 12, exact));
      assert.ok(['fail', 'unresolved'].includes(item(kinked, 'join').outcome), \`\${what}, 12 degrees: \${show(kinked)}\`);
    }
  }
  assert.ok(smooth >= 1, 'even the finest mesh is not certified');
});
`;
writeFileSync(f, s);
