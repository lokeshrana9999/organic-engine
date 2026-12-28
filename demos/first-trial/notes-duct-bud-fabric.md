<!-- Notes of the agent that built these three, as it wrote them. Times are rough: two agents shared the machine. The summary is research/15-first-trial.md. -->
# Trial report, desk 2: duct, bud, fabric

Everything went through the MCP tools. "at" is the engine's place along a part. P is perimeter in mm, A is area in mm². Side projects used only for reproductions: `probe`, `mini`; bud from general parts: `budgen`.

| object | asset path | best valid head |
|---|---|---|
| duct | duct | bbb048ee268e (exact perimeters: c47e56eef942) |
| bud | bud | 18bbec4a7afd (with clip); own opening order for each petal: b59d0d2942cc |
| bud from general parts | budgen | 49d7bfbccb8b (restored from bff94849b860, with clip) |
| fabric | fabric | 843605396469 (with clip) |

## D. Duct

| request | what I did | outcome | code, message | numbers | revision |
|---|---|---|---|---|---|
| simplest | hollow tube 80, r 10, wall 1.5, both ends open | valid | - | bore P 53.386 (exact 53.407); stands from z -0.75 to 80.75, so 81.5 long because the rim rounding is added outside the asked length | 602689203490 |
| bend, taper, flatten one section, rotate another | radius 12 to 8, oval 2 at 0.5, turn 60° from 0.8, bend 60° | valid | - | outer P asked/got: 0: 75.398/75.377; 0.25: 69.115/69.090; 0.5: 96.884/96.860; 0.65: 77.806/77.784; 0.8: 72.840/72.816. In between it runs smoothly (0.42: 80.09, 0.57: 87.92), no swing seen | caaac7137a9b |
| passage P 40, 55, 35, 60, 40 | there is no field for it: only the OUTSIDE is asked for. r = P/2π + wall | valid, ends off | - | got 40.61, 54.97, 34.98, 59.97, 40.67. The ends are 1.5% large, because the wall is square to a sloping outside | a17ea7f57f68 |
| same, second try | short level stretches at both ends (0 to 0.03, 0.97 to 1) | valid, met | - | 39.99, 54.99, 35.00, 59.99, 39.99 | c47e56eef942 |
| change one sector of one section, keep its perimeter | section rounded, keep outline, bulge.left 0.5 at 0.5 | valid; perimeter kept, but not only one sector changes | - | outer P 44.435 to 44.420, bore 34.981 to 34.988. Left side 7.07 to 9.22, but front, back and right all shrink 7.07 to 6.15 (-13%) | 6db5b01cc2ed |
| same without keep | keep none | valid | - | outer P 51.00, so `keep` does the work | a9f42e96ad7e |
| stronger sector | bulge -0.6 and 2 | valid | - | outer P 44.457 and 44.412 | e2b327244c8a, 54b260e09274 |
| wall different from side to side | hollow.wall {left, right} | refused | not-a-number: must be a number | wall varies only along the length | - |
| same, by relief | relief 1.2 on around [45, 135], outside, then face inner | valid | - | outside: bore 31.84 unchanged, outer P 45.96; inside: outer unchanged, bore 31.33 | c4d1c160af8e, 81f79216dfb6 |
| through passage | open both | valid | - | two outlines at every place | all above |
| blind end | open end | valid | - | closed floor, one outline in the long cut; the round end is added outside the asked length | d74ce2beed26 |
| surface detail, recheck | 10 grooves 0.8 deep, wall 2 | valid | - | least wall 1.213; bore P at 0.25/0.5/0.75: 51.12/31.38/56.09 (before 51.10/31.33/56.06) | 611915b1649e |
| wall too thin, grooves | depth 1.5, 1.9, 1.99 in a 2 mm wall | **valid, no note** | - | least wall 0.511, 0.117, **0.026** | afbc74c5efb2, 1d7bd949ab72, 2774c03c0245 |
| grooves through the wall | depth 2.1, 2.5, 4 | verdict fail | self-crossing, self-touching: "4985 pairs of triangles pass through each other" | does not say that the groove is deeper than the wall, no hint | 695a14775b78, 2e42dafc0fa8, bc554df7ca45 |
| thin wall by number | wall 0.3, 0.05, 0.02 | valid | below 0.02: out-of-range | least 0.291, 0.048, 0.018 | cd5ed12889cc, 9939f169d4ff, dccff8f352be |
| wall too thick | wall 8 and 6.9 | refused | wall-too-thick: at most 6.361 mm fits at 0.50 | clear message | - |
| all together | 120 mm, bend 80, taper, flat, turned, thicker left side, 14 grooves | valid | - | least wall 1.195 | bbb048ee268e |

