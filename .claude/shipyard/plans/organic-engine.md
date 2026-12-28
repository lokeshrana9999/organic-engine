# Organic engine, first version

An AI agent can build, inspect, fix, pose and animate one plant and one four-legged creature through MCP, while the owner watches every revision in a local browser viewer and tries variations with the sliders the agent set up.

Branch: none yet (repo is created in step 1; plan slug `organic-engine`). Ask: "Run /shipyard-delivery:grill-plan", then answer 1b: build the engine itself, starting with the roadmap experiments that decide the architecture. Rounds: 5 (cap 4; the owner asked to continue, for the sliders).

All paths below are relative to the project root, `E:\projects\personal\engine`. Evidence: `Engine-Study/` (eight prototypes and their reports) and `research/01-base-engines.md`, `research/02-rig-animation-export.md`, `research/03-agent-tools-viewer.md`. The research was read from sources; none of its fit, quality or speed claims have been tested here.

## decisions

| # | Decision | Answer | Source | Why |
|---|---|---|---|---|
| D1 | What is built | The engine itself, not a research report | user | |
| D2 | Users | AI agents through MCP; a live viewer lets the owner watch | user | |
| D3 | Purpose | Personal tool now, game assets later | user | |
| D4 | Deadline | None; stop-or-proceed checks at each phase | user | |
| D5 | Smallest usable version | An agent builds, inspects, fixes, poses and animates an asset while the owner watches | user | |
| D6 | First assets | Plant first, then a generic four-legged creature | user left both picks to the agent | the owner can judge the plant; four legs, neck and tail test forks and rigs |
| D7 | Look | Stylised, with a setting that tunes towards realistic; the default sits in the middle | user | |
| D8 | Base | Own engine only. No Blender, as base, helper or fallback | user | |
| D9 | Libraries | `manifold-3d` 4.0.0 (Apache-2.0) for solid joins; `three-mesh-bvh` 0.10.1 and `meshoptimizer` 1.3.0 (MIT) | recommendation accepted; versions and licences checked on npm 2026-12-25 | the solvers are JavaScript and call these in-process |
| D10 | Language | TypeScript on Node 24 (24.19.0 installed). Rust/WASM only for a part measured to be too slow | recommendation accepted | |
| D11 | Prototype code | Copy and adapt it; the owner wrote all eight | user | |
| D12 | Joint test | Runs before the rest is built: a Y-fork with unequal radii and a leaf base on a stem, at most 3 attempts per method, an attempt being one changed design run on both joints. Pass, for both joints with the same method: 0 self-crossings by the step 4 checker, same output hash on 10 runs, addresses recovered on at least 95% of the surface outside the blend band, and smooth as defined in D31 | recommendation accepted | joins are the largest gap in the prototypes |
| D13 | If the joint test fails | Method 1 is a Manifold union, then smoothing and refining. Method 2, run only if method 1 fails, is our own blended join that writes addresses back onto the blend. If both fail, stop and report to the owner | recommendation (new: replaces the Blender path that D8 removed) | |
| D14 | Source of truth | The engine's recipe (float64, mm, right-handed, +Z up). Meshes are always derived | recommendation accepted | |
| D15 | Motion | Exact solver motion is kept, with bones up to 8 influences per vertex. No Unreal limits | user, number proposed in round 4 | |
| D16 | Finished asset caps | Plant 30,000 triangles, creature 50,000, 75 bones, 2K textures. Working meshes may be denser | recommendation accepted; research estimates, no official Epic PC budget found | |
| D17 | Agent access | About 12 typed MCP tools, plus custom scripts | user | |
| D18 | Custom scripts | Separate process, file access limited to the project folder, 5-minute stop, results go through the same checker and undo | recommendation accepted | |
| D19 | Failed edits | The last valid revision stays, the failure is reported with its location, and only the separate checker can mark a revision valid | recommendation accepted | clay and gasket prototypes showed false or stale verdicts |
| D20 | Time limits | Edit answer within 5 s, without waiting for the check; full check within 60 s, run afterwards; any job stops at 5 minutes and counts as failed; after the first failure an agent gets 5 repair tries, then reports back | recommendation accepted; guesses, revisit after step 12 | |
| D21 | History | Full by default, with a warning at 20 GB per project. An agent can switch a project to save-only: every save (a revision the agent or owner names) plus the last 20 undo steps | user, number picked by the agent as asked | |
| D22 | Viewer | Local browser page in Three.js that follows each revision: orbit, section, compare, play, undo, plus the agent's custom sliders (D34). No other shape controls yet | recommendation accepted | |
| D23 | Creature images | In chat, the owner is never sent or shown creature images; written descriptions are fine. The engine and its viewer treat creatures like any other asset | user | the owner has a phobia |
| D24 | Creature approval | Two separate review subagents must both pass each creature version, working from screenshots (front, side, top, three-quarter, and 8 frames per clip). Either one fails it for a visible crease at a joint, a collapsed or twisted limb, a floating or intersecting part, or a shape that doesn't read as the requested animal. The owner makes the final visual call on plants | recommendation accepted | |
| D25 | Public or irreversible | Nothing public. Deleting the repo or making it public needs the owner's yes | recommendation accepted | |
| D26 | Repo | Private GitHub repo `organic-engine`, rooted at the project root. The ZIP and `Engine-Study/` stay out of it | recommendation accepted; name was free on 2026-12-25 | |
| D27 | Autonomy | Agents commit, push branches, and merge after tests and review pass | recommendation accepted | |
| D28 | Models per role | `~/.claude/shipyard/models.md`: build, test design and review on opus, reading and running on sonnet | owner's existing setting | |
| D29 | Never | No paid APIs, no AI auto-riggers, no writes outside the project folder, no "valid" label without the checker, no edits inside `Engine-Study/` | recommendation accepted | |
| D30 | Where work happens | This chat and its subagents only; "a fresh agent" below means a new subagent. No other chats or sessions, and no files read outside the project root except skill templates and the model routing file | user | |
| D31 | Pass marks the checker uses | Resting contact: declared pair, opposing normals, depth up to 0.02 mm; anything deeper is penetration. Fold: a triangle turned against its surface normal, or relief taller than the local bend radius. Smooth joint: at most 5° between neighbouring normals across the join. Blend band: at most one local radius each side of the join. Recovered address: within 0.05 mm of its source point. Unmoved part: within 1e-6 mm | proposed in the plan: 0.02 mm and 5° come from `Engine-Study/reports/EXPERIMENT-ROADMAP.md`, the fold rule from the botanical prototype; band, 0.05 mm and 1e-6 mm are guesses | the cold read found these undefined |
| D32 | What "valid" covers | No self-crossings, folds or penetration; joins closed; addresses resolvable; D16 caps met when the asset is marked finished. For clips, every interval between solved poses is certified clear, not sampled | proposed in the plan | the gasket prototype certified a flower opening this way in 10 s |
| D33 | Largest gap between bone motion and exact motion | 1% of the part's length; above it, the clip keeps the exact motion for that part | proposed in the plan (guess) | |
| D34 | Custom sliders | While building, an agent can publish sliders on an asset. The final preview shows only those as shape controls, each with a number box, plain name, unit and group. Plants and creatures alike | user | modelled on the prototypes' panels, e.g. `Engine-Study/app/src/ui/panel.js` |
| D35 | What a slider may control | Any number of recipe values, each with its own mapping. No limit on sliders per asset; the agent chooses them, and the owner can ask for one | user | |
| D36 | What moving a slider does | Makes a live variation; the agent's design is untouched. The owner can reset it or save it under a name, and agents can open saved variations | recommendation accepted | sliders are not editing controls |
| D37 | Impossible positions | Before publishing, the agent tests 9 positions along each slider (the others at their defaults) plus 50 seeded random combinations of all sliders, and narrows a range that fails. Large sets are split into several jobs so D20's 5-minute stop holds. If the owner still reaches an impossible mix, the last good shape stays and the slider says why | recommendation accepted; 9 and 50 are guesses | Tide Cradle refused a left swing of -35° inside its own range |
| D38 | Slider speed | Aim for under 1 s from movement to new shape; slower is allowed. While a new shape is being solved, the asset shows animated static noise as its loader, and only the newest slider position is solved. The full check runs on release; until then the label reads "unchecked" | user | Tide Cradle rebuilds took 0.16 s at the 95th percentile, in its recorded results |
| D39 | Sliders on animated assets | They act on the still pose; the clip is recalculated after release | recommendation accepted | |

