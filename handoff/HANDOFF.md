# Handoff: the organic engine

Phases A to D and the clips of Phase E are built and in `main`. On 2026-12-26 the owner dropped the animal test and asked for the final test, push and merge. The section "history" below describes the pause in Phase B; its open work is done or listed in `.claude/shipyard/plans/organic-engine-deferred.md`.

## general shapes: the second plan

GitHub issues 3 to 13 hold a plan in 11 steps that puts general sheets, tubes, solids and effects under the presets. Read the issue of a step before working on it.

`test/locked/` holds what the engine built before that work: six recipes and four plain objects. When its test fails, a shape, a join or the mesh has changed. Only a change that is meant, with its reason in the commit and a line under `## deviations`, may be locked again with `node tools/lock.mjs`. `expected.json` names the machine the results were taken on: Node, V8, system, C library and processor. On any other machine the test compares only shapes, prints that the exact mesh was not compared, and the tool writes nothing unless it is given `--new-machine`. The shapes are read at a grid of 5 by 9 places, so a fine pattern can change between them unseen there.

Where the pieces are, after steps 1 to 8:

- `src/fields/`: numbers over a surface (waves, noise, profiles) and regions with soft edges. Effects use its fades.
- `src/carriers/outline.ts`: the smooth outline of a sheet. `add` writes `outline: 'smooth'` into a new sheet (`src/engine/edits.ts`); without the field a sheet has the older, `loose` curve, as saved recipes and presets need. Smooth outlines and cups on one side run in TypeScript.
- `src/recipe/general.ts`: the general parts `sheet`, `tube` and `solid`. `presets.ts` holds `stem`, `leaf` and `body`, which only work out the numbers of a general part. `written` puts a preset down as that part; agents get it from `inspect` with `expand`.
- `src/carriers/`: `effects.ts` adds up named effects and finds the one to blame, `turned.ts` bends a closed shape's middle line with them, `section.ts` holds rounded sections. `src/math/path.ts` holds fixed ends, set lengths and wander.
- `src/recipe/surface.ts`: relief written as an effect, `do: 'relief'`: a pattern, a place and a way to combine, on every kind of part. `where` counts from where the part shows. The older `relief` list is in `src/recipe/relief.ts` and unchanged.
- `src/networks/`: named lines and stamps on any surface (`networks` on a part), used as a field `{ make: 'network', of: name }`. `curve.ts` has the curves and the nearest place on them, `spec.ts` what a recipe may say, `index.ts` the lines and the field. `src/mesh/refine.ts` makes the mesh finer along them.
- `src/carriers/reshape.ts`: changes to a finished shape that keep its addresses: a push along its normal (`do: 'displace'`) and an end that moves as one piece (`do: 'move'`). `changedBy` of a sheet moves its middle surface, of a tube or solid its outside; places that a change does not touch come from the old shape, bit for bit. `changeOf` in `src/recipe/surface.ts` makes a change from the effects. Runs in TypeScript.
- `src/recipe/place.ts`: the frame at an address of any part. `frameOnSheet` serves faces and edges. A join on a face carries its place (`at` of `JoinInput`), as the part comes out on both sides of a thin sheet and only the near crossing counts (`onlyAt` in `src/join/union.ts`).
- `src/recipe/repeat.ts`: what a recipe says about a row of copies and where each one goes; `copies.ts` turns the row into parts. After `planRecipe` the recipe in a plan holds the copies; `owns` still goes by the part of the recipe. `src/recipe/paths.ts` holds the paths into a recipe that edits, sliders, clips and rows share.
- `src/solvers/strip` (was `leaf`) lays one strip on one support, `src/solvers/packed` (was `bud`) packs rings of overlapping sheets. `src/recipe/strip.ts` and `src/recipe/packed.ts` hold the general parts `strip` and `packed-rings` and speak to them in the solvers' own millimetres; `resting-leaf` and `flower` are settings of the same code, with their own outlines and hints. The request of the packed solver still has the field names of the prototype (`petal`, `petals`).
- `src/solvers/band`: the general part `band`, pulled tight over several supports in one plane. `loop.ts` makes the outline of a support as a taut band follows it, `route.ts` joins outlines by common tangents, `carrier.ts` is the band. Parts that name others besides `on` (`press`, `over`) are ordered by `leansOn` in `src/recipe/types.ts`. Runs in TypeScript.
- `src/solvers/press`: a full solid pressed between two flat sheets (`press` on a solid). `map.ts` is the map of space, with exact first and second derivatives; `carrier.ts` puts it over the finished shape and keeps the addresses; `index.ts` finds the planes, solves for the volume on a mesh of its own and says what does not fit. Runs in TypeScript.
- `src/solvers/strip/surface.ts`: any carrier as something to rest on, by a patchwork of its charts. Oval tubes and solids keep the quicker, exact way of `obstacle.ts`. `pose.ts` there takes a solved pose along, adds to it or blends it.
- `src/carriers/hollow.ts` makes a wall out of any tube or solid: charts `side`, `inner` and rims. `src/recipe/hole.ts` is the kind `hole`, `pocket.ts` beside it says how deep one that stops inside may be, and the option `floor` of `makeTube` closes it. The join code (`src/join`) takes a hole or the bore of a passage as a shape with its sides turned (`turned.ts`), and `fuse.ts` makes the wall and rims of a hole faces of the part it goes through. `src/recipe/faces.ts` tells holes and insides apart again for colours, numbers and picking.
- In `src/recipe/build.ts` a joint can hold two cuts, the outside and the inside of a passage; `cutsOf` lists them.
- `distances` in a recipe: measured on the mesh by `src/check/distance.ts` with every build, given with the summary, and kept out of the verdict.
- `places` and `touches` in a recipe: two named places of one part that may rest on each other. `src/recipe/touch.ts` turns them into outlines on the part's charts, `src/check/places.ts` judges them in stills and hands `interval.ts` what it needs for clips. `src/recipe/close.ts` is the operation `close`, which runs as a job of its own before the edit is applied.
- A recipe has `detail` and `limits` instead of a kind (`budgetOf` in `src/recipe/types.ts`); only older recipes carry `kind`.
- `src/mcp/examples.ts`: worked examples, which a test builds.
- Every general tube, solid, sheet, hollow and turned shape, and every relief on one, runs in the compiled library (step 10). A shape with `tables` is sent as tables (`src/compiled/table.ts`), a field as its `list`; a field or shape without numbers stays in TypeScript, and so do the older shapes (oval tubes through points, solids, resting strips, packed sheets), so that their meshes keep every digit. A new kind of field needs its `list` and an arm in `native/src/field.rs`. Times are in `research/10-speed.md`, `node tools/times.ts` takes them.