## E. Bud

| request | what I did | outcome | code, message | numbers | revision |
|---|---|---|---|---|---|
| simplest | stem and `flower`, opening 0.3 then 0 | valid | - | 6.9 s, 2.9 s | b7d11bc65dd5, 7a9eebd60e98 |
| own length and curl on `flower` | `single` | no way to say it | unknown-field | the hint lists the fields but does not point to packed-rings | - |
| own length and curl | `packed-rings` with `single` | valid at 0, 0.3, 0.6, 1 | - | lengths asked/got (open): 29.75/29.70, 38.5/38.67, 40.25/40.21 | 7b79ac4c9f59 to 4b34ec1c8910 |
| does the curl arrive | curl 60 and -60 on one petal | valid, short without a note | - | open: about 45 and 53° at the tip; closed: +60 gives about 12 to 15°, the same with hold 1; -60 gives about 6° without hold, 64 with | 0792a2d88f1b, 84ec4a134a45, 0900307880f6 |
| own opening order | single.start, single.opening | no way to say it | unknown-field | order is only by ring | - |
| own order, work-around | six rings of ONE petal, each with start and curve | first try refused, narrower valid | crossing: "R5P0 and R5P0 cross at 0% of the length" | at most 6 petals this way (limit of 6 rings) | 6c58efd67f8a |
| open and close as a clip | opening 0, 1, 0 in 4 s | valid, certified share 1 | - | 33 frames, 27 s and 29 s | b59d0d2942cc, f04b2a802406, 18bbec4a7afd |
| inspect the layers | level cuts, distances, pictures | separate outlines everywhere looked at | - | nearest neighbours 0.052 mm; `near` says none (see below) | 5c02bd07ea6c |
| lock an outer petal, inner ones open first | rings[0].start 0.6 | **refused and explained** | tip-trapped: "R5P0 and R0P0 need 12.9 mm of displacement at 100% of the length; the budget is 10.3 mm". As a clip it adds "at 1.5 s" | still valid at opening 0 and 1, so the trap shows only in between or in a clip | 54badacf2aa9, cb3378df5c94 |
| lock a curled petal | hold 1, curl 60, turn up to 60 | valid, **the others go round it** | - | 0.052 mm left to its neighbours | 85cf2773fbf0, f1ed92bae587 |
| reverse the order | order R1P0 above R0P0; both ways round; one pair | refused | nesting-reversed (clear); order-contradiction (clear); tip-trapped 15.2 of 10 mm | - | - |
| general parts, joined | 5 + 3 sheets on a tube | first refused, then valid | joins-too-close: 2.2 mm apart, need 2.6 | **168 to 173 s for each build** | efd9297f74ac, 90b66fd6d2ac |
| general parts, resting | on.join false | verdict fail on the round end | penetration 0.053 mm, limit 0.02 | on the straight side the petals float 0.073 mm | e1e523fb7fae |
| general parts, clip with its own order for each petal | 8 drives, staggered | valid, certified | - | 65 frames, 132 s; overlap is only what I place by hand | bff94849b860 |
| general parts, lock one petal | inner petal p7 stays open, the outer ones close | **refused, not rerouted** | self-crossing and undeclared-contact: "Clip 'close' at 3.125 s ... p4, p7" | names pair, second and place; gives no way out. Eight other tries with p0 swayed sideways did not block anything: my geometry, the static builds agree that it was clear | f1e82fc70d7f |

## F. Fabric

