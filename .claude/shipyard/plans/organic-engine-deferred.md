# Waiting for the owner

On 2026-12-26 the owner said "continue through all phases without waiting for me". The build no longer stops at the points where the plan hands a step to the owner. Each such point is listed here, with what was done in the meantime.

Two rules while the owner is away:

- A choice made in the owner's place is provisional, can be undone, and is listed here as provisional.
- Nothing is recorded as approved by the owner until the owner says so in chat.

| # | Step | What the owner decides | Done in the meantime | State |
|---|---|---|---|---|
| 1 | 12 | Whether the finished plant looks right | Provisional: built by a fresh agent with six sliders; three pictures sent on 2026-12-26, no answer yet | open |
| 2 | 12 | How the stylised-to-realistic setting is expressed | Provisional: one number, `look`, from 0 to 1. It scales the irregularity of routes and leaves and the height of relief | open |
| 3 | 13 | Whether the plant's opening clip looks right | Not built yet | open |
| 4 | 4 | What "local radius" means at a join (D31) | Provisional: the mean distance of the seam from its middle, or half its greatest extent when it has ends. A declared radius over 1.1 times that is refused | open |
| 5 | 4 | How small a rounding still counts as smooth (D31) | Provisional: turning within 2% of the seam radius counts as one crease, so a 30 degree fillet narrower than about a tenth of the radius does not pass. Since issue 59 long narrow roots are measured by their width (chosen by the coordinator, looser there) | open |
| 6 | 4 | Whether a sharp edge close to a join is the join's fault | Provisional: yes, within 0.45 local radii of the seam. A blend's last triangles may reach 2 local radii | open |
| 7 | 4 | Whether a surface may overhang itself without touching | Provisional: allowed when its normals agree with it | open |
| 8 | 4 | Whether a thorn resting on its tip counts as resting (D31 asks for opposing normals) | Provisional: yes, up to 0.02 mm deep, if it goes in and out on the same side | open |
| 9 | 5 | Whether the 5 degree crease mark (D31) is read with natural curvature taken out | Provisional: yes, as `src/contract/types.ts` says. Raw angles between neighbouring facets reach 12.4 degrees in the blend and 9.4 where the parts meet | open |
| 10 | 6 | Whether a leaf may differ from the prototype by one halving step (up to 0.0165 mm seen), and on purpose where the prototype cuts over 0.02 mm into the branch | The 1e-6 mm mark is recorded as not met | open |
| 11 | 6 | Whether 30 ms for a leaf means the median or the 95th percentile, and for which blades | The mark is recorded as not met: about 31 ms median on the front face of a 160 mm blade | open |
| 12 | 6 | Whether at most 10% growth is needed for all relief on a bud | Shown only for the default flower with the study's veins (7.4 to 7.6%). Other relief of the same height gives 11 to 20% | open |
| 13 | 6 | Whether obstacles in the contract get `axis` and `elsewhere` | Both are optional questions the leaf solver asks; not in `src/contract/types.ts` | open |
| 14 | 6 | Whether the contract gets a word for a hinge folded flat | Without it the fixture `hairpin-hinge` is refused, and the 41 of 41 mark is not met | open |
| 15 | 6 | Whether the contract gets a bound on motion that is not straight between frames | Without it two gasket motions are accepted where the study says unresolved | open |
| 16 | 11 | Whether the shorter slider test may stand in for D37's 9 positions and 50 mixes | Provisional: the design, both ends of each new slider, all at least, all at most and 4 seeded mixes. The answer says that places between are untested; the checker judges every position the owner lets go of | open |
| 17 | 13 | What exact motion means inside a joint (D33) | Provisional: it is not defined there. Bones are measured against the exact motion everywhere outside the blend and the spread of its weights; the checker still judges the whole surface at every frame and between frames | open |
| 18 | 13 | Which path a vertex takes between two frames of a clip | Provisional: a straight line at even speed. That is what the viewer plays and what is certified | open |
| 19 | general shapes, 4 | Whether a detail budget may replace "plant or creature" in D16 | Provisional: yes. A new recipe has no kind; it gets 15,000 vertices and the limits in `DEFAULT_CAPS` unless it writes its own. An older recipe with a kind keeps what it had. Read as covered by the go-ahead for the whole plan | open |

