# First trial: all six objects with the engine as it was

2026-12-27, issue #47. Two fresh agents had only the MCP tools: no source, no docs, no mesh of their own. Each took three objects, started every one from a blank project, and tried each request of [the document](13-reusable-surface-capabilities.md). The engine was commit 6524969.

A valid revision was reached for all six. None of the six does yet what the document asks of it. The engine finds collisions well. It has no words for a seal, for contact that must be there, for soft material or for a stored length, and nine answers of its tools are wrong.

- Operations as sent, with the answers: `demos/first-trial/*.json`. `node tools/replay.ts demos/first-trial/duct.json FOLDER` sends them again and compares status, verdict and codes. `lab` and `lab2` hold side experiments for the pouch and the gasket, `budgen` the bud made of general parts. Small projects that only narrowed a fault down (`lab3`, `probe`, `mini`, `m3` to `m5`) are not recorded; what they showed is in the notes and in `test/kit/failing/`.
- Notes with every number, code and revision: `demos/first-trial/notes-*.md`.
- What went wrong, cut down to the least recipe: `test/engine/right-answers.test.ts`, since #78 put it right.

"Refused" means nothing was built. "Fails the check" means it was built and the checker objected.

## A. pouch

Waits for #51, #59, #31, #54, #55, #57 and #78 for its short form (#65), and for #70 and #71 for the rest (#73).

| Request | Today | Waits for |
|---|---|---|
| One pouch with a pocket and two flaps | Valid, one surface | |
| A1 cover the mouth | Joined flaps cover 46 of 74 mm: wider ones are refused (`beside-the-part`, `no-room-for-blend`) or unresolved (`join-unresolved`). Loose flaps nearly cover it, but then it is three surfaces | #59 |
| A1 inside apart from outside | No way to ask | #54 |
| A2, A3 longer flaps | Valid with one or both folded over. Mirroring is done by hand. No way to ask how much length lies where | #55 |
| A4 wrap a flap over a shoulder | Valid when the numbers are found by hand. It clears the shoulder and doesn't rest on it | #70 |
| A5 locked route | An added latch is found with both parts and the place (`self-crossing`, `undeclared-contact`). There is no lock as such | #66, #70 |
| A6 the way back | Only 180 to 155 degrees was certified. The rest: `bones-stray` 6.3% where 1% is allowed | #57, #70 |
| A7, A8 too little storage | Shows only as a collision with a filler that was added for it | #70 |
| A9 three leaks | All three valid, no word about a leak | #54 |
| A10 open and close | All five clips with flaps refused. A flapless mouth that is squeezed shut was certified, but it touches in the middle only: 85 mm² stay open | #57, #54 |

## B. bellows

Waits for #71, #61, #31, #50 and #78 (#74).

| Request | Today | Waits for |
|---|---|---|
| Uneven pleats | Valid with five. Six are refused with `mesh-folds`, without a place | #71 |
| Press until ridges touch | Refused before they touch: `wall-too-thick` at a crest, at 58.75 of 90 mm. In a folded sheet two ridges do touch, by `close` | #71 |
| Press and let go, repeated | Certified between 90 and 68 mm, without contact. It comes back because the shape follows from numbers; nothing springs | #67, #71 |
| Order of contact, walls during the movement | No way to ask | #61, #50 |
| Past the limit | Refused with the moment and the place, as a wall that is too thick, not as a pleat | #71 |

## C. gasket

Waits for #51 (a closed ring), #35, #36, #67, #54, #64 and #78 (#72).

| Request | Today | Waits for |
|---|---|---|
| A ring between two curved seats | A bent plate with a bore rests between two bent sheets, valid. It isn't a ring, and nothing is squeezed | #51 |
| Clamp it | Refused for a ring (`unknown-field`), a hollow solid (`press-not-alone`) and curved seats (`press-not-flat`). Moving a seat by 0.6 mm fails the check: `penetration` | #35 |
| Stiffness, both participants | No way to say it. Seats are rigid | #35, #36 |
| Wrinkles | Raised ones fail the check. Sunken ones are valid, and the channels under the seat aren't mentioned | #64, #54 |
| A notch | A groove fades out before the rim, so none went right across. Valid, no word about a leak. A seat lifted by 0.6 mm is valid as well | #54, #31 |