| request | what I did | outcome | code, message | numbers | revision |
|---|---|---|---|---|---|
| embossed sheet | 100 x 60 x 1, slanting ribs 0.25 on the back | valid | - | V 6349.84 | bd38e38cd81e |
| fold, layers 0.2 apart | bend 180 over [0.49, 0.51], found by hand in 4 steps | valid | - | gap 0.210 mm (front faces at z 0.500 and 0.710); V 6339.90 (-0.16%) | 7448cbf60961 |
| mark of radius 5 on the upper layer only | network stamp at [0.75, 0], width 10, relief 0.8, face back, detail.edge 1 | valid | - | upper A at its middle 64.02 to 67.59 | 1d8071674eda |
| lower layer keeps its data | cuts at x = -40, -27, -25, -20, -10 before and after | the same in every printed digit (6 figures), with detail.edge set | - | e.g. P 123.091, A 64.041 both times. Compared by cuts, not vertex by vertex: no tool gives vertices | 52d0caf2552b, 1d8071674eda |
| unfold | amount 0 | valid, mark on the same material | - | bump from x 20 to 30, highest at 25 = 0.75 of the length | 724d649cf77c |
| finer | detail.edge 0.6 | valid, mark stays | - | 17,149 to 46,400 vertices; A at 25: 67.58 to 67.83 | 18cc4b76194b |
| undo, redo, reopen | 3 back, 3 on, open_project | exact | - | same ids, same numbers. Reopened without restarting the server, so that says nothing about a restart | 18cc4b76194b |
| refold when fine | amount 180 | valid | - | mark on the upper layer | 3f6cf2e7146f |
| mark through the other layer | front face, 0.1 to 5 mm high | up to 0.207 valid, from 0.23 verdict fail | self-crossing, self-touching, part and place given | correct against the 0.210 gap; no "too high by" and no hint | 1538f8c21991, 82fe5e3357f4, 17467924e8cf |
| mark sunk through its own layer | back, -1.5 | refused | relief-through: "nothing left of its 1.000 mm" | clear | - |
| mark by displace | 0.8 and -0.8 | towards the lower layer: fail; away: valid | self-crossing | - | 0e4af6d62fd0, f494663c0b7b |
| fold and unfold as a clip | 180, 0, 180 in 4 s | valid, certified share 1 | - | 33 frames, 52 s | 843605396469 |
| fold too far as a clip | to 186° | refused | self-crossing at 0.25 s | - | - |

## Called valid but wrong or misleading

1. **A tube wall with 0.026 mm left is valid without a note.** On a sheet the same groove is refused (relief-through, a tenth has to stay). The guard is missing for `hollow`, and there is no way to ask for a least wall.
2. **"unmoved" is false.** A local displace of 3 mm puts the tube under `unmoved`, which the help says means unchanged to 1e-6 mm. The section went from r 10 to 13. `movedAtMostMm` is also too small for local changes: a radius change of 5 mm is given as 2.08; a bulge that moved the side by 2.15 mm as 0.0255. My guess is that a few fixed places are sampled. An all-over displace of 5 mm is given correctly. Relief never counts; the help says so in half a phrase ("relief left out"), but the part still appears under `unmoved`.
3. **`near` leaves out petals of one part.** R0P0 and R0P1 are 0.043 mm apart, joined false, and `near` within 1 mm gives an empty list. The help says "every pair of unjoined parts".
4. **`at` means two things.** In the recipe's stations and effects it is a share of the length. In `on.at`, measure and section it is a share of the outline including the round ends. On a closed 80 mm tube at 0.25 is z 12.1, not 20. On a solid with a 20 mm section set at 0.25, section at 0.25 gives P 50.04 at z 11.7; the asked 62.81 is at z 20. So a comparison of asked and achieved looks like a failure when it is not. Tubes open at both ends agree to about 0.16 mm.
5. **`base.position` out is dropped when join is false.** 5, 0 and -3 mm give the same place, without a note. Sideways and along do work.
6. **"greatest wall" is of no use on hollow parts:** 20 to 56 mm for a 2 mm wall. When a groove has gone through the wall, `leastMm` is still a small positive number.
7. **lengthMm:** 100 for an 80 mm closed tube; 98.4 for the 100 mm sheet once folded, because the "middle" of a sheet is its front face.
8. **distance of a part to itself** answers 0 mm rather than refusing or giving the gap between its layers.

## Least failing recipes

