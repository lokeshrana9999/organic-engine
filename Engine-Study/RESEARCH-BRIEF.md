# What success means

An artist should be able to describe an ambitious moving object. An agent should construct an editable first draft, inspect it, find a failure, fix a local region and hand the project to a human. After a visual edit, another agent should be able to resume from the saved project, understand the change and produce a tested variation without reconstructing the entire scene.

## Set the flagship goal yourself

Choose a subject that demands a genuine interaction among the available techniques. Give it a name, a one-sentence promise, a short visual storyboard, a failure that a static beauty shot could hide, and a way to prove the failure has been addressed. Make your choice before selecting libraries. Rate three candidates on geometric variety, coupling, difficulty of faking success, editability, generality, feasibility on a developer workstation and clarity of visual review. Explain your weighting. Include one deliberately different transfer case to expose architecture that only works for the flagship.

Aim to exercise all eight capabilities across the flagship and transfer case. Identify any capability you would deliberately defer and the experiment that would justify adding it. Do not turn this into eight disconnected demos.

## Questions the platform should answer

- Can a creator compose curved surfaces, swept volumes, thin sheets, closed solids, branches, editable details and smoothly joined transitions?
- Can an attachment, selection, painted mask or measurement retain its meaning after edits, movement, changes of resolution and partial remeshing?
- Can tightly packed components bend, slide, touch, compress and release while respecting pins, length, thickness and clearance where requested? What happens if the request is impossible?
- Can large movements carry nearby flexible elements while small local controls stay independently editable? Separate rest design, pose, local control, corrective deformation and contact response.
- Can a user inspect the real evaluated geometry from different angles, cut through it, compare revisions, locate broken constraints, save a variant and undo a change?
- Can an agent work without a viewport, request only the evidence it needs and recover from mistakes without corrupting a valid project?

## Design freedom

Choose the target platform, implementation languages, representations and numerical techniques after research. Assume a Windows developer workstation for the first local experience. Explain hardware assumptions, CPU-only behavior and any optional acceleration. Preserve a viable offline path for editing and validation. Treat interoperability, licensing and maintainability as design constraints. Prefer the smallest foundation that supports the chosen goal and a second application.


# Prior experiments and unresolved questions

Eight independent prototypes explored different parts of the problem. These are engineering leads. Check the original evidence labels before drawing conclusions. Archived reports document a previous environment and do not imply access to the source trees. No experiment was rerun for this pack.

| Study | Technical contribution | Question for a general engine |
|---|---|---|
| Botanical Surface Sculptor | Rest coordinates, masks, branching patterns, layered displacement and repeatable seeds | How are displacement budgets communicated to contact and refinement? |
| Clay Workbench | Surface-local brushes, anchors, adaptive refinement and transfer | How do edits survive remeshing without jumping across close surfaces? |
| Duct Routing Studio | Arc length, moving frames, section perimeter, offsets and self-crossing checks | How are independent shape targets maintained as anchors move? |
| Flower Bud Simulator | Packing, spatial acceleration, collision inspection and ordered motion | Can local packing rules generalize to arbitrary neighbors? |
| Gasket Closure Bench | Paired interfaces, gap measurements, interval checks and closure assessment | How can designed contact be distinguished from unwanted overlap? |
| Leaf Curling Studio | Bend, roll, length-preserving paths and obstacle clearance | How does a route react to multiple moving obstacles? |
| Socket Designer | Loop correspondence, boundary pinning and tangent transitions | Can two editable components share a true join while retaining identities? |
| Soft Material Compression Studio | Bounded compression, volume checks and local response | Which methods require closed solids, and how should thin sheets be handled? |

## What happened during composition

A later exploratory assembly combined several techniques in a moving structure. It used a common support, material addresses, a joined curved passage, layered flexible strips, patterned relief and local compression. Treat the following as qualitative lessons from its reuse notes.

