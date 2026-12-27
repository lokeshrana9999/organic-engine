<!-- Notes of the agent that built these three, as it wrote them. Times are rough: two agents shared the machine. The summary is research/15-first-trial.md. -->
# Pouch, bellows, gasket: trial through the MCP tools only

"Measured" = a number the engine returned. "I think" = my reading. Times are wall time on a shared 4-core machine.
Experiments that would have disturbed the three objects were done in extra scratch projects: `lab` (branches `main`, `purse`), `lab2`, `lab3`.
The session was interrupted once near the end; the server and all revisions survived.

Asset folders: `{pouch,bellows,gasket,lab,lab2,lab3}`

| Object | Final best valid revision | Note |
|---|---|---|
| pouch | `2e5ccd72efca` (branch main) | both flaps folded and touching; contains a loose "filler" used for A7. `6425d027ca63` is the same without it |
| bellows | `da997ae48290` (branch main) | tube with compress/release clip. Ridge contact exists only in the sheet model `8caf57331aff` (branch concertina) |
| gasket | `6caa789d4fa5` (branch main, same as `f3c7119faf20`) | plate with round bore between two curved seats |

## A. Pouch

| Request | What I did | Outcome | Code and message | Numbers | Revision |
|---|---|---|---|---|---|
| Base | Hollow tube 80 mm, rounded rectangle 36 x 79 mm, wall 2.5; side pocket with `passage`; two sheets on the inner face | Built and valid, one surface | note `vertices-missed` (25,000 asked, 39,291 made) | 34 s; wall least 2.42; flaps 1.8 mm apart | `29da2ff54a3f` |
| A1 cover the opening, flaps grown in | Flaps 64-74 mm wide, constant or widening, several depths and blends | Refused or unresolved. Best valid grown-in flaps are 46 mm wide in a 74 mm mouth: open at both ends | `beside-the-part`, `no-room-for-blend`; 64 mm built but `join-unresolved` (10.1 deg +/- 6.1) | up to 117 s per try | valid 46 mm: `4d08e02a4c8a` |
| A1 with loose flaps | `join:false`, width stations shaped by hand to the wall | Built and valid; looks covered from above | none | flap-flap 0 mm; flap-wall 0.01 mm at the back and about 0.1 mm at the ends (box 36.997 against wall 37.1). Pouch is now 3 surfaces, not 1 | `558adca9f244` |
| A1 inside separated from outside | Looked for a check | No way to say it | - | only `section` areas by hand | - |
| A2 lengthen one flap | flapA 18 -> 34 mm, bend -175 | Valid at the third working size | first `too-thick-for-bend` (clear), then `join-crease` 18.2 deg | 17 s | `c6b2c088c407` |
| A2 mirror | Swapped numbers by hand (no mirror operation) | Valid | - | 21 s | `a7b30d476ae7` |
| A3 extend both | A folded up, B folded down | Valid; storage visible only in a cut. No way to ask where the length is stored | - | contact 0.00003 mm; least flap walls 1.61 and 1.70 of 2 | `6425d027ca63` |
| A4 wrap over a rounded shoulder | Flap rises, bends 180 over the pouch rim (35 mm wide, 67 long) | Valid after several refusals. It clears the rim; it does not rest on it | `no-room-for-blend`, `beside-the-part` | 9.5 s | lab `f28cfa04ed2d` |
| A5 lock, obstruction | Loose red latch in the flap | Built, verdict fail: names both parts and place | `self-crossing`, `undeclared-contact` | 2.03 mm deep at [-23.1, 0, 79.3] | lab `0c387f0bacba` |
| A5 as movement | Latch beside the flap, flap unrolls | Refused at 1.375 s (180->100 deg) or 2.375 s (180->150), parts and place named | `self-crossing`, `undeclared-contact`, `bones-stray` | - | tests |
| A5 with the pouch's own lip | `bulge.back` -0.9 at the top | Valid; lip did not reach the flap, so nothing locked | first `wall-too-thick` | mesh jumped to 519,544 vertices, 215 s, no note | lab `a6931e8305d5` |
| A6 unlock, way back | Removed the latch | Stills at 120 and 60 deg valid, 0 deg unresolved. Whole movement refused; only 180->155 publishes | `bones-stray` (6.3%, limit 1%), `turned-triangle`; `join-unresolved` (4.8 +/- 1.5) | 87 s for the partial clip | lab `fcf78a69094b` |
| A7 too little storage | Filler solid under the fold, 60 -> 70 mm. A shelf on the wall was refused | Built, verdict fail: flapB against filler. This is a collision, not a storage check | `self-crossing`, `undeclared-contact`; shelf: `joins-too-close` (16 mm, needs 55) | 3.03 mm deep; as a clip, first at 1.25 s | `dbe1edbf60ab` |
| A8 restore room | Filler back to 60 | Valid; flap `length` untouched | - | flapB-filler 6.6 mm | `8fd7ddbbe656` |
| A9 lift one end / the other | `cup` 14 deg on one side of flapB | Valid both times; leak never mentioned | my first tries: `two-places`, `too-thick-for-bend` | end raised 2.74 mm; flap distance still reads 0 | `1a3d94c28926`, `428292f5373a` |
| A9 central slit | Hole 4 x 24 mm through flapB | Valid; leak never mentioned | - | 36 s | `3ec07fa2f64a` |
| A10 open/close clip of the flaps | 5 set-ups | All refused | `join-unresolved` (54 and 90 deg), `join-crease`, `bones-stray`, last `undecided-contact` at 0 s after 175 s | - | tests on branch `clip` |
| A10 closing edges instead | Mouth of a flapless pouch squeezed (`oval`, `bulge`, `keep: outline`), `close` then clip, twice | Valid, whole motion certified | `does-not-close` gave the least gap each time (useful) | outline 113.09 mm at mouth and body; least wall 1.07 of 1.2; 26 s | lab `2f82e0adf5bf`, clip `d6afae2816cb` |
| A10 compare lengths, walls, contact during the clip | - | No way: `measure` takes no clip or time | - | stills only | - |