```json
{"1 thin wall called valid": [{"op":"add","part":"t","spec":{"type":"tube","length":80,"radius":10,"hollow":{"wall":2,"open":"both"},"effects":{"g":{"do":"relief","amount":-1.99,"field":{"make":"rings","count":4}}}}}],
 "2a unmoved (two edits)": [[{"op":"add","part":"t","spec":{"type":"tube","length":80,"radius":10}}],[{"op":"set","path":"parts.t.effects","value":{"d":{"do":"displace","amount":3,"where":{"along":[0.45,0.55]}}}}]],
 "2b moved 5, says 2.08 (second edit)": [{"op":"set","path":"parts.t.radius","value":[[0,10],[0.45,10],[0.5,15],[0.55,10],[1,10]]}],
 "3 near is empty; ask near within 1 and distance r/R0P0 r/R0P1": [{"op":"add","part":"r","spec":{"type":"packed-rings","opening":0,"rings":[{"count":5,"length":30,"width":[[0.1,8],[0.5,18],[0.9,4]]}]}}],
 "4 section at 0.25 gives P 50.04, not 62.8": [{"op":"add","part":"s","spec":{"type":"solid","length":80,"sections":[{"at":0.25,"width":20,"height":20},{"at":0.75,"width":30,"height":30}]}}],
 "5 out ignored": [{"op":"add","part":"t","spec":{"type":"tube","length":80,"radius":10}},{"op":"add","part":"s","spec":{"type":"sheet","on":{"part":"t","at":0.5,"join":false},"base":{"position":[5,0,0],"direction":[1,0,0]},"length":30,"width":[[0.1,6],[0.9,6]]}}],
 "6 slow join, 30 s": [{"op":"add","part":"g","spec":{"type":"tube","length":40,"radius":9}},{"op":"add","part":"p","spec":{"type":"sheet","on":{"part":"g","at":0.5},"angle":55,"length":30,"width":[[0.02,2],[0.5,12],[0.95,3]],"thickness":0.5}}]}
```
7. Half-empty picture: `render` with one view at 1400x1000 (or 1000x700) leaves the right half white; so does `section` with a picture. 1000x1000 is fine.

3, 4 and 5 were run alone in new projects (`m3`: near empty, distance 0.049 mm; `m4`: P 50.05 at z 11.7; `m5`: start at x -10.41, 0.41 mm off the surface, though 5 was asked). 1, 2 and 6 were run in `mini`, with leftovers removed in the same edit.

For 6 the time goes with the width at the root: 2 mm 30 s, 2.2 mm 22 s, 3 mm 8.5 s, 4 mm 4.7 s, 5.2 mm 5.0 s. Building the same join a second time took 0.6 s, so it seems to be kept.

## Had no way to say

- The passage as such: its perimeter, area or section. Only the outside can be asked for.
- A least wall, or a wall that differs around the section (only by relief).
- One sector alone: `bulge` has four fixed sides, and `keep` pays for it with all the others.
- An opening order for each petal inside a ring, and separate petals in `flower`.
- The gap between two layers of one part, neither to ask for nor to measure. `close` goes only to contact, not to 0.2 mm.
- A mark at a point in space ("on the upper layer here"); it has to be worked out as a place on the flat sheet. That is also why it stays put.
- Exact data of one layer, to prove that nothing changed.

## Help that misled

- Stations: a tube profile must run from exactly 0 to exactly 1 (`bad-profile`), a sheet width must leave both out (`bad-profile`, "positions must rise and lie between 0 and 1, both left out"). The two are shown side by side in the same style.
- `at` is explained as "0 its start and 1 its tip" everywhere, with no word on the round ends.
- "`set` a whole part" is refused; remove and add in one edit works, but history then says "Removed duct, added duct".
- `hold` 1 "the others go round it" does not say that the petal itself can still lose most of its curl.
- `stands-alone` is given for the second and third loose petal, not for the first.

## Job time

Builds mostly 0.3 to 7 s. Exceptions: sheets with a 2 mm root joined to a tube: 22 to 30 s for one, 53 s when two more were added, about 170 s for eight. Clips 27 to 132 s. Another agent shared the machine, so take these as rough. No crash, and err.log is empty.

