# Test kit

What later tests share: fixed cases, faults planted from outside, sweeps, and one way to write down a run (issue #48).

| File | What it holds |
|---|---|
| `fixture.ts` | `fixture({ name, sizes, seed, make, expect, budgets? })` fixes a case. Budgets that aren't given are 1% of length, 3% of volume and 90% of the thickness. `runFixture` says `pass`, `fail`, `unresolved` or `refused`. A case that is expected to pass and doesn't is a failed ability: it is printed and recorded, never skipped |
| `damage.ts` | `turnTriangle`, `flattenTriangle`, `deleteTriangle`, `partEdge`, `liftPatch`, `pushPatch`, `thinWall`, `pinhole`, `slit`. Each takes a finished mesh and gives a damaged copy, the place, and what it changed, measured by itself. It throws when that didn't change. `triangleAt` and `pointAt` find where to begin |
| `outcome.ts` | `expectFault(subject, { item, code, near })` demands the item, the reason and a triangle at the place. `expectNotYetFound(subject, issue)` holds a fault that today's checker lets through, and fails once it is found |
| `sweep.ts` | `sweep({ settings, densities, ask })` builds each setting at three densities on at most 4 cores. `table` prints it, `poses` gives the moments of a movement |
| `record.ts` | `node test/kit/record.ts --to FILE -- npm test` writes the run as one line of JSON |
| `failing/` | Recipes that go wrong today, cut down. `failing.test.ts` notices when one changes. The folder is missing while there are none: the nine of the first trial are met and now in `test/engine/right-answers.test.ts` |

`src/check/version.ts` names the checker by a hash of its code and marks.

## an example

A pipe is sound. The same pipe with a triangle missing has to be refused, for that reason and at that place. The test is the first one in `kit.test.ts`:

```ts
const ran = runFixture(fixture({ name: 'open pipe', seed: 1, sizes: { length: 40, radius: 8, wall: 1.5 }, make: () => ({ recipe: pipe(8, 1.5) }), expect: { outcome: 'pass' } }));
const subject = ran.subject!, d = deleteTriangle(subject.mesh, triangleAt(subject.mesh, 'pipe', [8, 0, 20]));
expectFault(withDamage(subject, d), { item: 'topology', code: 'open-edge', near: { at: d.at, within: 5 }, before: subject });
```

`withDamage` leaves out the exact surface of a recipe. Moved vertices stray from their addresses, and `address` would fail beside the check that is meant.

`before` makes sure that the fault wasn't there already.

`damage.ts` imports only the types of the contract and `test/support.ts`. Keep it that way: a guard in `test/check/imports.test.ts` checks it.

The times in a sweep: `solve` is the laying out of the parts, where the solvers run. `build` does that again and makes the mesh, so it isn't what remains. `record.ts` gives memory on Linux only.
