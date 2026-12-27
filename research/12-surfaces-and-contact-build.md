# Building surfaces and contact: the lean plan first

> The four lean issues below are built and merged (pull requests 42 to 45). The owner has since asked for everything in a newer document. What comes next, and what became of the issues on hold, is in [14-surface-capabilities-build.md](14-surface-capabilities-build.md).

The full specification is [11-surfaces-and-contact-spec.md](11-surfaces-and-contact-spec.md), called "the spec" here and in the issues. This file says which part of it is built first, corrects it where it is out of date, and holds the rules that every issue shares.

Read the issue, this file, `CLAUDE.md` and `handoff/HANDOFF.md`. Where they disagree: `CLAUDE.md`, then this file, then the issue, then the spec.

## what is built, and what waits

The owner wants the lean plan built first. Everything else in the spec is **on hold**: nobody starts it until the owner has been asked again and has said yes to that issue.

| Order | Lean issue (label `lean`) | Replaces, for now |
|---|---|---|
| 1, #28 | A surface may touch itself in named places, in stills and clips | S2 without gaps, seats and seals |
| 2, #29 | Holes that stop inside a part | S5 without inner profiles and adapters |
| 3, #13 | Squash, first version | S4 without a material model |
| 4, #30 | A strap over several supports, in the order the agent lists | S3 without a route search |

The four don't need each other. The order is one of priority. None needs an issue that is on hold.

On hold (label `on hold`): strict contact with no gap, measured gaps and proof that a seam is closed (#31); surfaces made of several patches (#32); curved motion (#33); route search, slack and closed belts (#34); the extras of Squash (#35); the full compression model (#36); passages with their own inner profile (#37); sculpting (#38); recipe format 2 with frozen bindings and stored evidence (#39); the two large exercises (#40).

A lean issue that turns out to need something on hold stops there and asks. It doesn't build it on the side.

## corrections to the spec

| The spec says | It is so | Do this |
|---|---|---|
| A new versioned feature set, new records and stricter readers (3, 11) | The lean plan needs none of it | Optional fields in recipe format 1. A recipe without them builds the same mesh as before |
| Two design questions need a review before same-part contact gets a verdict (1) | The owner asked for contact in named places of one part, under the existing mark | D31 and D32 are extended for that case only. The mark stays 0.02 mm. A strict contact without a gap is on hold |
| 5 s, 60 s and under 1 s are targets (13.1) | The owner dropped speed marks on 2026-12-26. The 5-minute stop stays, and a caller can raise it | Report times. No test fails on one |
| P70 to P79 are open limits (2) | P79 is answered: the checker looks for creases at the rims of holes | P61 to P78 are open |
| Controlled inner profiles, sections and perimeters are missing (2, 8) | A tube has `radius`, `oval`, `section: 'rounded'`, `roundness`, `bulge` for each side, `keep: 'outline'` or `'area'`, `turn`, `to.outline` and `hollow.wall` along its length | Extend these. Don't make a second tube |
| Curved motion needs a certificate (10) | The viewer moves every vertex on a straight line between frames, and `checkInterval` certifies those lines | Nothing is missing for the lean plan |
| The mesh is refined to rules of its own (4, 9) | The agent chooses the vertex count | Never change `detail`. Say in `notes`, or in the refusal, that a place needs more vertices |
| Triangles are cut along the border of a permitted region (5) | Not in the lean plan | A triangle that is partly outside a place has no permission. The hint says to widen the place |
| I2 exercises all seven systems (12.3) | Its text has no routing step | Settle that when I2 is taken off hold |
| Volume within 2% (12.1), and issue 13 within 0.1% | Both are meant | 0.1% for Squash, 2% for the coupled model on hold |

## rules for every issue

1. **Old recipes give the same mesh.** `test/locked/` passes with its expected values untouched. A missing new field means no effect.
2. **Optional fields, recipe format 1.** No new format, no feature list.
3. **The checker never imports solver code** (`test/check/imports.test.ts`), and only the checker calls something valid. Never loosen a check to get a pass.
4. **A new field of `CheckSubject` goes into `hashSubject` only when it is present**, so that old hashes stay.
5. **Nothing is clamped or guessed.** A refusal names the part, the place, the amount and the limit. Unresolved is never valid.
6. **General code names no object**: not leaf, stem, stalk, petal, flower, bud, seat, vein, plant, creature, body or limb, in new files, functions, fields or messages. Presets and worked examples may. "Body" as the checker uses it, for a closed mesh, stays.
7. **Tests: one ordinary case that comes out valid, and one clear refusal, for each new ability.** Where the checker changes, also a hand-made mesh with the fault, which must still fail. Other edge cases go to `.claude/shipyard/plans/organic-engine-deferred.md`, one line each, for polishing later.
8. **Any speed is fine.** At most 4 processor cores at a time. New formulas may stay in TypeScript.
9. **The agent finds it.** Help in the field definitions and `src/mcp/words.ts`, and one worked example in `src/mcp/examples.ts`, which a test builds.
10. **Randomness is seeded.** The same recipe gives the same mesh.
11. **Creature images**: never show, attach or open one.
12. `Engine-Study/` is read-only. Reuse the copies in `vendor/study/` by import or port; `npm run vendor:check` guards them.
13. Node 24 or later, `npm ci`. Before the pull request: `npm run typecheck`, `npm run vendor:check` and `npm test` exit 0. Record each run as command, exit code, tests run and failed, commit.
14. Deviations go under `## deviations` of `.claude/shipyard/plans/organic-engine.md`, one line each. Nothing above `## approval` changes.
15. One pull request for each issue, from the latest `main`.

## the lean shapes

All names are drafts. Choose a better one if needed, keep the meaning, and correct it here in the same pull request.

```ts
interface Recipe { /* as today, and */
  /** Named places on the surface of a part. */
  places?: Record<string, PlaceSpec>;
  /** Pairs of places on one part that may rest on each other. */
  touches?: { a: string; b: string }[];
}
/** Limits as in `where` of an effect, without soft edges. Left out: all of it. */
interface PlaceSpec {
  part: string;
  /** Sheets: front or back. Hollow parts: outer or inner. */
  face?: 'front' | 'back' | 'outer' | 'inner';
  along?: [number, number];
  /** Sheets: 1 is the left edge at the widest row, -1 the right. */
  across?: [number, number];
  /** Tubes and solids: degrees. */
  around?: [number, number];
}

/** Operation of an edit, the last one: moves the number at `path` until the two places first rest on each other. */
{ op: 'close', a: string, b: string, path: string, from: number, to: number }

/** In src/contract/types.ts: a place as the checker sees it. On a row of copies its id is `row/3:name`. Outlines are closed polygons in u and v of one chart; no outline: the whole chart. */
interface PlaceArea { id: string; part: string; areas: readonly { chart: string; outline?: readonly Vec2[] }[] }
interface CheckSubject { /* as today, and */ places?: readonly PlaceArea[]; touches?: readonly { a: string; b: string }[] }

/** On `hole`: how deep it goes, and the rounding between its wall and its floor. Without `depth` it goes through, as today. */
interface HoleFields { depth?: number; floor?: number }

/** On `solid`: two flat sheet parts that press it. */
interface SolidFields { press?: { plate: string; base: string } }

/** New part `band`. */
interface BandFields {
  from: Vec3; to: Vec3;
  /** Direction across the band. All of its way lies in the plane square to it. */
  across: Vec3;
  /** Supports in the order they are met. `side`: on which side of it the support lies, for someone who looks along `across`. Left is (way of the band) x `across`. */
  over: { part: string; side: 'left' | 'right' }[];
  width: number; thickness: number;
}
```