## B. Bellows

| Request | What I did | Outcome | Code and message | Numbers | Revision |
|---|---|---|---|---|---|
| Base, asymmetric pleats | Tube with two added `waves` displacements | Valid with 5 pleats; 6 pleats (and a stronger skew) refused | `mesh-folds`: no place given, "use a shorter edge" did not help at 1 mm | 1.1 s; wall least 0.947 of 1 | `5b7e72e5de7f` |
| Compress until ridges touch | `close` on the length, wall 0.6 | Refused before any contact | `wall-too-thick` at length 58.75: 0.6 where 0.565 fits, at 0.19 of the length | - | - |
| Compress and release twice | 90 -> 68 mm, pleat height worked out by me to keep the wall's length roughly | Valid, certified; no ridge contact | - | 103 s | `da997ae48290` |
| Ridges really touching | Second model: one sheet with 3 uneven folds, `close` on the middle fold | Valid at -189 deg | first `outside-place` (names which place to widen; helpful) | depth 0.006; wall least 0.87 of 1 | `f59129d8e120` |
| Repeat it | Clip, twice | Valid, certified | - | 48 s | `8caf57331aff` |
| Is contact ordered? | - | No way to ask. Only one ridge pair was tested | - | - | - |
| Wall kept? | Stills | wall 0.6: least 0.543. Sheet: 0.842 open, 0.869 closed | - | - | - |
| Recovery repeatable? | Clip returns to its start value | Trivially so: shape follows from numbers, no springback is computed | - | - | - |
| Overdrive tube | 90 -> 45 | Refused; names time and place, as a wall limit, not as a fold | `wall-too-thick` at 0.625 s, 0.19 of the length | - | test |
| Overdrive sheet | -189 -> -215 | Refused; names time and places | `outside-place`, `penetration` 0.499 mm at 0.625 s | - | test |

## C. Gasket

