# Building all surface capabilities: issues, order and shared rules

The owner's document is [13-reusable-surface-capabilities.md](13-reusable-surface-capabilities.md), called "the document" here and in the issues. The owner wants all of it: 14 packages and six objects. This file says which issue builds what, in which order, and which rules they share. The tracking issue is #46.

The owner approved this order on 2026-12-27 and asked for the work to go step by step. Only #76 stays on hold.

Read the issue, this file, `CLAUDE.md` and `handoff/HANDOFF.md`. Where they disagree: `CLAUDE.md`, then this file, then the issue, then the document, then the earlier spec in `11-surfaces-and-contact-spec.md`. The four lean issues of [12-surfaces-and-contact-build.md](12-surfaces-and-contact-build.md) are merged; its corrections to the earlier spec still hold unless this file says otherwise.

## the order

The step of an issue is one more than the highest step among those it needs.

| Step | Issue | What | Document | Needs |
|---|---|---|---|---|
| 1 | #47 | Try all six objects with today's engine, through MCP alone | Sequence, first line | nothing |
| 1 | #48 | A test kit: frozen fixtures, damaged copies, sweeps and a record of every run | E13 and shared procedure 1, 3, 5, 7 | nothing |
| 2 | #39 | Recipes that name what they need, and verdicts that go stale | E14 | #48 |
| 2 | #49 | Sheets whose thickness varies, down to thin ends | E02, first half | #48 |
| 2 | #32 | Surfaces made of patches that share named edges | E01, first half | #48 |
| 2 | #31 | Contact rules: forbidden, permitted and required, with gap, width and area | E03 | #48 |
| 2 | #50 | Compare sections and views side by side | E13, sections and cameras | #48 |
| 2 | #33 | Clips that follow curves, checked as curves | E12, first part | #48 |
| 2 | #37 | Passages with an inside of their own | E09, first half | #48 |
| 2 | #78 | Answers that mislead: measurements, notes and refusals that are wrong today | E13, found in #47 | #48 |
| 3 | #51 | Patches and tubes that close on themselves and branch | E01, second part | #32 |
| 3 | #52 | Folds with thickness: a rolled hem, a ribbon and a double return | E02, second half | #49, #32, #37 |
| 3 | #53 | A mesh that is finer only where the shape needs it | E08 | #49 |
| 3 | #54 | Seals: show that two spaces are separated, or where it leaks | E04 | #31 |
| 3 | #55 | Material accounts: length, area, volume and local strain | E05 without the belt | #49, #32 |
| 3 | #56 | Export the finished mesh, and prove it by reading it back | E14, the export | #39 |
| 3 | #57 | Joined parts keep their exact shape in clips | E12, second part | #33, #32, #31 |
| 3 | #58 | Pockets with a shape of their own | E09, second half | #37 |
| 4 | #59 | What sits on a patch stays with its material through edits | E01, third part | #51 |
| 4 | #60 | See what the checker saw: faults and maps | E13, faults and maps | #31, #55 |
| 4 | #61 | Contact, clearance and seals that hold through a whole movement | E12, third part | #57, #54, #52 |
| 4 | #34 | Bands with a set length: slack, stretch, fixed ends and closed belts | E05, the belt; E06, slack | #55 |
| 4 | #35 | One soft part pressed by anything | E07, first part | #55 |
| 4 | #38 | Sculpting with strokes that stay on their own layer | E10, first half | #53 |
| 5 | #62 | Bands over curved supports and out of one plane | E06, first part | #34 |
| 5 | #36 | Two soft parts that push each other | E07, second part | #35, #51 |
| 5 | #63 | More brushes, symmetry and strokes across seams | E10, second half | #38, #51 |
| 5 | #64 | Irregular surface detail that respects contact | E11 | #54, #35 |
| 5 | #65 | Object A, part 1: a pouch with short flaps that closes and seals | Object A | #59, #53, #61, #60, #39, #78 |
| 6 | #66 | Finding a route: other ways round, locks, and proof that there is none | E06, second part | #62 |
| 6 | #67 | Letting go: recovery, damping and pressure that can be trusted | E07, third part | #36, #60 |
| 6 | #68 | Object D: a duct with varying sections | Object D | #37, #53, #64, #61, #60, #50, #39, #78 |
| 6 | #69 | Object F: a sculpted folding fabric | Object F | #53, #61, #63, #64, #60, #39, #78 |
| 7 | #70 | Flaps that tuck in, wrap round and find their way there | E06, third part | #66, #61 |
| 7 | #71 | Soft walls: sheets, bands and hollow parts that give way | E07, for thin parts | #67, #34, #52 |
| 7 | #72 | Object C: a soft gasket between curved seats | Object C | #53, #67, #64, #61, #39, #78 |
| 8 | #73 | Object A, part 2: long flaps, a locked route, storage and repeated closing | Object A | #65, #70, #71 |
| 8 | #74 | Object B: flexible bellows | Object B | #53, #71, #61, #39, #78 |
| 8 | #75 | Object E: a flower bud in layers | Object E | #53, #70, #71, #64, #39, #78 |
| 9 | #40 | The whole: all six objects again from blank projects, with export and review | Sequence 7, E14 | #73, #74, #72, #68, #75, #69, #58, #56 |

