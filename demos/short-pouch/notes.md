# The short sealed pouch

A box shell with walls of 2 mm, a mouth in the front panel, two flaps that grow on the inside of that panel, and a storage pocket at the back. The long flap folds over the mouth and rests on the panel around it. The short one stands beside it. When the flaps get longer, their ends go into the pocket.

Issue 65 (Object A of `research/13-reusable-surface-capabilities.md`: A1, A2, A3 and A9).

- `pouch.ts` works the recipe out from its sizes.
- `settings.json`, `mirrored.json`, `leaks.json`, `opens.json`, `asymmetric.json` and `sliders.json` are the operations and answers, sent through MCP alone. `node tools/replay.ts demos/short-pouch/leaks.json FOLDER` sends them again. A pouch takes 3 to 8 minutes to build and check.

## fixed before the runs

| | |
|---|---|
| Sizes | shell 40 x 44 x 16 mm, mouth 16 x 6 mm, flaps 24 mm wide and 2 mm thick, pocket 28 x 10.5 x 14 mm |
| Controls | straight end of the long flap 4 to 16 mm, of the short flap 4 to 14 mm, and the closing of the mouth as a clip |
| Expected | every setting valid and shut; the seat covers at least 160 mm2; walls stretch and squeeze by at most 3%; each planted leak refused |
| Mesh | 8000 points asked for; the net of the shell needs more, so 5000 gives the same mesh |
| Seed | 1; nothing here is random |

## what came out

| Setting | Long / short flap, mm | Points asked | Triangles | Verdict | Seal | Seat covers, mm2 | Deepest resting, mm |
|---|---|---|---|---|---|---|---|
| A1, smallest | 4 / 4 | 8000 | 113624 | valid | closed | 193.1 | 0.0184 |
| in between | 10 / 9 | 8000 | 117356 | valid | closed | 191.7 | 0.0184 |
| A2, asymmetric | 16 / 4 | 8000 | 115340 | valid | closed | 189.9 | 0.0184 |
| A2 mirrored | 16 / 4 | 8000 | 115168 | valid | closed | 189.9 | 0.0184 |
| A3, largest | 16 / 14 | 8000 | 118240 | valid | closed | 189.9 | 0.0184 |
| A1, finer | 4 / 4 | 75000 | 144888 | valid | closed | 194.6 | 0.0184 |
| A1, finest | 4 / 4 | 110000 | 203626 | valid | closed | 195.9 | 0.0184 |

From the shortest to the longest flap the covered area changes by 1.7%, and from the coarsest to the finest mesh by 1.5%. No verdict changes. The mirrored pouch, turned over and laid on the first, differs by at most 0.0000054 mm on the exact surfaces (0.01 mm allowed). The meshes themselves are not mirror images.

**A3, material in the pocket.** `measure` of the box around the pocket: 4.0 mm of the long flap and 3.0 mm of the short one lie in it, as long as at rest.

**A9, three leaks.** Each on A1, each refused with `seal-leaks`:

| Damage | The way out runs | Tightest room, mm | Other findings |
|---|---|---|---|
| edge at +x lifted 0.4 mm | through the mouth and out at the +x edge | 0.0006 | the seat covers too little; wall stretched and squeezed |
| edge at -x lifted 0.4 mm | through the mouth and out at the -x edge | 0.0001 | the same |
| slit of about 10 x 2 mm over the mouth | through the mouth and out at the slit | 0.0035 | none |

The place that the message names is the tightest one on the way, at the rim of the mouth, and not the damage. The damage is at the end of the line in the report.

**Opening and closing.** The long flap swings 12 degrees off the mouth and back. Between its frames the checker proves the whole movement.

| Clip | Setting | Frames | Whole movement proven | Seat holds until, s | and again from, s |
|---|---|---|---|---|---|
| `opens.json`, 5.4 s | A1 | 47 | yes | 1.114 | 5.190 |
| `asymmetric.json`, 1.2 s | A2 | 13 | yes | 0.244 | 1.179 |
| `settings.json`, 1.2 s | A3 | 13 | yes | 0.244 | 1.179 |

**Sliders.** `sliders.json`: the length of each flap, over the whole range. Nine mixes were tried, none narrowed. Positions between are checked in the viewer when picked.

## known limits

- The tip of the long flap is a shallow V with a small lump in its middle, and the mouth has four corners where its sides meet.
- A pose is worked out from the recipe, so loading and releasing again gives the same shapes. No springback is computed.
- The supports of the flaps here are flat.

