import { readFileSync, writeFileSync } from 'node:fs';
const f = 'E:/projects/personal/engine/research/07-experiment-checker.md'; let s = readFileSync(f, 'utf8');
const i = s.indexOf('## Test runs');
for (const [a, b] of [
 ['| 1 of 1500 (seed 310) |', '| 2 of 1500 (seeds 310, 1299) |'],
 ['Seed 310 has a 10 degree crease on a twisted 36-sided ring; the largest reading there is 4.13 degrees, because the drawn facets along the ring turn less than the mark. I did not prove more than that.', 'Those two are creases of 10 and 14.2 degrees by construction, on twisted rings. The mesh does not show them: the triangles on both sides of the ring meet at 2.2 degrees all the way round (`ring.ts` in the scratchpad, computed without the checker). The checker judges the mesh, so it is right to pass them.'],
 ['| accepted | 0 accepted |', '| 14 accepted | 0 |'],
 ['| more than without the pad | 3 accepted, the same 3 as without:', '| 24 accepted, 3 without the pad | 3 accepted, the same 3 as without:'],
 ['| Smooth, same meshes: after | 1 | 236 | 69 |', '| Smooth, same meshes: after | 0 | 237 | 69 |'],
]) { if (s.split(a).length !== 2) throw new Error(a.slice(0, 60)); s = s.replace(a, () => b); }
s = s.slice(0, s.indexOf('## Test runs')) + `## Test runs

Commit 879e8260 with uncommitted changes; the last edit of \`src/check\` is before the last full run.

| Command | Exit | Run | Failed |
|---|---|---|---|
| \`node --test "test/check/*.test.ts" "test/library/*.test.ts"\`, before any change | 0 | 399 | 0 |
| the same, final | not recorded (output piped); the runner reports 0 failed | 453 | 0 |
| \`npm run -s typecheck\`, final | 0 | | |
| \`node test/library/timing.ts\` | not recorded | | |
| \`node test/library/sweep.ts <folder> i/14\`, 14 shards | not recorded | 785 requests | |

The final full run took 517 s. \`fourth-review.test.ts\` and \`irregular.test.ts\` take most of it.
`;
writeFileSync(f, s);