| Request | What I did | Outcome | Code and message | Numbers | Revision |
|---|---|---|---|---|---|
| Base, flat seats | Tube ring, wall 9, length 1 | Valid after correcting for rims: a tube's rounded rims stand half a wall beyond its length | first `penetration` 4.44 mm | contact 0 on both | `b0d132090865` |
| Two curved seats | Three concentric bent sheets, gasket with a 52 mm bore; radii worked out by me | Valid. Outline is a rectangle, not a round ring. Nothing is squeezed | - | rests 0.0032 / 0.0019 mm deep; 60 s | `f3c7119faf20` |
| Really clamp it | `press` on a ring, on a hollow solid, between a curved and a flat sheet | Refused each time | `unknown-field`, `press-not-alone`, `press-not-flat` (10 deg, limit 0.01) | - | - |
| Clamp by moving a seat 0.6 mm | upper down, then lower up | Built, verdict fail; gasket does not give | `penetration` | 0.602 mm both ways | dry runs |
| Stiffness | field `stiffness` | No way to say it | `unknown-field` | - | - |
| Loading side | Flat plates and a full pad with `press` | Valid; the pad does not recentre | `pressed` note | see below | dry runs |
| Measure both participants | `press` note, volumes, `validate` | Pad and contact areas measured. Seats are rigid | - | 768.9 mm2 each side at 23.1% | dry run |
| Wrinkles raised 0.3 | relief noise | Verdict fail | `self-crossing` (14,795 and 17,174 pairs) | - | dry run |
| Wrinkles sunk 0.3 | 16 rings across the upper face | Valid; channels under the seat never mentioned | - | least 3.74 of 4; distance still 0 | `7c14ff42561b` |
| Notch across the ring | Groove line; hole near the edge refused | Valid, but the groove mostly fades out: it exists at the outer edge only, so no through-notch was made | note `relief-faded` 88%, then 62%; hole: `joins-too-close` | least 2.33 of 4 at the edge | `8a14fc1ff9aa`, `e78c7413531d` |
| Is the leak named? | Same | Not named. A full seat gap is not named either | - | upper seat lifted 0.6 mm: distance 0.56, valid | `787cc1d6eb24` |

## Called valid but wrong or misleading for the request

1. **One-sided "press".** The upper plate hangs 4.50 mm above the pad, yet the pad is flattened 11.5% and the note says it "lies flat against 'upper' over 0.0 mm2". Verdict valid. lab2 `31fadf89a066`.
   With both plates shifted 3 mm the same thing happens at 34.6%: 0.0 mm2 on one side, 1692.4 on the other.
2. **Leaks.** Slit, lifted end, lifted seat, sunken wrinkles: all valid without a note. "Valid" does not claim a seal, but nothing warns that it doesn't.
3. **`close` on the pouch mouth** stops at the first touching point. The two ends stay wide open: at z = 79.5 the inside still has 85 mm2. lab `2f82e0adf5bf`.
4. **Resting parts that rest on nothing.** With `join:false` at an angle the flap's foot stands well off the wall; the 0.01 mm gap of the A1 flaps is also accepted. No `stands-alone` note, because `on` is set.
5. **Volume.** Bellows wall material went 8800.6 -> 8110.6 mm3 between length 90 and 70 (dry runs). The number is reported, the change is not. My pleat heights cause it; the engine has no means to hold it.

## Defects in tools