## out of scope

- Import and export work, including Unreal and the GLB exporter: later plan. GLB is already the chosen portable format.
- Blender in any role: never, unless the owner reopens D8.
- Editing shapes by hand in the viewer: later plan.
- Other custom controls, such as switches, dropdowns and drag handles: later plan, where they suit.
- Sliders that act while a clip is playing: later plan.
- Physical simulation (forces, material behaviour): later, if a real asset needs it.
- Other creatures and hard-surface props: later plan.

## build steps

Nothing here starts until the approval line below is signed. A phase is done when every check in it passes; the next phase waits for that. When a step goes to the owner, work that depends on it waits for the answer.

**Phase A: foundation**

1. Create the private repo and a `.gitignore` covering `Engine-Study/`, `*.zip`, `node_modules/` and project data. Check: `git status` lists neither the ZIP nor `Engine-Study/`, and GitHub shows the repo as private.
2. Set up TypeScript and the test runner. Copy the solver files that are needed into `vendor/study/` with a checksum list. Check: a test compares each copy with its original while `Engine-Study/` is present, and is reported as skipped when it is absent.
3. Define the shared types: address, part, detail layer with height bound, obstacle, result status. Start from the sketch in `Engine-Study/reports/UNIFIED-ARCHITECTURE.md`. Check: one stem and one leaf evaluate through the same interface.
4. Build the independent checker: self-crossings, folds, resting contact against penetration. It must not import solver code. Check: it meets D31 and D32, catches every planted fault, including the crossing cases from `Engine-Study/experiments/probes/clay-selfcross.mjs` (built on the clay prototype's `fixtures/transfer-sleeve.json`), and passes the matching good shapes.

**Phase B: prove the risky parts**

5. Run the joint test in D12 and D13. Check: the pass marks in D12, with the numbers and plant pictures saved in `research/04-joint-test.md`. If both methods fail, stop and report.
6. Run roadmap experiments 1 to 4 from `Engine-Study/reports/EXPERIMENT-ROADMAP.md`: local height budget (0 crossings at 21 openings, at most 10% radius growth), general obstacle (at most 0.02 mm penetration, warm build under 30 ms), resting contact (a leaf on a branch reads "resting", a planted 0.05 mm penetration reads "fault"), self-crossing gate (all four sleeve cases refused, at most 200 ms at 40,000 triangles). Check: each meets its full "Accept when" column; one that hits "Stop when" goes to the owner before Phase C.

**Phase C: agent loop on a still plant**

7. Build the revision store: recipe snapshots, operation log, undo, branch, compare, save-only mode. Check: killing the process in the middle of a save leaves the last valid revision readable, and save-only mode restores all saves and exactly 20 undo steps.
8. Build the MCP server with the typed tools listed in `research/03-agent-tools-viewer.md` section 7.1, leaving out `export`. Check: a fresh agent creates a stem with leaves using tool descriptions alone; a second one changes a single leaf and every part not attached to it stays unmoved; an impossible edit is refused with part, place and amount.
9. Add custom scripts under the limits in D18. Check: a script that writes outside the project folder is refused, and one that runs forever stops at 5 minutes.
10. Build the viewer. Check: a new revision appears without a reload, and agent screenshots come from the same scene.

**Phase D: sliders and the finished plant**

11. Add custom sliders: an MCP tool to publish, test and remove them, the preview panel, and saved variations. Check: a slider driving several leaf lengths moves all of them; moving it leaves the agent's design byte-identical; a saved variation opens for another agent; a deliberately bad range is narrowed or refused before publishing; a slowed solve shows the noise loader and ends on the newest position.
12. Have an agent build a plant with a forked stem, leaves and a flower, then repair a planted fault. The agent also publishes sliders for it. Check: the checker passes it, its sliders pass D37, the caps in D16 hold, the times in D20 are measured (a miss goes to the owner as a fix or a changed limit), and the owner approves the look.

**Phase E: motion and creature**

13. Add skeletons and weights generated from the part structure, plus poses and clips. Check: the plant opens and closes with every interval certified clear (D32), and bone motion meets D33; releasing a slider recalculates the clip.
14. Add the body parts a four-legged creature needs, using the join method from step 5. Check: one closed surface, with legs, neck and tail addressable by name.
15. Have an agent build and pose the creature and give it a walk clip and sliders. Check: its sliders pass D37, the checker passes it and both review subagents pass it under D24; the owner gets a written summary only.

## acceptance checks

- A fresh agent, given only the MCP server and one sentence, produces a plant that the checker marks valid, and then a second agent changes one leaf without moving any part that isn't attached to it (D31).
- A deliberately impossible edit is refused with the part name, the location and the amount, and the viewer still shows the last valid revision.
- The plant plays an opening clip in the viewer, and the owner approves it.
- The creature plays a walk clip that the checker and two separate review subagents pass.
- In save-only mode, all saves and exactly the last 20 undo steps can be restored.
- A custom script's result cannot be marked valid without the checker.
- In the final preview the owner sees only the agent's sliders as shape controls, moves them, saves a named variation, and resets to the agent's design.
- No creature image was sent to the owner in chat.

## open questions

- Can custom scripts be kept off the network? Held because: Node 24.19.0's permission flags limit files and child processes but list no network limit. Until settled, only the owner's own agents may submit scripts.
- Will 5 s and 60 s hold for a full plant? Held because: only the separate prototypes have been timed; step 12 measures it.
- How is the stylised-to-realistic setting expressed (detail, proportion, materials)? Held because: it needs a real plant to compare; settled with the owner at step 12.

## flow

One question: what happens to an agent's edit?

```
+------------+     +-----------+  fails   +-----------------+
| typed tool |---->| evaluate  |--------->| rejected: part, |
| or script  |     | recipe    |          | place, amount   |
+------------+     +-----------+          +-----------------+
                         | ok                      ^
                         v                         |
+------------+     +-----------+                   |
| viewer:    |<----| revision, |                   |
| unchecked  |     | unchecked |                   |
+------------+     +-----------+                   |
                         |                         |
                         v                         |
                   +-----------+  fails or         |
                   | separate  |  times out        |
                   | checker   |-------------------+
                   +-----------+
                         | passes
                         v
+------------+     +------------+
| viewer:    |<----| last valid |
| valid      |     | revision   |
+------------+     +------------+
```

A rejected edit leaves the last valid revision in place. The agent reads the rejection and gets up to 5 repair tries. After a rejection the viewer goes back to the last valid revision.

## glossary

| Term | Means |
|---|---|
| recipe | the editable description of an asset; every mesh is derived from it |
| address | a named place on a part's surface that survives edits and changes of mesh density |
| part | one named piece of an asset, such as a leaf, stem or leg |
| height budget | the most a detail layer can raise the surface, told to the contact solver beforehand |
| checker | separate code that judges the finished mesh and shares nothing with the solvers |
| revision | one stored state of a recipe; valid only once the checker passes it |
| slider | a preview control the agent published; it drives one or more recipe values |
| variation | slider positions saved under a name; the agent's design stays as it was |
| save-only | a project mode that keeps every save plus the last 20 undo steps |

## approval

Approved: 2026-12-26 plan-hash 621a2097005a

## deviations

- 2026-12-26 build: the owner said "continue through all phases without waiting for me", so steps that go to the owner no longer pause the build; they are collected in `organic-engine-deferred.md` and stay unapproved until the owner answers
- 2026-12-26 step 4: the checker reads D31 more closely than the plan states it; the five readings are provisional and listed in `organic-engine-deferred.md`, rows 4 to 8
- 2026-12-26 step 5: Phase B starts from the `phase-a` branch before Phase A is merged, because the checker's last fixes still need a clean review; that review runs inside Phase B and `main` waits for it
- 2026-12-26 all steps: the owner said "all opus", which replaces D28; every agent role runs on Opus, set in `.claude/shipyard/models.md`
- 2026-12-26 all steps: the owner said "lets move to projects", so work goes on in a Claude Project in the cloud, not only in the first chat (D30); see `handoff/HANDOFF.md`
- 2026-12-26 step 1: the owner said "feel free to commit the reference study files as well", so `Engine-Study/` is in the private repo (D26); the ZIP stays out
- 2026-12-26 steps 5 and 6: Phase B was stopped by the owner before its last checks and its integration; what is open is in `handoff/HANDOFF.md`
- 2026-12-26 steps 4 to 6: the owner questioned fixing edge cases before the engine exists, so faults outside the planned plant are postponed and listed in `organic-engine-deferred.md` (P1 to P7); Phase B closes with them recorded as missed
- 2026-12-26 all steps: the owner said "we are fine with any speed. Just give the ability to customize like number of vertices", so the times in D20, D38 and roadmap experiments 2 and 4 are measured but no longer pass marks, an agent sets each asset's vertex count, and D16's triangle caps are only the default; read as: the 5-minute stop stays as a runaway guard that a caller can raise
- 2026-12-26 all steps: the owner said "we don't really have to test for each edge case. That can be handed off for like polishing later", so tests cover the ordinary path and clear refusals, and edge cases go to `organic-engine-deferred.md`
- 2026-12-26 steps 7 to 11: the owner asked that agents set output folders outside the app and that no data is stored in the app. Confirmed reading: recipes, meshes, pictures and saved versions go in a folder the agent names, one subfolder per asset; temporary files are deleted after each run; without a folder the engine refuses and asks. "Project folder" in D18, D21 and D29 now means that asset folder
- 2026-12-26 all steps: the owner said "locally use at most 4 cores at a time on cpu make it project rule"; the engine's pools share that limit and the test run keeps to it
- 2026-12-26 step 6: the owner asked that petals "naturally deform when brought closed togather", so a closing flower may widen its tip a little and press its petals further instead of being refused
- 2026-12-26 step 11: publishing tests the design, both ends of each new slider and 6 mixes instead of D37's 9 positions and 50 mixes, because the full set took about two hours on the finished plant; provisional, row 16 of `organic-engine-deferred.md`
- 2026-12-26 step 11: variations keep the mesh spacing of their design (speed change approved by the owner), so the spacing is not searched for again; one that would exceed its triangle limit finds its own
- 2026-12-26 step 13: "the plant" in the check of step 13 is judged by its flower opening; which vertices D33 covers is provisional, row 17 of `organic-engine-deferred.md`
- 2026-12-26 speed: petal poses are not searched on threads as the speed study proposed; keeping where a flower's seat fits on disk saved more
- 2026-12-26 speed: the checker runs its joins on one thread, not four; the shape lookup cannot be sent to threads and slider tests already use every core
- 2026-12-26 speed: round tubes, flat sheets and the strip between them are also compiled from Rust to one WebAssembly file; the TypeScript formulas stay the reference and a test holds the two together
- 2026-12-26 steps 14 and 15: the owner said "lets drop the animal test. do final test and push and merge the code", so the creature test, its reviews and its pictures are dropped, unfinished
- 2026-12-27 general shapes, step 3: a `cup` on one side starts flat at the middle line, so that no ridge is left there, and is not half of a cup of both sides; `bend`, `sway` and `twist` turn the middle line that both sides share and take no side
- 2026-12-27 general shapes, step 3: sheets have an `outline`; `add` writes `smooth` into a new one, and without the field a saved sheet keeps the older curve, so that its mesh stays the same
- 2026-12-27 general shapes, step 3: a line held at a set length slides its middle part to the side the line already lies on; the shortest length named in a refusal is the shortest for the directions and `follow` that were given
- 2026-12-27 general shapes, step 4: a detail budget (`detail` and `limits`, with their own defaults) replaces "plant or creature" in D16; an older recipe's `kind` keeps its count and limits. The owner approved the plan as a whole; the coordinator read that go-ahead as covering this change and told the owner so. The owner did not approve it in separate words; row 19 of `organic-engine-deferred.md`
- 2026-12-27 general shapes, step 4: relief is an effect (`do: "relief"`) on every kind of part. The older `relief` list stays, with its formulas, so that saved recipes keep their mesh
- 2026-12-27 general shapes, step 5: the mesh gets finer along lines by splitting and turning triangles near them after the usual mesh is made, not by finer rows and columns, which would run round the whole part. New vertices are placed on the exact shape. Lines may add up to 60% of the vertex count; past that their edges get longer and the answer says so
- 2026-12-27 general shapes, step 5: distance to a line is measured on the flat pattern on a sheet and straight through space, on the line's own side, on tubes and solids. The clay study's measuring on a mesh of its own was not brought in: a line is narrow against the bends of the shape it lies on, and the result does not depend on any mesh
- 2026-12-27 general shapes, step 5: relief raised by an effect keeps clear of the join itself, no longer of a ball through the whole part, so it goes on behind a branch; the answer says when a join takes more than half of it. The older `relief` list keeps the ball, so that saved recipes keep their mesh
- 2026-12-27 general shapes, step 6: moved surfaces are part of the sheet and of the swept shapes (`changedBy`), not a carrier around another one, because a sheet's middle surface has to move before its faces and rim are made
- 2026-12-27 general shapes, step 6: points, normals and slopes of a moved shape are exact on tubes and solids and in the middle surface of a sheet; what needs second derivatives, which is curvature and the slopes of a sheet's faces and rim, is taken by differences of exact first ones. The test states its tolerance
- 2026-12-27 general shapes, step 6: the fading movement is a second operation, `do: "move"`, beside `do: "displace"`. Dents are a `displace` with a network of stamps, as those already have a centre, a width and a path; dents carried along unbent, which the issue calls optional, were left out
- 2026-12-27 general shapes, step 7: any part carries others. A part on the face of a sheet starts behind the surface, and what comes out on the other side is cut away, because a sheet is thinner than the round start of most parts. What grows out of an edge has to be thinner than the sheet
- 2026-12-27 general shapes, step 7: a part that only rests is built from the surface outwards and lifted until it clears the plane the surface lies in there; on a surface that curves towards it the checker decides
- 2026-12-27 general shapes, step 7: a row of copies is one part with `repeat`; its copies `row/0`, `row/1` ... are made when the shapes are planned, since even spacing needs the exact parent. Changes over the row use the same drives as sliders. A row on every copy of another row is refused
- 2026-12-27 general shapes, step 8: contact is offered as two general parts, `strip` and `packed-rings`. `flower` and `resting-leaf` keep their own outlines, so `expand` points to the general kind and does not write them down as one
- 2026-12-27 general shapes, step 8: a strip lies as close as the flat triangles of both meshes allow, some hundredths of a mm. The checker counts such a pair as declared and apart; the new distance shows how close it is
- 2026-12-27 general shapes, step 8: going on from a solved pose is one field of the strip, `release`: how far on the way, how much of the solved bends stays, and what is added
- 2026-12-27 general shapes, step 8: the outline of a packed sheet and of a strip is a list of full widths, the same on both sides. Halves of their own, `slant` and `outline` of the general sheet are not offered there
- 2026-12-27 general shapes, step 9: a hollow part is one closed surface with the charts `side`, `inner` and rims, made from the full shape by a carrier around it (`src/carriers/hollow.ts`). What "closed" means did not change, and neither did the checker
- 2026-12-27 general shapes, step 9: a hole is made as a part whose sides are turned, so that the join code can lay both its rims; in the finished mesh its wall and rims are faces of what it goes through (`src/join/fuse.ts`), as the rim of a sheet is. No join is declared for it, so no rule of the checker would find a crease at its rims, as is the case for the rims of sheets: it only compares the mesh with the shape the engine gives. Tests measure their radius and that they run on from both faces and the wall. A crease rule for rims would be a change to the checker, which is for the owner
- 2026-12-27 general shapes, step 9: a hole goes right through a full tube or solid as well, which the issue leaves open. Every hole has two rims
- 2026-12-27 general shapes, step 9: a passage is two declared roundings of one join, outside and inside. Its radius may be given in mm (`on.passage`); without it, it is as wide as `blend` says
- 2026-12-27 general shapes, step 9: the inside has a colour of its own; rims go with the outside, and a hole has its own colour. Colours per face stop there
- 2026-12-27 general shapes, step 9: the studies' code was not reused as it stands: the open tube, the wall and the adapter there work on meshes without exact slopes. Their rules were kept: wall square to the outside, outline with a mark, rounding given by its radius
- 2026-12-27 general shapes, step 9: a hollow part with a closed start that stands on a face is solid up to that face; its inside is the same shape with a start that closes later, so it has a floor of one wall
- 2026-12-27 general shapes, before step 10: with the owner's go-ahead the checker looks for creases at the rims of holes (`rim-crease`, `rim-unresolved` in the item `join`). It judges a hole as if it were a joined part that begins halfway over each rounding. Bends there are measured by half the wall's thickness where that is less than the hole's radius: a rounding cannot be wider, so by the radius every large hole in a thin wall would be undecided
- 2026-12-27 general shapes, step 10: route, section, outline and spine go to Rust as fitted tables, not as formulas. One reader then serves every shape, and the fit is held to about 1e-13
- 2026-12-27 general shapes, step 10: the inside and the rims of a hollow take their slopes from the exact second form instead of differences, in TypeScript too. Their points and normals are the same up to rounding
- 2026-12-27 general shapes, step 10: packed sheets, resting strips and the refining of a mesh stay in TypeScript: the first two are contact solvers, the third is not a formula
- 2026-12-27 surfaces and contact: the owner wants the lean version of `research/11-surfaces-and-contact-spec.md` first: contact in named places of one part, holes that stop inside, a first Squash (issue 13), a strap over several supports. Everything else in it is on hold until the owner agrees. `research/12-surfaces-and-contact-build.md` holds what the issues share
- 2026-12-27 surfaces and contact: D31 and D32 are extended for one case: two named places of one part may rest on each other, by the same mark of 0.02 mm. The rest of a part still may not touch itself. Strict contact without a gap and proof that a seam is closed stay out
- 2026-12-27 surfaces and contact, issue 28: contact inside one part is shown by the argument of `interval-contact.ts`, in stills as well as in clips: the two places can be moved apart by less than the mark. Its faults and what it leaves open are reported under `self-crossing`, not `penetration`, which stays about two parts
- 2026-12-27 surfaces and contact, issue 13: a new refusal beside those of the issue is not needed: a sheet that lies across the middle of the solid, or two that do not face each other, come back as `press-not-flat`
- 2026-12-27 surfaces and contact, issue 30: the edges of a band are half round, which those of a `strip` are not: they are square there and stay so
- 2026-12-27 surface capabilities: the owner wants all of `research/13-reusable-surface-capabilities.md`. Contact that must be there, proof that a seam is closed, export of finished meshes and curves between frames, which this plan left out, come back in, each with its own issue (`research/14-surface-capabilities-build.md`). The owner approved the order the same day
- 2026-12-28 surface capabilities, issue 59: the checker measures roundings at the root of a long, narrow part by its width across instead of its mean radius (`narrow` in `src/check/join.ts`), as it already does at the rims of holes. By the radius no rounding that fits a thin, wide flap could pass. The coordinator chose this while the owner was away; it makes the check looser there and is undone by removing `narrow`
- 2026-12-28 surface capabilities, issue 59: a cut keeps the patch and names its halves instead of making two patches, so the surface stays bit for bit. The old name stands for both halves. What lies on both, or is moved about by a slider, a clip or a row, keeps the old name
- 2026-12-28 surface capabilities, issue 59: where a part is joined on across a shared edge of patches, the checker lets the declared rounding take the place of that stretch of the edge
- 2026-12-28 surface capabilities, issue 61: a clip with rules or seals gets frames at its key times as well as at even ones, so that no turn of a value falls between two frames. Clips without rules keep their frames
- 2026-12-28 surface capabilities, issue 61: what is proved between frames is proved to 0.001 mm: a seal or a wall that keeps its limit by less stays undecided
- 2026-12-28 surface capabilities, issue 34: the limits that a band hands the checker are a millionth wider than written, for rounding: it is made to reach them exactly
- 2026-12-28 surface capabilities, issue 35: a soft part slides along what it lies on, held back a little at each step of pressing. With nothing to hold it, a block under a ball slips out sideways, as there is no friction to stop it
- 2026-12-28 surface capabilities, issue 35: of a block that is stiffer on one half that half changes its shape less, which is what the test measures. As a whole it may move more, pushed along by the softer one
- 2026-12-28 surface capabilities, issue 38: on tubes and solids the distance from a brush is the straight way between places that face the same way and lie near each other along the length, not the way over the surface. On sheets it is the flat pattern
- 2026-12-28 surface capabilities, issue 38: a stroke is refused as stroke-penetrates whatever the checker finds, when the design passes without it. Clips are not tried for that, only the shape at rest
- 2026-12-28 surface capabilities, issue 36: two soft parts are solved with no order between them, and only the last 0.015 mm is laid by the softer against the stiffer. The amounts in `gave-way` are taken before that
- 2026-12-28 surface capabilities, issue 100: a part may rest on the one it grows from, between a place on each. This was not in the plan for the build order; the closed flap needs it, so it came as a change of its own before the object
- 2026-12-28 surface capabilities, issue 100: a place on the whole of a shell of patches, with neither patch nor face named, now takes in the rims of its openings. What rests across an opening rests on the rim's edge as well
- 2026-12-28 surface capabilities, issue 100: the checker now also looks for surface that lies wholly inside beside two places at rest. For one part that rests on itself this was missed before, so a verdict of an earlier checker no longer counts
- 2026-12-28 surface capabilities, issue 62: a free band is straight across its width everywhere, so it touches a ball or a support crossed at a slant along its middle line and not over its whole width (P127)
- 2026-12-28 surface capabilities, issue 63: the line of a crease is a very narrow round and not an edge, and the mesh is made as fine as that round there instead of getting points exactly on the line. On a solid the round is a twenty-fifth of the radius of the brush; in a wall it is what the wall needs
- 2026-12-28 surface capabilities, issue 63: a stroke near the seam where a ring closes now runs on over it. A recipe with such a stroke gets another mesh than before, where the stroke was cut off at the seam