## Postponed until a whole plant builds

On 2026-12-26 the owner asked whether such edge cases are essential and which could be polished once the engine is built. The split below is provisional. Each row is a known fault, not a finished item.

| # | Part | Known fault | What protects the plant meanwhile |
|---|---|---|---|
| P1 | Checker | 30 of 298 creased joins of the fifth review still pass (6.5 to 11.5 degrees). In the seven looked at closely by ring, all but one had rings beside the seam that turn about as much as the seam does, on staggered rings | `src/join` lays regular grids, not turned rings |
| P2 | Checker | About 10 of 243 smooth joins at 4 to 14 rows per right angle are still called creased; most coarse ones come back undecided. A leaf clasped over 180 degrees round a stem can read `same-side-contact` (seeds 44 and 600 of the review) | It refuses, it never passes them |
| P3 | Leaf | On ringed stems (grass, bamboo) 2 of 60 distances wrong by up to 1.2 mm on seed 1002; the last repair was not measured | The checker judges the finished mesh |
| P4 | Leaf | Front face on a 160 mm blade: warm build about 31 ms against 30; prototype match to 1e-6 mm not met | Marks recorded as missed |
| P5 | Leaf | Front-face leaves on stems of aspect 2.4 often undecided | Undecided is never valid |
| P6 | Bud | Relief other than the study's veins grows the bud by 11 to 20%, not 10; dense relief can be refused or slow | Refusal |
| P7 | Join | Steep, broad-based and shifted leaves, shallow forks undecided; notch on the leaf's rim at the strip's end | Undecided is never valid |
| P8 | Flower | A flower tilted 32 degrees at 45,000 vertices came back undecided at its join, the mesh being too coarse there to judge a crease. Tilt is limited to 45 degrees | Undecided is never valid; more vertices or another tilt |
| P9 | Recipe | A joined part needs a fine mesh round the join, so a plant with eight leaves cannot go below about 39,000 vertices and exceeds D16's 30,000 triangles. The agent has to choose a higher count for it | The result names the count it reached; the finished check fails at the default |
| P10 | Join | A branch wider than the flat side of an oval stem, a leaf under about 35 degrees and a leaf on a tip of 1.2 mm radius are refused or undecided | Refusal, or undecided, which is never valid |
| P11 | Jobs | A job that is running cannot be called off by an agent; it ends by itself or at its time limit | The limit in `seconds` |
| P12 | Recipe | Joins can take the count far past the one asked for (42,000 asked, 70,798 made), and the finished check then fails on the caller's own cap | The answer says so |
| P13 | Relief | Fine lines vanish when the mesh is too coarse to carry them; since step 4 of the general shapes the answer says so, with the part, the effect and a count that shows them. Veins look soft and a stem's lower end blunt | Rendering shows it |
| P14 | Recipe | `look` also changes how a flower's petals fit, which its help does not say | The check on every edit |
| P15 | Refusals | A graze between a stem and one leaf did not name the other leaf that caused it | The place is given |
| P16 | Missing | Stamens, a ground, and a way for an agent to see a slider position without saving it | Not in the plan |
| P17 | Join | A limb near the rounded end of a body (at 0.78 of a body whose last section is at 0.8) was refused after 48 s; at 0.72 it is valid | Refusal |
| P18 | Clips | A clip's kept film does not carry the engine's version, so after an engine update that changes meshes an old film may play on a new mesh | Delete the asset's `cache` folder after an update |
| P19 | Compiled library | It hands over to TypeScript when a strip folds, but not if it stops with an internal fault. None was seen | The build ends with an error and nothing is marked valid |
| P20 | Fields | A field that depends on the turn has no single value at the pole of a rounded tube end, where all turns meet. Nothing refuses relief that doesn't fade out before the pole | Fade it out with a band along the length |
| P21 | Fields | Around a closed tube, noise and waves are fitted to a whole number of cells, so their spacing there is near the asked one, not equal to it | None needed for look; measure if a spacing has to be exact |
| P22 | Tubes | A bend limited to less than about one radius at an end of a tube lies in the fade there and is refused, in words about a profile | Give it a longer stretch |
| P23 | Tubes | With fixed ends that line up exactly and a set length, the side the line bulges to is a choice. A slider that turns an end through that place can flip it | Keep the ends a little out of line |
| P24 | Tubes | Fixed ends with a set length and wander take about 0.3 s per shape, which shows while a slider is dragged | Leave out wander while adjusting |
| P25 | Tubes | `follow` at the start does nothing without `to`, and nothing says so | Only write it with `to` |
| P26 | Effects | On a parent, a soft edge at the least allowed width of 0.001 is refused, because it is counted over the whole length with the hidden start | Use 0.002 or more |
| P27 | Presets | A very small leaf on a very thick parent could come to numbers past the ranges of a `sheet` when it is written as one. None was found in 76 tries | Shorten the hidden start, or widen the ranges |
| P28 | Sheets | With `outline: loose`, which presets and sheets saved without the field have, widths that stay large close to an end make the outline swing. New sheets get `smooth`, which does not | Set `outline` to `smooth` on an older sheet; that changes its mesh |
| P29 | Sheets | A smooth outline drawn through a few points of an oval has slightly flat stretches between them | One width alone makes an exact oval |
| P30 | Sheets | Removing an older sheet and adding back what `inspect` shows of it gives it the smooth outline, as nothing in it says `loose` | Write `outline: 'loose'` when adding it |
| P31 | Sheets | Rows set back at a station further out than the last width, where the outline already rounds off, are refused more often with a smooth outline than with a loose one | Give width and slant at the same places |
| P32 | Effects | On the round ends of a sheet, ribs and waves run together, because "across" is a share of the width there | Keep them off the ends with `where.along`, or use a square end |
| P33 | Flower | A flower on a tube of 5 mm radius fails at its join, with or without relief | Give it a thinner part to grow on |
| P34 | Effects | The hint of `pattern-too-fine` gives an estimate, so a second change may be needed | Raise the count again |
| P35 | Strips | A resting strip is lifted by the highest relief of what it rests on, wherever on it that is, so it can float above a smooth stretch | Look only under the strip |
| P36 | Budget | `limits.triangles` is a mark for a finished asset and does not steer the mesh; without a vertex count of its own a finished recipe can miss it | Set `detail.vertices` too |
| P37 | Effects | `fromEdge` on a closed shape that grows out of another counts from its hidden start, unlike `along` | Use `along` |
| P38 | Networks | On tubes and solids the distance to a line is measured straight through space, so a line about as wide as the radius it runs over looks a little wider than asked | Use narrower lines there |
| P39 | Networks | A line cannot run over a join from one part to another; it fades out before it | End it before the join, or draw one on each part |
| P40 | Networks | Where many lines meet in a point at a sharp angle the ridges run together and the mesh is roughest | Start the lines a little apart with `starts`, or raise the count |
| P41 | Networks | `onward` crosses the rim where the straight way from the last point on the front to the first on the back is shortest, which on a hollow outline can lead outside it | Put those two points close to the edge and across from each other |
| P42 | Networks | Making the mesh finer for lines is repeated in each round of the search for the vertex count, so a fan of 20,000 vertices takes several times as long as without lines | Any speed is fine for now |
| P43 | Networks | Once lines get fewer mesh edges than asked, `pattern-too-fine` is no longer said for other patterns on the same part | The note about the lines asks for more vertices |
| P44 | Networks | On a slim tube, where a line fades out towards the other side, its slope leaves out the change of that fade | The mesh and the checker use heights, not this slope |
| P45 | Displace | Several effects with `longer` on one edge are each worked out as if the others were not there, so together they make it longer than any of them asks | Use one `longer` for each stretch of edge |
| P46 | Displace | The curvature of a displaced shape is taken by differences and jumps a little where the lines or stamps of a network begin | The mesh and the fold check sample finely; nothing to do |
| P47 | Move | A large shift over a short stretch shears a tube there, so it gets thinner across. It is refused only once it folds | Give it a longer stretch, or `widen` |
| P48 | Move | On a preset or a part with fixed ends, a move can carry the far end away from where `to` put it. That is what it was asked to do, and nothing says so | Leave out the move, or change `to` |
| P49 | Displace | On resting strips and flowers displace and move are refused as a whole, also on their free parts | Use relief, or a sheet that stands free |
| P50 | Effects | On a sheet with halves of different widths, the distance to the edge that relief with `fromEdge` goes by has a step on the middle line, and the one that displace goes by a jump in curvature there | Use one effect for each side |
| P51 | Displace | The finest feature of a displace, short fades among them, sets the mesh edge for its whole part, also at amount 0, so the vertex count can end up well above the one asked for. The note about the count does not name the effect | Use wider features, or ask for more vertices |
| P52 | Displace | A solid pushed in by more than its radius turns inside out and passes the fold check. The checker then fails it | Push in less |
| P53 | Copies | Copies of a part that itself carries parts are not made: nothing can grow on a whole row, only on one copy of it | Name each copy, or use a script |
| P54 | Placement | Something thicker than a sheet cannot go over its edge; it is refused as `thicker-than-the-edge`. On a curved edge a wide flat part can be refused as grazing although it is thinner | Make it narrower, or the sheet thicker there |
| P55 | Placement | A join that the checker passes on the two bare parts can come out unresolved in the whole mesh. Parts on sheets and copies then get their next width of rounding; a single part on a tube or solid does not, so that older recipes keep their mesh | Move it a little, use an angle of 90, or another count of vertices |
| P56 | Copies | Every copy that grows in takes 1 to 4 seconds and a fine mesh of its own; twenty take most of a minute | Step 10, or `on.join: false` |
| P57 | Placement | A solid on a round part starts on that part's middle line, so its sections are counted from there and a small one hardly shows | Use a short tube with round ends, or give `base` |
| P58 | Placement | A part resting where the surface curves towards it is lifted off a flat plane only, and can touch further out | The checker says so; lift it with `base` |
| P59 | Copies | Renaming a row changes its `vary` values, because the seed goes by the name of each copy | Keep the name, or write the values into `each` |
| P60 | Copies | `measure` with the name of a row answers for its first copy, and `without` may leave out every copy without a word | Name a copy |
| P61 | Packed rings | Tightly packed sheets on a coarse mesh do not pass, because the flat triangles of neighbours cross; the checker says so. Seen with 6 closed sheets at 9,000 vertices for the whole asset, and with 24 or more at 12,000 | Ask for more vertices: 15,000 and 40,000 were enough there |
| P62 | Packed rings | Two sheets that overlap along nearly their whole length cannot trade order over a part of it only; it is refused as `order-switch-in-contact` | Trade it over the whole length, or make the sheets narrower |
| P63 | Packed rings | Displaced sheets are refused, also in `strip`: both solvers know a sheet by its outline and thickness only | Use relief, or a general sheet |
| P64 | Strip | Contact is one stretch. After a flat or hollow place the strip does not come to rest again, and a place on a flat sheet is answered by the next edge that curves, with a note `touches-elsewhere` | Start at the curved place, or use a `band`, which runs over several parts (issue 30) |
| P65 | Strip | A strip let go with `release` may rest on nothing halfway; only cuts into the support, folds and crossings are refused | Look at the picture |
| P66 | Strip | A support with sharp corners or fine displacement is refused as `support-too-rough`, or keeps the strip a little further off for its triangles | Round it, or rest on another place |
| P67 | Distances | A row counts as one part: the distance between its own copies cannot be asked for. A part and one of its own pieces are always 0 apart | Name two copies, or two pieces |
| P68 | Packed rings | An `order` for two sheets that never overlap is taken without a word | None needed |
| P69 | Strip | A wide strip wound steeply can be just past the stretch its middle surface may have at one size and just below it at another: the way its edges are lifted is a search and not exact | Narrower, or a smaller `heading` |
| P70 | Holes | Answered for holes that stop inside: `depth` on a hole makes a pocket (issue 29). Holes that run out over a rim or an edge, or that cross two walls of a hollow part are refused or not offered | Place two holes for two walls |
| P71 | Holes | Nothing grows on the wall of a hole, and a contact names what the hole goes through | Name the other part |
| P72 | Holes | A strongly slanted hole in a round wall takes longer than others: 8 s at 30 degrees and 40,000 vertices, 24 s before step 10 | None needed |
| P73 | Holes | In a clip the wall of a hole follows the bones beside it; how far it strays from its exact shape is not measured | Look at the clip |
| P74 | Passages | Only a tube leads into something. A hollow solid with an open start is refused as a branch | Use a tube |
| P75 | Passages | A rounding tighter than about 0.15 of the opening's radius cannot be told from a crease by the checker and comes back as unresolved | A larger `on.passage` |
| P76 | Hollow | On the wall of a hollow part `on.aside` and `on.across` are refused | Use `around` |
| P77 | Hollow | No relief, parts or patterns on rims. The older `relief` list stays on the outside | Use `effects` |
| P78 | Outline | A start that has to swing far to meet a large outline is refused as bending too tightly, though a smarter way in might fit | Move the start, or change `to.follow` |
| P79 | Holes | Answered: on the owner's go-ahead the checker looks for creases at the rims of holes. Where a rounding is made of so few rows that it could be a corner cut off, as at a coarse edge given by hand, it says `rim-unresolved` | Shorter edges, or a wider `round` |
| P80 | Holes | Two holes that cross inside a full part come back as `self-crossing` of that part, without the names of the holes | Move one |
| P81 | Clips | A clip on `on.blend` is taken and moves nothing | Change it in the design |
| P82 | Answers | How far a part has moved is not said when an edit gives it new faces, as a first hole or a hollow does | Compare the size and the picture |
| P83 | Compiled library | A plain solid and the same solid with a `move` or `displace` on it are worked out by two formulas, so where the effect holds nothing they may differ in the last digits | None needed: about 1e-13 |
| P84 | Compiled library | Shapes there are given back when Node collects their carriers. How much memory a long session holds with many large sections was not measured | Restart the engine |
| P85 | Touches | While a join is tried on its two bare parts, places and touches are not known. A part that rests on itself close to a join may fall back to a narrower rounding there | None needed: the finished mesh is judged with them |
| P86 | Touches | Two places whose sides are sharp and flush, face beside face, come out unresolved: the checker cannot tell that from a passage. Rims made here are round | Make one a little wider |
| P87 | `close` | The first contact is looked for between the two places only. If the part meets itself elsewhere before that, the edit is kept and comes out invalid with `outside-place` | Widen the place it names, and run it again |
| P88 | `close` | With `detail.vertices` the mesh may change from one number to the next, so in rare cases it cannot settle | Set `detail.edge` |
| P89 | Touches | Places are outlines of the still shape, by shares of its length. A clip that changes the outline of a sheet while it folds keeps the still ones | Give the places some room |
| P90 | Pockets | The rounding of the floor keeps its radius where the outline is narrowest and is wider along the long way of an oval one | Use `rounded` for a slot with an even floor |
| P91 | Pockets | A very shallow pocket has a very tight rim, and that takes many small triangles and up to half a minute | Make it deeper, or lower `floor` |
| P92 | Pockets | How much is left is looked at behind the floor and beside its rounding, not beside the straight wall. What comes too near there is left to the checker | Move it further in |
| P93 | Squash | The outline of a pressed solid has to stay inside both sheets, also where it only swells beside the flat place | Make the sheets wider |
| P94 | Squash | The solid swells by the same share on every side and never slides or tilts. A sheet may have no relief or hole anywhere, also away from the solid | Issue 35 |
| P95 | Squash | A copy of a row cannot be pressed, as rows grow on something | Copy the solid by hand |
| P96 | Band | A clip keeps the triangles of the still, with spare rows for 60 degrees more turn on each support. Where the band comes to lie on much more of a support than that, the two meshes cross and the clip is refused | Take a still in which it lies on more |
| P97 | Band | At most a full turn round a support, and one plane for all of it. It keeps 0.012 mm off every support for the flat triangles of both | Issue 34 |
| P98 | Band | A support in the way that is not listed is found by the checker, without a word about the route | List it, or move it |
| P99 | Rings | Bones along a ring start and end at its seam, so a clip that bends a ring with something grown on it can be refused with `bones-stray` | Move it as a whole, or let it stand free |
| P100 | Rings | Hollow rings, rings on a parent, and strips and bands over a ring are refused | Two tubes that meet, or patches |
| P101 | Folds | In a clip a crease keeps the mesh rows of the design, so one whose place or thickness moves is only as sharp as those rows allow | Let the rows of a clip follow its creases |
| P102 | Folds | A coarse mesh cuts the corner of a tight fold, which `walls` counts as wall that is lost | Give more vertices, or a lower `keepWall` |
| P103 | Mesh by error | The blend of a join keeps its own mesh, so `detail.error` does not hold it to the error | Split blends too, or give joins a wish |
| P104 | Mesh by error | Named places and tight outlines ask for more triangles than a count would; a strip of three turns took about 40 s at 0.075 mm on 4 cores | Measure the error itself instead of going by curvature |
| P105 | Seals | A gap below about 0.000002 mm counts as closed, and `roomMm` is measured straight off the surface along the way, so it can be more than the narrowest passage | Search the widest way through |
| P106 | Seals | A rounded rim touches along a line too narrow for a rule with the usual 15 degrees, so its rule needs `facing: 30` or a fine mesh | Flat rims |
| P107 | Material | Rims and the blends of joins are not compared with rest; a full part with something grown on it has no volume to compare | Give blends a rest place |
| P108 | Material | The volume is that of the mesh, which cuts the corners of tight curves: 1.6% too low for five tight waves at 12,000 vertices | Add what the curves hold |
| P109 | Exact clips | The wall of an opening in a part that bends goes along with the faces beside it, where the still design would cut it anew, and a part may not slide along what it grows on | Pose the wall by its own shape |
| P110 | Pockets | `least` is held by the builder on the bare part: another hole or pocket nearby is only noticed when the two run into each other, and the checker doesn't measure it again | Measure the wall between linings on the finished mesh, in `passage` |
| P111 | Pockets | A tight `round` (0.5 mm) on a deep pocket takes half a minute and can end undecided at the rim, plain ones as before | Finer rows at the rim only |
| P112 | Patches | A flap on a line is slow: a 53 mm wide, 1.2 mm thick one did not finish within 85 seconds and was undecided at its first trial; one 13 mm wide takes half a minute | Lay long straight stretches of a rounding with fewer columns |
| P113 | Patches | Where a line runs far up a rounded corner the edge of a thin flap meets the wall at a sharp angle and the rounding there can stay undecided | End the line lower in the corner, or a thicker flap |
| P114 | Patches | A part right at a crease between patches is refused, and a line that ends on the outline of a shell was not finished in 100 seconds | Join across creases |
| P115 | Rules in time | Two places that slide far over each other within one step can stay undecided between frames | Follow the place of contact instead of the pair of triangles |
| P116 | Rules in time | Contact that rests along a curved motion is slow to prove, some seconds for a step of a thousand triangles | Sort the pairs by how much each needs |
| P117 | Bands | An end held on a part may point through that part; the checker finds it, the build does not. A band hangs by a rule, not by its weight, and in one stretch only | Look along the band from the held end; share the slack among stretches |
| P118 | Soft parts | Slow: some seconds for a shape and as long again to mesh it, for every moment of a clip | Start each moment from the one before; a quicker search for the closest place on a sheet |
| P119 | Soft parts | Something much smaller than the part, thin or sharp, goes in further than the grid can follow and is refused | A finer grid only near it |
| P120 | Brush strokes | Switching a layer on, or making it stronger, is judged like any other edit: into a neighbour it gives an invalid revision and names no amount that fits | Count the strokes of a changed layer as new ones |
| P121 | Brush strokes | Smooth strokes over each other multiply the work, about ten times for each | Keep what lies under a smooth stroke on a grid |
| P122 | Brush strokes | On presets and parts that are pressed or soft there are none. On patches a path runs on one patch, though its radius reaches the ones beside it, and there is no mask | A path that names several patches, when an object needs a line longer than a patch |
| P123 | Soft parts | A pair takes 20 to 40 s to work out, and as long again for the mesh. In a clip that is so for every moment | Start each moment from the one before |
| P124 | Soft parts | Where two of them part at the edge of a tight rounding the mesh is made fine all over the contact: 3 against 1 came to 37,000 vertices before that was held back to four fifths of the places | A zone of its own along the edge of the contact |
| P125 | Soft parts | Between two soft parts the friction is made up as against rigid ones: a hold that starts anew at each step | A law of friction, with #67 |
| P126 | Soft parts | Between two soft parts pressed by about 1 to 2 mm gaps of up to 0.05 mm stay in the middle, so the area on which they lie within 0.02 mm of each other is told too small | A finer grid at the contact, with #67 |
| P127 | Bands | On a support that it crosses at a slant, or that is as round as a ball, a free band stays straight across its width: its edges stand off the support by the `edgesOff` of its notes and are longer than its middle by `edgesStretch`. A real strap would cup or lie on one edge | Let the band cup across its width as `strip` does, when an object needs a wide strap over a round shoulder |
| P128 | Bands | A free band that goes round a support once or more and comes back to the same height winds into itself. The planner says nothing, and the checker then finds `self-crossing` | Say by how much to move the ends apart, from the width and the number of turns |
| P129 | Bands | A free band lies on each part once, so a lacing that comes back to the same post is refused | Tell the beads of the first line apart by their order |
| P130 | Brush strokes | A stroke that is to fade out before a crease between patches is still counted there with a small rest of its strength when its radius reaches over it | Say in a note how much is cut off |
| P131 | Brush strokes | `flatten` on a solid that tapers fits its plane to the surface as it is, so the flat place leans with the taper | Let the plane be given |
| P132 | Brush strokes | When the mirrored copy of a stroke is what can't be made, the refusal names the stroke and not which of its copies | Name the copy |
| P137 | Seals | `seal-leaks` names the tightest place on the way out, which can be the rim of the mouth and not the damage; only the end of the line shows that | Name the place where the line comes out beside it |
| P138 | Sheets | The tip of a wide sheet with `outline: 'smooth'` and a `tipRadius` is a shallow V with a small lump in its middle (the long flap of the short pouch) | A tip that stays straight |
| P139 | Patches | Four `smooth` curves around an opening still meet in corners, so the mouth of the short pouch isn't round | One closed curve as the edge, as #51 allows, and a net around it |
| P133 | Surface detail | Uneven lines and directions that change are worked out in TypeScript. On a displace, where the shape itself needs them, that takes several times as long | Give them a twin in `native/src/field.rs` |
| P134 | Surface detail | On patches detail still stops before the edges of its patch, so one pattern doesn't run on from patch to patch | Carry addresses over smooth edges, as strokes do |
| P135 | Surface detail | `clear` goes by the places that the rules name. On a soft part that is what the recipe says and not how far it is pressed against the other | Work the pressed area out and keep clear of it by itself |
| P136 | Surface detail | `clear` says nothing when no rule names a place on the part, or when nothing of an effect is left. It doesn't hold a displace with `longer` below a gap, as its height is only known later | A note for each, and the height worked out first |

No least mesh fineness was added to the checker (the handoff's fallback). It would not catch P1: those meshes pass at fine rows as well.