## D. duct

The nearest to done. Waits for #37, #50, #61 and #78 (#68).

| Request | Today | Waits for |
|---|---|---|
| Bend, taper, flatten, turn | Valid. The outside is within 0.03 mm of the perimeter asked for at five places; between them it runs smoothly | |
| Passage of 40, 55, 35, 60, 40 mm | Only the outside can be asked for. With the wall added by hand and short level ends: 39.99, 54.99, 35.00, 59.99, 39.99 | #37 |
| Change one sector, keep the perimeter | The perimeter stays, but the other three sides shrink by 13% | #37 |
| A wall that differs from side to side | Refused (`not-a-number`). Relief on one side does it | #37 |
| Through passage, blind end | Both valid | |
| Detail, then bore and wall again | The bore stays within 0.1 mm. Grooves that leave 0.03 mm of a 2 mm wall are valid without a note | #78, #37 |

## E. flower bud

Waits for #70, #71, #61, #31 and #78 (#75).

| Request | Today | Waits for |
|---|---|---|
| Petals of their own length and curl | Valid with `packed-rings`. A curl of 60 degrees on a closed petal arrives as 12 to 15, without a note | #75 with sheets of its own, #78 |
| An opening order for each petal | Only by ring; a ring for each petal works, up to six. Eight separate sheets work too, at about 170 s a build | #75 |
| Open and close | Certified | |
| Look at the layers | Cuts and distances work. `near` lists none of them | #78 |
| A petal locked across another | In `packed-rings`, one that is held is led round, and one that is trapped is refused with the pair, the amount and the second. Separate sheets are refused with the pair and the second, and never led round | #70 |

## F. folding fabric

Waits for #53, #38, #63, #31 and #78 (#69).

| Request | Today | Waits for |
|---|---|---|
| Fold an embossed sheet to 0.2 mm | Valid at 0.210 mm, found by hand in four steps. The gap can be neither asked for nor measured directly | #31 |
| A mark on the upper layer only | A stamp does it. Five cuts through the lower layer are the same before and after, to six digits | #38 for strokes |
| Unfold, finer mesh, undo, redo, open again | The mark stays on its material | |
| A mark through the other layer | From 0.23 mm on it fails the check, with the place | |
| Fold and unfold | Certified | |

## what was wrong rather than missing

Each was run again apart from the agents, on the same code. #78 put them right, and `test/engine/right-answers.test.ts` keeps each recipe. The table says what the engine answered before.

| Case | Answer | True |
|---|---|---|
| `thin-tube-wall` | Valid, no note | 0.03 mm of a 2 mm wall is left; a sheet refuses this |
| `press-from-one-side` | Valid, pressed | The upper plate is 4.5 mm above the pad |
| `distance-past-a-pad` | 0 mm | 16 mm |
| `near-leaves-out-rings` | No pairs within 1 mm | Two sheets 0.05 mm apart |
| `local-change-called-unmoved` | Not moved | Grew by 3 mm |
| `local-change-too-small` | Moved 2.08 mm | 5 mm |
| `place-counts-the-round-ends` | 0.25 lies at 12.1 mm | A station at 0.25 lies at 20 mm |
| `sheet-meets-the-far-wall` | No room for the rounding of the join | The sheet runs into the wall across from it |
| `offset-out-dropped` | 0.01 mm off | 5 mm were asked for |

Seen by the agents and listed in #78 without a recipe: half-empty pictures, a stale cut face in clips, 519,544 vertices without a note, and places where the help misled.

## what it changes in the plan

The order stands. #78 is new and comes in step 2, and #31, #37, #50, #57, #59, #65, #71, #72 and #75 say what was found. [14-surface-capabilities-build.md](14-surface-capabilities-build.md) lists the changes.

