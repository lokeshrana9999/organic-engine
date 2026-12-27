# Building the surfaces and contact spec: what every phase shares

The spec is [11-surfaces-and-contact-spec.md](11-surfaces-and-contact-spec.md), called "the spec" here and in the issues. Each phase G0 to G8 has a GitHub issue. Read the issue, this file, `CLAUDE.md` and `handoff/HANDOFF.md`, then the sections of the spec that the issue names. Where they disagree: `CLAUDE.md`, then this file, then the issue, then the spec.

## what the owner decided

On 2026-12-27 the owner chose "The full spec as written: all seven capabilities, with all proofs and test fixtures". Read with that choice, both provisional until the owner says otherwise:

- Two named places on one part may touch. This extends D31 and D32, which know only pairs of parts.
- A strict seat without any gap exists beside the resting mark of 0.02 mm. It is asked for by name. The mark itself does not change.

Proof that a seam is closed was left out of the plan of the eleven steps. The spec brings it back, as `must-seal`.

## corrections to the spec

| The spec says | It is so | Build this |
|---|---|---|
| 5 s, 60 s and under 1 s are targets (13.1) | The owner dropped them as pass marks on 2026-12-26. The 5-minute stop stays, and a caller can raise it | Measure and report times. No test fails on one |
| P70 to P79 are open limits (2) | P79 is answered: the checker looks for creases at the rims of holes | P61 to P78 are open |
| Controlled inner profiles, sections and perimeters are missing (2, 8) | A tube has `radius`, `oval`, `section: 'rounded'`, `roundness`, `bulge` for each side, `keep: 'outline'` or `'area'`, `turn`, `to.outline` and `hollow.wall` along its length | Extend these. Don't make a second tube |
| Curved motion needs a certificate (10) | Today the viewer moves every vertex on a straight line between frames (`pose` in `src/view/page/scene.ts`), and `checkInterval` certifies those lines | Straight clips stay the default. Curved ones are a new, opt-in kind (G3) |
| The mesh is refined to rules of its own (9, 4) | The agent chooses the vertex count | A rule that wants more vertices says so in `notes`, or refuses when a required feature cannot be judged. It never changes `detail` |
| I2 exercises all seven systems (12.3) | Its text has no routing step | Add one: the clamp's strap is a band laid over the flange and one guide (G8) |
| Volume within 2% (12.1) and issue 13 within 0.1% | Both are meant | 0.1% of the target for a press with one soft part (G5, part A), 2% for coupled parts (G5, part B) |

## rules for every phase

1. **Old recipes give the same mesh.** `test/locked/` passes with its expected values untouched. A recipe of format 1 is read, built, checked and stored as today.
2. **New features need format 2.** `format: 2` and `features`, an object from name to version. A reader refuses a feature it doesn't know (`unknown-feature`). Nothing upgrades a stored recipe by itself. An edit that needs a feature on a format 1 recipe is refused with the operation that turns it on.
3. **The checker never imports solver code**, and only the checker calls something valid. New checker files stay under `test/check/imports.test.ts`. The checker resolves places from `vertexChart` and `uv` itself and takes no list of triangles from a builder.
4. **A new field of `CheckSubject` goes into `hashSubject` only when it is present**, so that old hashes stay.
5. **Unresolved is never valid.** Out of budget, not found and impossible are three different answers. Only a shown contradiction is `infeasible`.
6. **Nothing is clamped or guessed.** A refusal names the part, the place, the amount and the limit.
7. **General code names no object**: not leaf, stem, stalk, petal, flower, bud, seat, vein, plant, creature, body or limb, in new files, functions, fields or messages. "Seat" in the spec is `must-touch` or "contact" in code. Mesh bodies in the checker keep their name.
8. **Tests**: every fixture the issue names, its positive case and its deliberate faults, built in code from the numbers in section 12.2 of the spec. A fault must be caught with the right code and with triangles that show it. Fixtures of the checker are built by hand and never by a solver. Other edge cases go to `.claude/shipyard/plans/organic-engine-deferred.md`, one line each.
9. **Any speed is fine.** At most 4 processor cores. New formulas may stay in TypeScript.
10. **Randomness is seeded**, by part and feature name and not by triangle.
11. **Creature images**: never show, attach or open one.
12. Record each test run as command, exit code, tests run and failed, commit. Deviations go under `## deviations` of the plan, one line each. Nothing above `## approval` changes.
13. `Engine-Study/` is read-only. Reuse the copies in `vendor/study/` by import or port. `npm run vendor:check` guards them.

## words

| Word | Means |
|---|---|
| place | a named piece of a part's surface, given by its rest coordinates |
| rule | what two places may, must or must not do to each other |
| binding | the frozen triangles and addresses that every pose of one design shares |
| band | a flexible strip with set length that passes over several supports |
| patch | one sheet-like piece of a surface made of several |