Where the objects become possible:

- After step 3: The rolled hem of the document can be shown.
- After step 5: **Object A** in its short form: closes, seals, and every leak is found.
- After step 6: **Object D**, the duct, and **object F**, the fabric.
- After step 7: **Object C**, the gasket.
- After step 8: **Object A** complete, **object B**, the bellows, and **object E**, the bud.
- After step 9: All six again from blank projects.

Everything in one step can run side by side, and an issue may start as soon as those it needs are merged, whatever the rest of its step does. Pull requests are merged one at a time, each brought up to the latest `main` first, because many touch `src/recipe/types.ts` and `src/contract/types.ts`. On the owner's PC all of them together use at most 4 cores. The longest chain is #48, then #49, then #55, then #34, then #62, then #66, then #70, then #73, then #40.

## what the first trial changed

[15-first-trial.md](15-first-trial.md) holds the trial of all six objects with the engine as it was (#47). The order stands, with one issue more, and these corrections:

- **#78 is new**, in step 2. Some answers of today's tools are wrong, and the objects are judged by them, so every object needs it.
- **#59** also grows a sheet along a curve, because a straight root can't close a mouth with rounded corners. #65 builds its flaps that way.
- **#57** must certify a flap that unrolls. No clip of a joined flap passed.
- **#50** also measures at a moment of a clip. **#31** measures between two places and lets `close` stop short of contact. **#37** keeps its least wall after relief. **#71** names the pleat that doesn't fit.

## where the order differs from the document

- **Groundwork first.** The version stamps on verdicts and the kit for damaged copies come first, because every later test uses them. The document asks for them with every package and gives them no stage of their own.
- **Movement is checked early, not last.** The document puts E12 in stage 7. All six objects list E12, and the pouch needs a clip that is certified with its contact and seal. So the checks for curves come in step 2 and contact through a movement in step 4. Only the repeat of all six stays last.
- **The pouch comes in two parts.** The document finishes it in stage 3, but it asks for soft closing edges, and compression is stage 4. The short, sealed pouch is stage 2 there and step 5 here, because it is also measured for its material and shown closing in a certified clip. The rest waits for soft parts and for tucking.
- **Passages start early.** They need nothing from contact or folding, so they run beside those from step 2. The document has them in stage 5.
- **Sculpting starts in step 4**, not in stage 6, because it only needs the finer mesh.
- **Materials come before contact is finished**, in step 3, because routing and compression both measure against the shape at rest.
- **Bellows, gasket and fabric need no route search.** The document lists E06 for them, but their text asks for none, so they don't wait for it.

## where each part of the document went

Each line of the document is in one issue. Where a sentence has several parts, the parts are named.

| Document | What | Issue |
|---|---|---|
| E01 | Shared ordered edges, material names, smooth joins, creases, unequal sampling, four-panel cushion | #32 |
| E01 | Closed seams, branches, cylinder with 5 and 8 | #51 |
| E01 | Attachment loops, selections through edits | #59 |
| E02 | Middle surface, wall pairs, thickness by location, free rims, tapered ends | #49 |
| E02 | Attached roots, bend limits, twist, reverse curl, creases, hem, ribbon, double return | #52 |
| E03 | All of it | #31 |
| E04 | All of it, with the picture of the escape path | #54 |
| E05 | Rest shape and thickness, stretch and squeeze, strain, totals, curtain, closed volume | #55 |
| E05 | Slack, and the belt round movable rollers | #34 |
| E06 | Curved and non-coplanar supports, wrapping, ribbon through staggered guides | #62 |
| E06 | Other routes, fixed order, locks and releases, locked against unlocked against more length, obstruction against budget | #66 |
| E06 | Tucking, movements between states, flap into a box | #70 |
| E07 | Curved contact, stiffness by region, bulging, several loads, greatest squeeze, block and ball | #35 |
| E07 | Two soft parts, two pads, swapped stiffness | #36 |
| E07 | Two soft parts where one is a thin wall | #71 |
| E07 | Unloading, recovery law, damping, hysteresis, pressure | #67 |
| E08 | All but strokes | #53 |
| E08 | Finer mesh for strokes | #38 |
| E09 | Path, perimeter, twist, walls, constrictions, wall reserve, reducer, hose, 80 mm duct | #37 |
| E09 | Entrance, depth, end shape, blind socket | #58 |
| E10 | Grab, push, pull, inflate, smooth, masks, falloff, layers, undo, replay, two sheets, roll back | #38 |
| E10 | Pinch, crease, flatten, twist, symmetry | #63 |
| E11 | All of it | #64 |
| E12 | Curves as played, undecided intervals, the triangle over the plate | #33 |
| E12 | The true path of joined parts | #57 |
| E12 | Contact, release, wall clearance and seal through a movement, the brief lift | #61 |
| E13 | Independent checker, damaged copies, witnesses | #48 |
| E13 | Failing faces; contact, gap, thickness and strain maps; comparison with rest | #60 |
| E13 | Section overlays, matched cameras | #50 |
| E13 | Leak path | #54 |
| E14 | Versioned recipes, round trips, old jobs, stale verdicts | #39 |
| E14 | Export, losses, no stale export | #56 |
| E14 | All six again through MCP, and the last look at the help | #40 |
| A | A1, A2, A3, A9 | #65 |
| A | A4 to A8, A10, soft closing edges, the pictures | #73 |
| B | All of it | #74 |
| C | All of it | #72 |
| D | All of it | #68 |
| E | All of it | #75 |
| F | All of it | #69 |
| Procedure | 1, 3, 5 and what 7 records: the tools | #48 |
| Procedure | 2, 4 and 6: run for each object, by rule 8 below | each object |
| Procedure | 8: rule 13 below | each issue |
| Procedure | 7: save, restart and compare with the export | #40 |
| Sequence | The first trial from a blank project | #47 |

From E13, "independent validation" is also a shared rule: each issue brings its own checks. From E14, "expose all operations" is a shared rule in the same way (rule 9), and the document's instruction to develop checks and MCP support with every package is met by the two together. Procedure 8 is rule 13.

What earlier issues held and the document doesn't ask for is in #76.

## corrections and choices

| The document says | It is so | Do this |
|---|---|---|
| Fixtures F01 to F20 are in `research/11-deformable-surfaces.md` | That file doesn't exist. They are in section 12 of `11-surfaces-and-contact-spec.md` | Use that |
| 3% volume, 1% length, 90% thickness | Proposed targets | They are the defaults. An existing stricter mark stays: 0.1% volume for `press` |
| Contact is closed or not | The engine's mark for resting is 0.02 mm, deep or apart | Resting keeps that mark. A seal accepts no gap at all: the surfaces must meet or overlap by up to 0.02 mm (#54) |
| Refine automatically, with budgets | The agent chooses the vertex count | Automatic density is used only when the agent asks for it with `detail.error` (#53). Otherwise a place that is too coarse is named, and nothing is changed |
| Pressure | No solver here is calibrated | A pressure is called relative until the known case of #67 agrees, and only within the range tested |
| Recipes become versioned | `format: 1` with optional fields works | Keep `format: 1`. `needs` names the abilities a recipe uses (#39) |
| E12 for all objects | Straight lines between frames are certified today | Straight stays the default; `motion: 'curve'` is a choice (#33) |
| Time budgets | The owner dropped speed marks | Report times. No test fails on one, apart from a budget the agent set itself |

## rules for every issue

1. **Old recipes give the same mesh.** `test/locked/` passes with its expected values untouched. A missing new field means no effect.
2. **Optional fields, recipe format 1.** A new ability adds its name to the list of #39 and its fields to the round-trip test there. An issue built before #39 is merged leaves that to #39.
3. **The checker never imports solver code** (`test/check/imports.test.ts`), and only the checker calls something valid. Never loosen a check to get a pass.
4. **A new field of `CheckSubject` goes into `hashSubject` only when it is present**, so that old hashes stay.
5. **Nothing is clamped or guessed.** A refusal names the part, the place, the amount and the limit. The three outcomes are pass, shown failure and unresolved. Unresolved is never valid. A fixture known to be possible that can't be solved is a failed ability.
6. **General code names no object**: not pouch, bellows, gasket, duct, bud, petal, leaf, stem, plant, creature, body or limb, in new files, functions, fields or messages. Presets, `demos/` and worked examples may. "Body" as the checker uses it, for a closed mesh, stays.
7. **Tests are the ones the issue lists, which are the ones the document names.** For an ability the document names no test for, one ordinary case and one clear refusal. Each fault is planted from outside on a finished mesh, with the kit of #48. Other edge cases go to `.claude/shipyard/plans/organic-engine-deferred.md`, one line each, for polishing later.
8. **The objects also run the shared procedure.** Sizes, expected outcomes, budgets and seeds are fixed before tuning. Three mesh densities. Smallest, default, largest, asymmetric, mirrored and mixed settings. At least 21 poses each way, more near contact, and load and release repeated three times. Supports are flat and curved where that applies. The table shows how measurements and verdicts change from setting to setting. Matched views from the front, side, rear, at an angle, cut and with the findings; movement, pinching, seams, flat spots, abrupt tapers and controls are reviewed by someone who didn't build it, apart from the numbers.
9. **The agent finds it.** Everything is reachable through the existing MCP tools where possible, with help in the field definitions and `src/mcp/words.ts`, and one worked example in `src/mcp/examples.ts`, which a test builds.
10. **Randomness is seeded.** The same recipe gives the same mesh.
11. **Any speed is fine.** At most 4 processor cores at a time on the owner's PC. New formulas may stay in TypeScript.
12. **Creature images**: never show, attach or open one. `Engine-Study/` is read-only; reuse the copies in `vendor/study/`.
13. Node 24 or later, `npm ci`. Before the pull request: `npm run typecheck`, `npm run vendor:check` and `npm test` exit 0. Record each run as command, exit code, tests run and failed, commit. A changed baseline is explained in the pull request.
14. Deviations go under `## deviations` of `.claude/shipyard/plans/organic-engine.md`, one line each. Nothing above `## approval` changes.
15. One pull request for each issue, from the latest `main`. Names of fields and operations in the issues are drafts: choose a better one if needed, keep the meaning, and correct the issues that use it.
16. The recipes of the objects live in `demos/`, apart from the engine.
