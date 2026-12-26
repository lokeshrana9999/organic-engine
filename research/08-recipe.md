# The recipe and Phase B as one whole

`src/recipe` turns one plain document into exact shapes, one mesh and the checker's subject. `PARTS` in `types.ts` is the only description of the fields; reading, the agent's help and slider ranges all use it.

- Parts: stem, leaf, resting-leaf, flower, body. A part grows `on` a stem or body, or stands at a `base`.
- Mesh density is the agent's choice: `detail.vertices` (default 15,000 for a plant, 25,000 for a creature) or `detail.edge` in mm. A count that cannot be met is reported, not hidden.
- Edge lengths come from a ladder of 4.4% steps, so editing one leaf seldom changes the mesh of the others. Exact shapes of parts that were not touched do not move at all.

Independent review of commit 392b92c: no false pass of the checker found; five faults that ordinary plants run into were fixed afterwards (parts on tips, leaf outlines with a long stalk, resting leaves on coarse meshes, turns that came out 15 to 40% short, flower tilt). What is left is in the deferred file, P8 to P10.

| Command | Commit | Exit | Run | Failed |
|---|---|---|---|---|
| `npm test` (12 min 43 s) | 392b92c | 0 | 694 | 0 |
| `node --test` on `test/recipe/recipe.test.ts`, `test/phase-b.test.ts`, `test/check/many-joins.test.ts` | after the review's fixes | 0 | 14 | 0 |