- **`measure distance` returned 0 for two plates 16 mm apart** (lab2 `31fadf89a066`; `from` and `to` are the same point, z = 1; asked the other way round it is z = 21). After removing the pad the same plates read 16. `near` repeats the error.
- **Wrong reason in a refusal.** If a flap runs into the opposite wall, or crosses its parent farther on, the message talks about the join: `no-room-for-blend` or `beside-the-part`. Following the hint cannot help. See recipes.
- `beside-the-part` limits do not match behaviour: "reaches 23.98, limit 16.00" at length 34, while the same width at the same place is valid at length 28.
- `no-room-for-blend` always gives `observed` equal to `limit`.
- **Cut view of a clip** draws the cut face of the resting pose over the moved shape (`pic-bellows-cut-stale-section-bug.png`).
- **One camera view fills only the left half** of the sheet; the right half is white and the object is cropped. Two views fill it.
- All cut faces share one colour, so stacked parts melt together (`pic-gasket-cut.png`).
- A clip at 0 s can fail the join check (5.5 +/- 1.5 deg) on a shape whose still is valid (`dc32d0d77eb9`).
- 519,544 vertices without a note when no vertex count was set (default is about 15,000).
- `edgeMm: 256` reported for a 43,183-vertex pouch.
- The filler in that pouch is a crude octagon in cross-section, and no note says it is too coarse.
- `measure place` gives `lengthMm` 98.52 closed and 98.19 open for a folded sheet of length 100; a straight one gives 100. I think it is a sampling error, not a real length change.
- `measure thickness` "most" is meaningless for sheets (a 1.2 mm flap gave 26.9).

## Slow jobs
Plate with one hole, rounding 0.5: 68 s. Same with rounding 0.2: stopped at 120 s. Gasket edit with rounding 0.2: stopped at 300 s. Everything around joins: 10-117 s. Parts that only rest: 1-8 s. No crash of the server was seen.

## Least failing recipes (JSON ops)

Flap hits the opposite wall, reported as a join problem. Length 28 is valid:
```json
[{"op":"add","part":"body","spec":{"type":"tube","length":80,"radius":18,"hollow":{"wall":2.5,"open":"end"}}},
 {"op":"add","part":"flap","spec":{"type":"sheet","on":{"part":"body","at":0.5,"face":"inner"},"angle":90,"length":34,"width":[[0.05,10],[0.95,10]],"thickness":2}}]
```
One-sided press called valid; then `measure distance lower upper` gives 0 instead of 16:
```json
[{"op":"add","part":"lower","spec":{"type":"sheet","base":{"position":[-50,0,0],"direction":[1,0,0],"facing":[0,0,1]},"length":100,"width":[[0.05,90],[0.95,90]],"thickness":4}},
 {"op":"add","part":"upper","spec":{"type":"sheet","base":{"position":[-50,0,20],"direction":[1,0,0],"facing":[0,0,1]},"length":100,"width":[[0.05,90],[0.95,90]],"thickness":4}},
 {"op":"add","part":"ring","spec":{"type":"solid","base":{"position":[-30,0,7],"direction":[1,0,0]},"length":60,"seam":[0,1,0],"sections":[{"at":0.5,"width":50,"height":13}],"press":{"plate":"upper","base":"lower"}}}]
```
Slow hole (not finished in 120 s; with `round` 0.5 it took 68 s):
```json
[{"op":"add","part":"p","spec":{"type":"sheet","length":100,"width":[[0.05,80],[0.95,80]],"thickness":4}},
 {"op":"add","part":"h","spec":{"type":"hole","on":{"part":"p"},"radius":26,"round":0.2}}]
```

## Had no way to say
Closed/sealed, leak, inside against outside; "these must touch" (`distances` only knows "at least"); stiffness or any material; a curved or ring-shaped press; stored length; order of contacts; mirror; numbers at a moment of a clip; a lock; a notch through a rim.

## Help that misled
- `width` positions must leave out 0 and 1, while `bulge` (and other profiles) must include both. Each is only learnt from the refusal.
- "Use shorter edges" in `no-room-for-blend` and `mesh-folds` changed nothing (answer came from cache in 70 ms, or failed again).
- `openings` says a tube "is open right at its end"; the rounded rim goes on half a wall beyond it.
- "places count over the length that shows" (help) but `measure place` counts the hidden root as well: 0.2 along a flap came out outside the pouch.
- `baseRadius` 9 and 14 left the corners sharp, with no note.
- The flap widths I set exclude the rim: 73.8 gave a 75.0 mm wide part. The help does not say so for sheets.

