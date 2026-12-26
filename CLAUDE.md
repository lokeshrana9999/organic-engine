# Organic engine

A programmable 3D engine for plants and creatures. AI agents build through MCP; the owner watches in a local viewer.

The plan is `.claude/shipyard/plans/organic-engine.md`. Its decisions (D1 to D39) bind every change. Don't edit it above `## approval`; add deviations as one line each under `## deviations`. A change to a decision goes back to the owner.

## Rules

- `Engine-Study/` is read-only evidence. Copy code out of it into `vendor/study/`; never edit, format or run anything that writes there.
- The checker never imports solver code, and only the checker can mark a revision valid.
- The recipe is the source of truth: float64, millimetres, right-handed, +Z up. Meshes are always derived.
- Never write "valid", "passes" or a measured number into code comments or docs without the run that showed it.
- No Blender, no paid APIs, no AI auto-riggers.
- On the owner's PC, use at most 4 processor cores at a time. The engine's pools share that limit (`CORES` in `src/jobs/pool.ts`); run tests through `npm test`, which keeps to it.
- Seed all randomness. The same recipe must give the same mesh.

## Where things stand

Read `handoff/HANDOFF.md` first. Decisions waiting for the owner are in `.claude/shipyard/plans/organic-engine-deferred.md`; every agent runs on Opus (`.claude/shipyard/models.md`).

## Creature images

The owner has a phobia. Never send, attach, open or show them an image, viewer page or screen of a creature, in chat or in an app pane. Written descriptions are fine. Creature captures go in `captures/creature/` and are reviewed only by subagents. The engine and viewer themselves treat creatures like any other asset.

## Tests

Record each run as: command, exit code, tests run and failed, commit. Don't repeat a run when the code it covers hasn't changed.