1. Adding relief after packing could invalidate clearances. Reserving space early helped. A constant worst-case allowance may waste space. Compare local bounds, adaptive sampling and re-solving after detail.
2. Joining the passage before detailing avoided obstructing the transition. Test misaligned seams, unequal loop counts and pose changes.
3. A length-preserving curl cleared a specific obstacle arrangement. A reusable route planner must also handle moving neighbors, blocked paths and reversal.
4. A closed support pad could be compressed locally. The assembly did not demonstrate two-way feedback from packed sheets into the adjacent supports. Make that distinction measurable.
5. Surface-addressed strokes survived density changes on a frozen layout. This does not prove transfer after arbitrary topology changes.
6. Separately implemented checks looked at exported geometry. Keep an independent way to challenge solver claims with deliberately broken examples.

## Evidence reading order

1. IMPLEMENTATION-AUDIT.md defines the historical evidence labels and test environment.
2. ALGORITHM-INVENTORY.md describes reusable functions, assumptions and limits.
3. COMBINATION-STUDIES.md records interactions that worked or failed.
4. MISSING-CAPABILITIES.md ranks unresolved questions in the earlier study.

The original projects are included under projects/. The previous experiments/work/ tree consisted of scratch copies. Use the matching project under projects/ to inspect a referenced file. Paths to local caches and original scratch environments are historical. Use them to identify experiments to reproduce later. Distinguish the original observations from proposed benchmarks and newly verified external research.


# Requested research report

## 1. Decision and benchmark

Lead with a concise recommendation, the flagship you chose, what a successful demonstration would look like and what would make you abandon the approach. Include the candidate comparison, second use case and a mapping of all eight studies to observable tests.

## 2. External research

Investigate relevant examples from parametric CAD, procedural modelling, mesh processing, rigging, deformable simulation and programmable 3D tooling. Possible starting points include Houdini, Blender, Open CASCADE, CGAL, OpenUSD, SOFA, Taichi, Warp and the official MCP specification. Choose the sources that actually resolve the important decisions. Check current versions, maintenance, licensing and deployment requirements using primary sources. For each adopted idea identify what the source demonstrates, which assumptions transfer, where it breaks and whether to reuse code or only the principle. Include direct links, dates and uncertainty. Do not count two wrappers of one solver as independent evidence.

Compare a custom kernel, existing libraries with a custom layer, extension of an existing authoring environment and a hybrid. Evaluate a minimal integration of existing tools as the baseline. Give a reason to reject each alternative, a reason it might win and sensitivity to changed priorities.

## 3. Proposed architecture

Draw the module boundaries and data flow in a text diagram. Specify the source of truth, stable identifiers, coordinate frames, units, graph evaluation, invalidation, transactions, undo, cache keys, deterministic randomization, versioning, migration and interchange. Discuss where a single representation is adequate and where multiple representations need explicit conversions with error bounds.

Trace an edit from request through evaluation, contact, local deformation, refinement, independent checks, preview and export. Explain how convergence, impossible constraints, approximation and stale results are reported. Include one case where two solvers disagree and a strategy for resolving it.

## 4. Developer and agent experience

Show equivalent illustrative requests via a direct library API and MCP for the same operation. Include a short transcript of a fresh agent discovering capabilities, selecting a semantic region, making a reversible change, inspecting a section, reading a witness, repairing the issue and saving a revision. Distinguish proposed API syntax from existing tools. Sketch schemas for a successful result and a structured failure.

Address scoped filesystem permissions, safe handling of untrusted project metadata, session isolation, concurrency, cancellation, resource limits, reproducible scripts, version conflicts, rollback and large mesh transport without placing vertex arrays in chat. State how the editor and a headless client can compare observations of the same revision.

## 5. Milestones and proof

Identify the smallest combined experiment that could disprove your central assumption. Include an order of work, dependencies, reusable components, unknowns, alternative routes, approximate effort ranges with assumptions, and a stop or proceed rule for each milestone. Identify work that can safely wait.

Provide a verification matrix with inputs, expected behavior, metrics, units, tolerance rationale, negative controls, evidence artifacts and human visual checks. Cover geometry validity, attachment continuity, response to movement, replay at two resolutions, contact versus penetration, failed edits, persistence, round trips and performance. Separate sampled motion from continuous guarantees. Clearly label proposed performance budgets versus measured results.

Finish with a one-page first experiment brief that a different agent could implement later without the original conversation. The report should still be useful if the conclusion is to build very little custom software.