General code names no object: see the shared rules in any of the issues.

## surfaces and contact: the third plan

`research/12-surfaces-and-contact-build.md` says what is built. Its four issues, labelled `lean`, are merged.

## all surface capabilities: the fourth plan

`research/14-surface-capabilities-build.md` gives the order in nine steps and the rules; issue 46 is ticked off as the work goes. The owner approved it on 2026-12-27. Step 1 is done:

- `research/15-first-trial.md`: what the engine could and couldn't do for the six objects before anything new was built. `tools/replay.ts` sends the operations in `demos/first-trial/` again.
- `test/kit/` (read its README): fixtures, planted damage, sweeps, the record of a run, and a place for recipes that go wrong. Every later test uses it.
- `src/check/version.ts`: the version of the checker, for issue 39.

Step 2 is under way:

- Numbers (#78): `distancesIn` in `src/check/distance.ts` measures between any pieces, `src/engine/moved.ts` finds how far a part moved on the exact shapes, and `measure` and `section` know a place both as `at`, round ends counted in, and as `station`. `moment` in `src/jobs/tasks.ts` lets both ask about a moment of a clip. `asides` of a shape in `src/recipe/parts.ts` holds notes that take work to find out.
- Trust (#39): a stored recipe names what it needs in `needs`, worked out from `ABILITIES` in `src/recipe/types.ts`; a new ability adds its name there and to `test/store/trust.test.ts`, which also writes and reads every field and kind of part. A verdict counts only for the checker and rules it was given under (`verdict`, `earlier` and `rulesHash` in `src/store/index.ts`).
- Thickness (#49): `thick` in `src/carriers/sheet.ts` holds half the thickness and its slopes where it changes. Such a sheet runs in TypeScript, its curvature and the way its bead runs along the outline come from differences. `walls` in `src/engine/numbers.ts` measures by pairs. `thicknessAcross` counts by the widest place, as `cup` does.
- Patches (#32): the general part `patches`. `src/carriers/patches.ts` reads the net of named curves (`netOf`), lays what is smooth around a point into one plane (`shapeCurves`) and fills each patch; its header says how. Charts are `name`, or `name.front`, `name.back` and `rim.n` with a thickness: a colon in a chart's name stands for the wall of a hole. The part has no `rest`, so nothing asks it for places along it; `restOf` gives one for a single patch. `src/recipe/patches-spec.ts` holds the fields, `patches.ts` beside it the shape and the relief. `CheckSubject.edges` says which charts share an edge, and `src/check/patches.ts` holds the mesh to it. Known limits: a displaced shell moves along the normal of its middle, and a net whose smooth joins fold a patch over is refused with `patch-folds`, not repaired. Left for polishing: at a razor-sharp crease the viewer draws small dark teeth, a shadow artefact of the page; `tools/render.ts` shows the same mesh without them.
- Rules (#31): the list `rules` of a recipe. `src/recipe/rules.ts` refuses what cannot hold together and turns each rule into sides of the mesh with the contacts and touches it allows; `src/check/rules.ts` judges them, and its header says how. `placesApart` and `coverOf` there measure without judging, for `measure` and `close`, which now also takes a `gap`. `CheckSubject.along` tells the checker where a place lies along its part. A band keeps what it says about its length in `laid` and not in `rest`: parts that grow on a band find their place by v and would move, so `at` on a band and `along` of a place there count differently. Known limits: a covered part is looked at in pieces about as large as the triangles of what covers it, so a smaller hole in it can be missed; in clips never and must are judged at the frames only (#61); what is grown together cannot also rest on itself by a rule between two parts; `close` works on two places of one part.
- Comparing (#50): `outlines` and `lengths` of a `Section` in `src/view/page/scene.ts` are drawn over everything, for the page and for pictures alike. `section` cuts a second revision or moment by the same plane, `render` pairs two revisions or two moments, and `measure` and `section` take `clip` and `time`. On the page the other moment is a copy of the same shape (`beside` in `app.ts`). Numbers at a moment are of the mesh as it is played, so they differ from those of a still by how its facets lie.
- Motion along a curve (#33): `motion: 'curve'` on a clip. `src/motion/curve.ts` gives every step between frames its control points, `packFilm` holds them, and page and engine play the same cubic. `src/check/interval-curve.ts` (`checkCurve`) proves pairs clear by their control points and halves time where that is not enough. A crossing counts once it is shown, and issues list every stretch under `during`, for straight clips too, where a film now goes on after an undecided step. Declared contacts and touching places that move while they rest on each other are undecided on a curve (#61). It took about 4 times as long as straight motion on a tube with 6,000 vertices.
- Insides of their own (#37): `hollow.inside` makes a second tube on the line of the outside (`TubeSpec.lead` keeps the two lines the same, `shift` lays the section to one side), and `HollowCarrier` turns it inside out; rims are arches between both edges. `hollow.least` and the item `passage` are in `src/check/passage.ts`, only where a recipe asks (`subject.passages`). Limits: only tubes have `inside`; a groove by `displace` thins the wall there, one by `relief` everywhere; openings aren't counted on a part that others are grown on; a partial baffle that leaves the middle free isn't found; flat triangles are part of the wall that is measured, so `least` just under the wall can need more vertices.

Step 3 is done (#51 to #58):

- Closed and branching (#51): in `src/carriers/patches.ts` everything about a point goes by the ends of curves (`End`) and everything about an edge by its two uses, so a curve may end where it starts and a patch may name one curve twice. The checker tells the two sides of such an edge apart by the half of the chart each triangle lies in (`halves` in `src/check/patches.ts`). `closed` on a tube makes a ring: `Route` takes `round` and says by how much its frame comes back `turned`, `makeTube` turns the section back evenly, and `SweepShape.round` leaves out the caps, reads v = 1 as v = 0 and makes chart axis v periodic; `RestShape.round` says so to others. `openAt` finds a pattern that doesn't close. Limits: a ring stands by itself, isn't hollow, and nothing is laid over it (strip, band, resting-leaf); it runs in TypeScript.
- Folds (#52): `fold` on general sheets becomes a bend over the length its radius needs (`foldsOf` in `src/recipe/effects.ts`); a crease forces mesh points along both its sides (`creases` in `src/carriers/sheet.ts`). `leastRadius` is judged by `tooTight` of the sheet. `keepWall` makes the subject list which places lie across from each other and how thick the wall was asked to be (`src/recipe/walls.ts`); the checker measures them on the mesh (`src/check/walls.ts`, item `walls`), in clips at every frame. An inside of its own (`hollow.inside`) is held to `least` by `passage` instead.
- Mesh by error (#53): with `detail.error` a coarse mesh is split where the shape curves (`src/mesh/wanted.ts`: `wantedOn` says how long edges may be, `finer` splits, `coarsePlaces` finds what is left). `byError` in `src/recipe/build.ts` loosens the wish evenly when `detail.triangles` runs out. The subject then lists the places as `coarse`, and the checker's item `fineness` (`src/check/coarse.ts`) leaves undecided whatever depends on them. The blends of joins and the walls of holes keep the mesh they were made with.
- Seals (#54): `seals` in a recipe names a `must` rule and two places in the air. `src/check/seal.ts` grows a copy of the mesh by 0.000001 mm so that what touches crosses, cuts every triangle along the lines of the others, and joins the pieces that border on free space into closed skins; two places are in one space when they are inside the same skins. For a leak the line runs over the skin in between, so no grid is searched. `close` takes a `depth`, and two places on two parts when a `must` rule names them (`src/recipe/close.ts`). The viewer and `render` draw the line at rest, not in clips; in a clip seals are judged at the frames.
- Material (#55): `material` on sheets, tubes, solids and patches. `src/recipe/material.ts` makes the shape at rest (`atRest`: a sheet flat, a tube or solid as drawn without press, displace and move, patches without effects) and gives every vertex its place and normal there as `CheckSubject.rest`. `src/check/material.ts` takes the relief off, goes to the middle of a wall, lifts chords onto the curve their normals stand for, and gets two stretches from the sides of each triangle. `measureMaterial` also gives the numbers for each vertex, for the map of #60. In clips it is judged at the frames.
- Export (#56): `src/export/index.ts` writes GLB and OBJ from the mesh in memory; the job `export` builds the revision again and writes only when the hash of the subject is the one in the checker's report. `Studio.export` decides what may be written and where (`exports/` in the asset's folder). MCP tool `export`, and a button in the viewer. No clips or bones in the file.
- Exact clips (#57): `src/motion/exact.ts` poses parts that grow together by their addresses, and solves the turn and shift of the blend between them as the smoothest that runs on from both sides. `film.ts` uses it for a clip with `exact: true`, or when a rule, touch or seal names a joined part; such a clip has no bones. Everything else keeps its bones. The wall of an opening counts as such a blend: it is carried along, not cut anew (P109).
- Shaped pockets (#58): `shapedPocket` in `src/recipe/hole.ts` makes the tube that is taken away from `sections`, `mouth`, `bend`, `sway` and `end`; a plain pocket still goes the old way and keeps its bytes. `src/recipe/pocket.ts` measures the wall beside it (`pocket-near-side`), on the bare part, so not to other holes (P110). The checker's `passage` item walks every pocket (`blind`), old ones too. Near the rim a wall runs out to nothing, so `least` counts from twice its size further in.

Step 4 is under way (#59, #60, #61, #34, #35, #38):

- Growing on patches (#59): `on` takes `patch`, `curve` (a sheet along a line) or `loop` (a tube out of a closed line), places take `patch`. `frameOnPatches` in `src/recipe/place.ts` finds the frame, `alongLine` in `src/recipe/general.ts` gives a sheet the width of its line, and `from` of a tube starts it as the loop. `cuts` of a patches part cut patches in two without touching the surface: `pieces` of the carrier translate their addresses, and the old name stands for both halves. The operations `split`, `rename` and `remove` on patches are in `src/engine/patch-edits.ts`. Patches are finer beside a join by `refine`, starting from `RIM_START`. A clip of such parts always goes by the recipe (`onPatches` in `src/motion/film.ts`). In `src/check/patches.ts` a gap in a shared edge counts only where no declared join takes its place. In `src/check/join.ts` a long narrow ring has its roundings measured by its width (`narrow`, `LONG`): this made the check looser there, and removing `narrow` takes it back.
- Faults and maps (#60): `src/engine/maps.ts` gives a number for every vertex (`mapOf`) and numbers the checker's findings with the address of their first triangle (`faultsOf`); the jobs are `map` and `faults`. `src/view/page/maps.ts` draws them for the page and for pictures alike: colours, lines of equal value with their numbers, the scale, red triangles, and the outline of the shape at rest. `restingAll` asks every general part for its shape at rest, so strain needs no `material`. Rims and roundings have no thickness and no strain (P107).
- Rules in time (#61): `during: { clip, from, to }` on a rule or a seal makes it hold only then. `src/motion/film.ts` gives such clips a frame at every key time and at both ends of a `during`, and after each step that passes `checkInterval` or `checkCurve` asks `checkRules` (`src/check/interval-rules.ts`, item `between-frames`) whether must, never, seals and walls hold all the way between the two frames. `src/check/interval-rest.ts` proves the same of resting contact along a curve. `touching` of a clip says between which times a pair begins and ends to touch. The proofs leave room of 0.001 mm; what they can't settle is `undecided-between-frames` (P115, P116).
- Bands with a length (#34): `src/solvers/band/slack.ts` is the wave that hangs, `ringOf` in `route.ts` the line of a closed belt, `straight()` of `BandCarrier` the shape at rest. A band slides over its supports, so a film works out its rest again for every moment (`restIn`). `from` and `to` may be held on a part (`endsOf`, and `leansOn` for the order). A `vector` field of the schema may have an `or`: an object in its place (P117).
- Soft parts (#35): `soften` in `src/solvers/soft/index.ts` moves the control points of a grid round the part (`grid.ts`) until the cost of changing shape and volume and of standing in a rigid part is least (`solve.ts`: Newton's method with conjugate gradients, fixed counts). It presses in steps, then makes up for lost volume. The grid alone gets within a few hundredths of a millimetre; `yielding` in `carrier.ts` lays the last bit exactly against the rigid part. Meant for one soft part among rigid ones: two that give way to each other are #36 (P118, P119).
- Brush strokes (#38): `struck` in `src/carriers/strokes.ts` gives how far the strokes move a place and the slopes of that; the two shapes that take changes (`firstAt` in `sheet.ts` and `sweep.ts`) add it after the displaces. `src/recipe/strokes.ts` has the fields, the order of the layers and how a path becomes places. The mesh is that of the shape without strokes, moved (`laidOn` in `build.ts`), then made finer under them (`finerStrokes`), so nothing else changes its vertices. `src/engine/strokes.ts` refuses a stroke that the checker does not pass and finds the amount that fits. Further brushes are #63 (P120 to P122).

Step 5 (#36, #62, #63, #65), without #64:

- Soft parts that press each other (#36): `softGroups` in `src/recipe/soft.ts` finds them, `readRecipe` puts them one after the other behind everything rigid they name, and `softTogether` in `src/recipe/parts.ts` has them worked out as one. `softenAll` in `src/solvers/soft/index.ts` gives each a grid of its own; `settle` in `solve.ts` moves all grids at once. `meetings` finds the places where two surfaces are near by asking the grid backwards for the place at rest. What still overlaps after a run is asked for on top in the next (`more`), so that neither side is favoured. The last 0.015 mm is laid by the softer one against the stiffer. The note `gave-way` measures each side against what holds it from behind. `find` in `src/solvers/strip/surface.ts` takes about half the time it did, with the same answers to the bit (P123 to P125).
- A part resting on the one it grows from (#100, for #65): `declaredRules` in `src/recipe/rules.ts` turns a rule between a place on each into a touch, and `src/check/places.ts` judges a touch on one part or on two that `joins` makes one surface the same way. Near the line where they are joined nothing changes: contact there is still judged by the join. `windingsOf` in `src/check/interval-body.ts` answers how deep a point lies from groups of far triangles, and exactly where that is too close to call. What a rest does not speak for, surface that meets nothing because it is wholly inside, `buried` in `places.ts` looks for. Only where a rule allows such a rest (`restsOnOwn` in `src/recipe/build.ts`) does `onlyAt` in `src/join/union.ts` keep a second meeting further on out of the joining, and does `checkNear` let a trial of a rounding look only near the joins; otherwise `crosses-again` is said as before. The worked example is `hatch`. Places for this should name no face, as the round edge of a flap touches too.
- Free bands (#62): `free: true` on a `band` takes the pull out of one plane. `src/solvers/band/free.ts` pulls a string of beads tight over the supports to learn which it touches and which way round, then solves for the landing places, with shortest lines on each support between them (`around` in `over` adds whole turns). What it ends in is compared with what was asked: the side (`slips-round`, or `side-unclear` beforehand) and the turns (`winds-otherwise`). `wound.ts` is the band along that line: its flat side lies on the support where it touches, and it turns about itself only between supports. The numbers `edgesStretch` and `edgesOff` in the notes say how far that is from a real strap
- More brushes (#63): all in `src/carriers/strokes.ts`, where `laid` is one stroke on top of what came before it, by the shape before any stroke (`Ground`). A mirrored or turned stroke has `copies`, each laid on the same ground and mixed by the share it has there, so they stay exactly alike. Patches take strokes before their effects bend them: `drawnOn` in `patches.ts`, with `reachOf` for the patches that hang together smoothly and the fade before creases, which goes by the place in space so that all patches at a point agree. A crease has a round line (`round`), as round as the walls inside it need. `fitting` in `src/recipe/strokes.ts` finds the most of a stroke that does not fold the surface
- The short pouch (#65): `demos/short-pouch/`, with its recipe, the operations sent through MCP, and what came out (`notes.md`). It needed nothing new in the engine.

Uneven surface detail (#64) was stopped by the owner on 2026-12-28 and isn't in `main`. It is written and reviewed, on the branch `claude/project-thread-wg64fp`; its whole test run is still to do. P133 to P136 are its rows of the deferred file. Step 6 waits for the owner.
- Irregular detail (#64): `src/fields/uneven.ts` has the lines that are moved off their places (`unevenly`), the ones whose direction changes along the part (`along`) and the lattice of noise that does (`lattice`). Around a closed shape as many lines go round everywhere, so there their distance gives way instead. These patterns have no twin in Rust, so a field with one is worked out in TypeScript (P133). `src/recipe/zones.ts` looks up the places that `where.place`, `where.except` and `clear` mean (`withZones`, before any shape is made) and makes regions of them (`zoneOf`). Patches get them in shares of the patch the effect is on (`onPatch`). A soft part takes relief, laid on its pressed shape; nothing works out how the pressing would change it

## open work

1. The animal test (steps 14 and 15) is **unfinished and dropped by the owner**. A deer with a walk clip reached a valid revision, but has no sliders, was never marked finished and had neither of the two reviews of D24. Everything the engine offers for creatures stays in. The trial asset is not in the repo. Don't take it up again unless the owner asks.
2. The finished plant's opening clip is not made; its look, and the plant's, are the owner's to approve (rows 1 and 3 of the deferred file).
3. The slider test on the finished plant takes 2.8 minutes, 11.6 before the five speedups (`research/10-speed.md`). The speed study's step 6, the rest of joining in Rust, was not wanted.
4. Rows of the deferred file, postponed faults P1 to P58 among them.

After changing `native/`, run `npm run compiled` (needs Rust with its WebAssembly target).

## read first

1. `CLAUDE.md`: the project's rules, including the one on creature images.
2. `.claude/shipyard/plans/organic-engine.md`: the approved plan. Its decisions bind; new deviations go under `## deviations`.
3. `.claude/shipyard/plans/organic-engine-deferred.md`: decisions waiting for the owner. None is approved.
4. `research/04` to `research/07`: what Phase B measured.

## how the owner wants the work done

These come from the owner's messages in the first chat.

- Continue through all phases without waiting. Where a step needs the owner, take the best choice that can be undone, mark it provisional in the deferred file and go on. Never record the owner's approval for them.
- Every agent runs on Opus.
- Never show the owner an image, viewer page or screen of a creature. Written descriptions are fine. Two review subagents approve the creature (D24); the owner approves the plant.
- Everything stays private. Deleting the repo or making it public needs the owner's yes.
- Report missed marks as missed.
- Merge to `main` only after tests and review pass (D27).
- Start commit messages with what changed, and end them with the co-author line the session gives.

# History: the pause in Phase B

Everything from here on is as it was on 2026-12-26 in the first chat.

## where each part stood

| Part | Code | State |
|---|---|---|
| Carriers (step 3) | `src/carriers`, `src/mesh`, `src/contract` | done, reviewed in Phase A |
| Checker (step 4, experiments 3 and 4) | `src/check` | fourth review's findings repaired. **The repair was not re-checked** |
| Joins (step 5) | `src/join` | the joint test passed and was re-measured by a second agent. Follow-up work below |
| Flower bud (experiment 1) | `src/solvers/bud`, now `packed` | passed its second check. A further repair was cut off near its end and **was not re-checked** |
| Leaf on stem (experiment 2) | `src/solvers/leaf`, now `strip` | two marks missed. The second repair was cut off **in the middle of its work** |

## open work, in order

### 1. close the checker

1. Re-check the repair with two agents that didn't build it: one looks for broken meshes it accepts, the other for sound ones it refuses. `handoff/phase-b/workflow.js` holds the prompts used so far.
2. The re-check that was cut off had found no false pass in its random contact and crossing runs. Its join run never started. Scripts: `handoff/phase-b/scripts/ver34`.
3. Known leftovers:
   - 37 of 41 gasket fixtures keep their verdict; the mark is 41. The four differences are explained in `research/07-experiment-checker.md`.
   - 5 of 510 smooth, irregular fillets are still called creased, 4 of them at an edge of half the fillet radius.
   - Irregular fillet meshes are mostly refused as unresolved.
   - Front-face leaves on flat stems (aspect 2.4) often come back unresolved.
4. Don't keep tuning creases. If the re-check still finds errors in both directions, set a least mesh fineness beside a join and answer "too coarse to judge" below it. That answer never counts as valid. In regular rows the checker certified 32 of 32 fillets at 12 rows per right angle, 22 at 8, 11 at 6 and 0 at 4.

### 2. finish the leaf

1. Raised rings on a stem (grass, bamboo) gave wrong distances or a false "root sits inside the stem". The cut-off repair changed `obstacle.ts`, `spine.ts`, `measure.ts`, `blade.ts` and `carrier.ts`, and added tests for rings.
2. Its last own check still showed 2 of 60 distances wrong on one ringed stem (seed 1002, up to 1.2 mm). It then applied one more change (`scripts/f3/patch16.mjs`) and was stopped before it had measured that change fully. Start by running `scripts/f3/truth.ts`.
3. In the same round, 384 leaves on ringed stems came out `ok` and none was deeper than 0.02 mm.
4. Still missed: warm build under 30 ms on the front face of a 160 mm blade, and the match with the prototype to 1e-6 mm.
5. `research/06-experiment-obstacle.md` doesn't cover this last repair yet. No picture of a leaf on a flattened stem exists.

### 3. check the bud's last repair

1. The findings it worked on are in `reports/13-verify-bud2.json`: dense relief that makes the fit run away, `ok` poses that can't be meshed, slow poses, and saw-tooth veins in the pictures.
2. The repair was written and was being measured when it stopped. Two of its tests fail; see the tests section. `research/05-experiment-bud.md` may lack its numbers.
3. The 10% growth mark holds only for the default flower with the study's veins. Other relief of the same height gives 11 to 20%.

### 4. make joins usable for whole plants

The method passed on two fixed joints. A second agent then tried 32 other plant joints: 26 valid, 1 refused, 5 undecided by the checker. Before Phase C:

1. **Speed.** One leaf join took 22 to 186 s on a busy machine. An edit should take 5 s (D20). Nearly all of the time goes into evaluating the exact shapes.
2. **Undecided shapes.** Steep, broad-based and shifted leaves, and shallow forks. The cases are in `scripts/verify05/cases.ts`.
3. **Radius.** The method doesn't compare the declared radius with the real crossing, so a blend can be too wide.
4. **Picture flaw.** A notch shows on the leaf's rim where the fine strip meets the coarse mesh.
5. **Triangles.** A join adds 1,600 to 3,300. The finished plant may have 30,000 (D16), so strips need thinning.

### 5. integrate and close Phase B

Judge the joins, bud and leaf again with the final checker, add `test/phase-b.test.ts`, run the whole suite, then commit and merge to `main`.

### 6. go on with the plan

Phase C (steps 7 to 10), Phase D (11 and 12) and Phase E (13 to 15). Things already known for Phase C:

- Node 24.19.0 has no network limit in its permission flags, so custom scripts (D18) need another way to be cut off from the network.
- `research/03-agent-tools-viewer.md` section 7.1 lists the MCP tools. Leave out `export`.
- One of its findings: Codex drops images when a tool result also has `structuredContent`.
- A clip frame must pass `check()` as well as the motion check, and the job runner must enforce the 5 minute stop itself.

## tests at the pause

Run on the owner's PC on the files this commit holds, before they were committed. HEAD was 879e826 when the suite started.

| Command | Exit | Run | Failed |
|---|---|---|---|
| `npm run typecheck` | 0 | | |
| `npm run vendor:check` | 0 | 158 files | 0 |
| `npm test` (10 min 25 s) | 1 | 675 | 3 |
| `node --test --test-name-pattern="40,000 triangles" test/check/crossings.test.ts`, alone afterwards | 0 | 1 | 0 |

**The suite is red.** The three failures:

- `40,000 triangles within 200 ms` (`test/check/crossings.test.ts:99`): best of five just over 200 ms while the whole suite ran. It passed alone, so it measures how busy the machine is. A slower cloud machine may fail it too.
- `relief as tall as a bend is reported before it is applied` (`test/solvers/bud/bud.test.ts:164`): the solver answers `infeasible` where the test expects `unverified`.
- `refusals name what is wrong` (`test/solvers/bud/bud.test.ts:316`): the solver names `no-room`, where the test expects `relief-at-root`.

The two bud failures belong to the bud repair that was cut off. That repair changed the solver and its tests, including a new early stop when a petal needs more room than its budget. Both cases stop at an earlier refusal than the test expects. Decide which answer is right before changing either side; don't loosen the tests to get a pass.

## working in the cloud

- Needs Node 24 (24.19.0 was used here), then `npm ci`, `npm run typecheck` and `npm test`.
- Everything so far ran on Windows. Nothing has been run on Linux yet, so run the full suite first and compare it with the table above before changing code.
- Speed marks were measured on the owner's PC (i7-11800H). A cloud timing doesn't settle them.
- The viewer (step 10) will run on the owner's PC. Pictures made in the cloud go to `captures/`, which isn't in git.

## evidence

`handoff/phase-b/` holds:

| Path | Content |
|---|---|
| `reports/` | what each of the 14 finished agents reported, in order: marks, findings, test runs |
| `scripts/` | their check scripts and small logs, by agent folder |
| `workflow.js` | the script that ran Phase B, with every prompt |

The scripts name absolute paths on the owner's PC (`E:/projects/personal/engine` and a temp folder). Change those before running them. Large outputs, meshes and copies of source trees were left out, so a script that reads one must make it again.

| Folder in `scripts/` | Who made it |
|---|---|
| `r4` | fourth checker review |
| `x34` | checker repair |
| `ver34` | re-check of the checker repair, cut off |
| `verify05` | joint test re-check |
| `verify06`, `v06c` | first and second leaf checks |
| `fix06`, `f3` | first and second leaf repairs; `f3` was cut off |
| `vbud`, `vb3` | first and second bud checks |
| `fbud`, `b5` | first and second bud repairs; `b5` was cut off |