## shared shapes

Names are fixed here so that phases fit together. A phase that has to change one changes this file in the same pull request and says so in the issues that use it.

In the recipe, format 2:

```ts
interface Recipe2 extends Omit<Recipe, 'format'> {
  format: 2;
  features: Partial<Record<Feature, 1>>;
  places?: Record<string, PlaceSpec>;
  rules?: Record<string, RuleSpec>;
}
type Feature = 'patches' | 'places' | 'curves' | 'bands' | 'press' | 'pockets' | 'strokes';

/** The limits are those of `where` in effects, without the soft ones. Borders belong to the place. */
interface PlaceSpec {
  part: string;
  face?: 'front' | 'back' | 'outer' | 'inner';
  along?: [number, number];
  /** Sheets: shares of the widest half width, 1 the left side, -1 the right. */
  across?: [number, number];
  /** Tubes and solids: degrees. */
  around?: [number, number];
}

interface RuleSpec {
  a: string;
  b: string;
  relation: 'excluded' | 'near' | 'may-touch' | 'must-touch' | 'must-seal';
  /** mm. excluded: [least]. near: [least, most]. */
  gap?: [number] | [number, number];
  /** must-touch and must-seal: the least area in mm2, or the least share of the smaller place. */
  cover?: { area: number } | { share: number };
  /** must-seal: the box it is tested in, and a point on each side of the seal. */
  chamber?: { min: Vec3; max: Vec3; from: Vec3; to: Vec3 };
  /** Clip id and seconds in which the rule holds. Outside them the pair is excluded. Left out: always. */
  during?: { clip: string; from: number; to: number };
}
```

In `src/contract/types.ts`:

```ts
/** A place as the checker sees it: rectangles in the charts of one part. Rectangles may wrap on a periodic axis (from > to). */
interface PlaceRegion { id: string; part: string; regions: readonly Region[] }
interface PlaceRule { id: string; a: string; b: string; relation: RuleSpec['relation']; least?: number; most?: number; area?: number; share?: number; chamber?: { min: Vec3; max: Vec3; from: Vec3; to: Vec3 } }
interface CheckSubject { /* as today, and */ places?: readonly PlaceRegion[]; rules?: readonly PlaceRule[] }
```

New items of a report, only there when the subject has what they judge: `places` (G2), `curve` (G3), `patches` (G1), `volume` (G5), `sections` (G6). Each issue of an item that belongs to a rule names the rule's id in its message.

```ts
/** Evidence that travels with a revision. `scope` says in words what was and was not shown. */
interface Evidence {
  recipe: string; binding: string; geometry: string; motion?: string; policy: string;
  checker: string;
  results: { property: string; outcome: CheckItem['outcome']; lower?: number; upper?: number; unit?: Issue['unit']; witnesses?: number[] }[];
  scope: string;
}
/** One piece of a curved clip: a cubic Bezier for every vertex, 4 control points of 3 numbers. */
interface CurvePiece { from: number; to: number; controls: Float64Array }
```

## what may touch what

- Pairs with no rule stay as today: inside a part nothing may touch, and between parts only a declared contact may rest, up to 0.02 mm deep.
- `may-touch` allows, between its two places only, what a declared contact allows between two parts.
- A triangle has a permission only when all of it lies in the place. The build cuts triangles along the border of every place that a rule uses, so that ordinary designs have none across it. The checker refuses the permission to one that still is, and says so (`place-border`).
- Next to a permitted contact the gap falls to nothing, so a least gap is not asked for within the triangles that share a point with the permitted ones, nor along the way on the surface between two places of one part that is shorter than three times the thickness there.
- `must-touch` means coincidence: the two places lie in one plane or on conforming triangles and look at each other, over the area asked for. Overlap within the 0.02 mm of resting does not count.
- Two rules on one pair, or a rule and an older contact that disagree, are refused before anything is built (`rules-disagree`).

## which phase has which fixture

| Phase | Issue is about | Fixtures |
|---|---|---|
| G0 | contracts, evidence, fixtures | the builders of F01, F04, F05, F06, F18, F19 |
| G1 | several patches | F01, F02, F03, the identity part of F20 |
| G2 | places that touch, in stills | F04, F05, F06 |
| G3 | curved motion, rules in clips | F18, F19, F04 as a clip |
| G4 | bands over several supports | F07, F08, F09 |
| G5 | press, compression and recovery (was issue 13) | F10, F11 |
| G6 | pockets and sections | F12, F13, F14, F15 |
| G7 | strokes | F16, F17 |
| G8 | the whole | F20, I1, I2 |

The first proof of the spec, F01 with F04 and F18, is complete after G3.

Order: G0, G1, G2, G3, G4, G5, then G6 and G7, then G8. G6 without moving walls needs only G1, so it may run beside G2 to G5. Part A of G5 needs only G2.
