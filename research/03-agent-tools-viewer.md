# 03: Agent tools for 3D, MCP layer, live viewer, revision model

Date checked for every source unless stated otherwise: 2026-12-25.
Method: web search and page fetch only. Nothing installed, downloaded or run.
Labels: **[measured]** = a number from an experiment in the cited source; **[claim]** = the source asserts it without a controlled measurement; **[unverified]** = not confirmed from a primary source.
Caveat: page fetches go through a summarising reader, so exact wording/numbers should be re-checked before being quoted onward.

## 1. Existing MCP servers and agent tools for 3D

### 1.1 Blender, community: MCP for Blender (formerly blender-mcp)
Source: https://raw.githubusercontent.com/ahujasid/blender-mcp/HEAD/README.md
- 14 tools: one `execute_blender_code` (raw Python), one `look` (viewport/camera/multi-angle sheet/animation strip), one `get_scene_info` (compact, one line per object, drill-down), rest are asset/generation services.
- Add-on opens a TCP socket (localhost:9876) inside Blender; separate MCP server process.
- State/undo: no undo system described; docs tell users to save first.
- Licence: GPL-3.0-or-later from 2.4.0 (MIT up to 2.3.4). Minimal anonymous usage record on by default; content only on opt-in.
- Weaknesses (own README): arbitrary code, unauthenticated socket, optional `BLENDER_MCP_SAFE_MODE` script check, timeouts on complex requests, main-thread downloads freeze UI.

### 1.2 Blender, official: Blender Lab MCP server
https://www.blender.org/lab/mcp-server/ and https://projects.blender.org/lab/blender_mcp returned HTTP 403, so this is secondary.
Source: https://www.strayspark.studio/blog/official-blender-mcp-server-comparison-2026 (vendor of a competing server)
- ~26 tools: code execution, .blend/object summaries, screenshots, viewport navigation, renders, two doc searches; six `_for_cli` headless variants. GPL-3.0-or-later; Blender 5.1+; v1.0.0 2026-04-27, v1.0.3 2026-09-11. **[unverified]**
- Reported to run LLM code with no real guard; blender.org quoted as recommending a VM. **[unverified]**
- No pass/fail verification: screenshots and summaries only.

Independent test: https://www.alekseialeinikov.com/en/blog/topics/ai/blender-mcp-tested-eight-models-cost-security (single-author blog, Blender 5.3.1 background)
- **[measured]** 8 models x 2 scenes x 3 runs, script-checked (21 and 35 properties): 100/105 to 105/105 passed; median $0.0067-$1.24 and 58-400 s per scene. Failures: protruding books, board placed low, wrong rug size.
- Observation: passing all geometry checks did not give a good render.
- **[measured]** 7 of 10 harmless probes to the server succeeded (read outside project, write/delete, spawn process, network, ctypes).
- Simple scenes; no Anthropic models.

### 1.3 CAD: build123d-mcp (closest in shape to the planned engine)
Sources: https://github.com/pzfreo/build123d-mcp , https://raw.githubusercontent.com/pzfreo/build123d-mcp/main/llms.md
- One `execute` (persistent Python session) plus ~25 typed read/verify/history tools: `session_state, measure, validate, clearance, interference, cross_sections, inspect_features, diff_step, design_audit, verify_spec (experimental), render_view, save_snapshot, restore_snapshot, diff_snapshot, last_error, repair_hints, export, reset` etc.
- **Failed edit semantics** (matches our requirement): on error the previous `current_shape` is kept; `last_error` returns type, message, line, excerpt. Import/builtin blocklist, 120 s default limit.
- Snapshots are named and in-session; restore rebinds the registry but leaves other Python variables (stale-alias hazard the docs call out).
- `render_view`: preset directions + az/el, `clip_plane` x/y/z or absolute `clip_at`, per-object colours, labels/highlights, PNG/SVG/DXF.
- `design_audit` perturbs named parameters by ±ε to test robustness (worth copying).
- Apache-2.0; 629 commits; release date not shown. HTTP mode: no auth, one shared session.
- Weakness: in-memory state, no persistent history [inference from docs].

### 1.4 CAD: FreeCAD (neka-nat/freecad-mcp)
Sources: https://github.com/neka-nat/freecad-mcp , https://raw.githubusercontent.com/neka-nat/freecad-mcp/main/docs/tools.md
- 24 tools: object CRUD, `execute_code` (+async, headless, status), `get_view`, parts library, FEM, **spatial comments** (human pins a comment on geometry, agent lists it and proposes a resolution; `get_current_selection_anchor`). Maps directly to a human-in-viewer loop.
- Mutating tools return an isometric screenshot by default; `--only-text-feedback` turns that off; `get_view` caps at 1024 px long edge.
- Failed edits roll back the FreeCAD transaction; objects created but invalid after recompute are kept for inspection. No undo tool.
- MIT; ~3.9k stars, 22 open issues, 28 open PRs. Optional "restricted mode" disables Python.

### 1.5 CAD: others (secondary only, **unverified**)
- agentcad (CLI + MCP, build123d scripts, az/el PNG renders): https://github.com/jdilla1277/agentcad
- cad-render-mcp (several views tiled into one inline image with mm scale bar; worth copying): https://glama.ai/mcp/servers/Willianvdv/cad-render-mcp
- OpenSCAD MCP servers (multi-view + section renders; no B-rep): https://buildcad.ai/guides/cad-mcp-servers
- Onshape official FeatureScript MCP, early access, HTTP, write-run-fix loop, tool list not published: https://www.onshape.com/en/blog/featurescript-mcp-server-enables-text-code-cad
- Community Onshape: https://github.com/Casys-AI/mcp-onshape (~100 tools, 4 MCP UI viewers), https://github.com/borgius/onshape-mcp

### 1.6 Houdini: fxhoudinimcp
Source: https://pypi.org/project/fxhoudinimcp/ (v2.32.1, 2026-12-10)
- 215 tools + 8 resources + 9 prompts + 31 workflow guides; MIT; "Alpha". Stdio server relaying to a loopback HTTP plugin.
- **Every tool call is one undo step**; tools leave the user's selection and camera alone.
- Viewport screenshots and headless frame-range contact sheets.
- No auth, `execute_python` unsandboxed; Origin/Host checks.
- **[measured by author]** 10 nodes ≈800 ms as 10 calls vs ≈66 ms in one `build_network` batch call.
- No official SideFX server found **[unverified absence]**.

### 1.7 Unreal: Epic's Unreal MCP plugin (official, experimental)
Source: https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor?lang=en-US (served page is the 5.9 version; "introduced in 5.8" is third-party)
- Streamable HTTP / SSE only (no stdio), `127.0.0.1:8000/mcp`; Origin allow-list; no authentication; calls run serially on the game thread.
- **Tool search on by default**: `tools/list` returns meta-tools (`list_toolsets, describe_toolsets, describe_tools, call_tool`).
- No documented screenshot or undo semantics; no resources or prompts.
- For us: do not build an Unreal MCP layer; export files and let Epic's server drive the editor.

### 1.8 Procedural plants and characters
- ihossain-cu/agentic-procedural-plants (Blender + MCP + LangGraph; 0 stars, 12 commits, no licence seen, so reuse principles only): https://github.com/ihossain-cu/agentic-procedural-plants
  - Tools: `get_plant_schema, list_presets, get_preset, validate_plant, measure_plant, render_plant, compare_to_target, score_variants, export_blend` (export needs human approval).
  - **[measured, author self-report]** 24 targets: score/oracle 0.975; 79% within 95% of oracle; plant type 24/24; crown shape 58%. Ablation (earlier run, ~0.02 optimistic): full 1.02; no render-and-test search 0.93 (33% within 95%); LLM planners only 0.88 (17%). Scores compared with a same-species noise floor; edits that lower score are reverted.
- Other small projects, **unverified**: https://github.com/jeffchen9/Arbor , https://github.com/aryanara20/flora-3d-studio , https://github.com/penica/character_mcp (advertises zero tools).
- No serious MCP server for procedural creature/character construction found, none for MPFB/MakeHuman **[unverified absence]**.

### 1.9 Pattern across serious servers [inference]
Three designs: (a) code execution + few look/measure tools (Blender community, build123d); (b) large typed catalogue (Houdini 215, Onshape ~100); (c) typed catalogue behind meta-tool search (Unreal). Undo is delegated to the host application or absent; none found with a persistent, branchable, validated revision store. Verification separate from the authoring agent is rare (build123d `validate`/`verify_spec`, the plant project's scorer).

Tool-definition cost: Anthropic reports a workflow cut from ~150k to ~2k tokens by exposing MCP tools as code (https://www.anthropic.com/engineering/code-execution-with-mcp ; figure relayed by search summary; vendor example, not a benchmark).

## 2. Evidence on what helps agents make good 3D work

### 2.1 Execution feedback (error text + retry): strongest, cheapest
- **[measured]** 3DCodeBench (procedural Blender Python, 212 classes), https://arxiv.org/html/2606.01057v1 : pass rate 0.692 single-turn to 0.972 with up to two retries after errors (text body says 0.702→0.974). API mismatch dominates failures. Harness table 0.716→0.995, but shape quality on shared successes essentially unchanged (SigLIP-2 −0.010). Remaining failures: floating or disconnected parts.

### 2.2 Numeric/geometric checks: large measured gains
- **[measured]** MechCraft (CAD from drawings), https://arxiv.org/html/2612.10499 (Table 2; one model, 15 drawings x 3 runs; feedback added cumulatively, so order matters). Requirement pass rate: execution only 78.67% → +geometric measurement 92.55% → +rendered views 94.24% → +version comparison 97.40%. Open checks repaired (of 186): 16, 141, 148, 170; previously passing checks broken (of 700): 19, 21, 13, 7.
- **[measured]** CADTests, https://arxiv.org/html/2605.07807v3 (200 samples, 5,937 tests). Pass rate GPT-5.2 / Claude-4.6-Sonnet: no loop .430/.505; runtime errors .480/.580; renderings .485/not reported; test feedback .500/.590; tests+logs .515/.625 (detailed prompts). Paper concludes visual feedback did not help. Caveat: the score is itself test-based, which favours test feedback.

### 2.3 Visual feedback: helps sometimes, not a validator
- **[measured]** 3DCodeBench visual self-critique (same URL, Table D.2): text-to-3D Δ SigLIP-2 +0.003 to +0.0085 for 5/5 models (tiny); image-to-3D negative for 4/5. Metric may miss geometric fixes (authors' untested explanation).
- BlenderWorld, https://arxiv.org/html/2610.23986v1 : **[measured]** more image inspections did not coincide with higher scores across models (correlational). One trajectory's self-check passed a 150 mm height that measured 102 mm (anecdote). Judge agreement with humans 82.99%, 68.57% on close pairs.
- **[measured]** 3D-DefectBench, https://arxiv.org/html/2607.10826 : VLM geometry-defect detection from renders is weak (best MCC ~0.30 vs expert labels; averaged recall 0.32, precision 0.26). 6 views were as good as 14 (gap ~0.02 MCC). RGB renders essential; normals/depth-only reduced agreement (caveat: human labels were made on textured renders).
- Plant ablation (1.8): render-and-score **search** against a target matters; this is a numeric score computed from renders, not the model looking at pictures.

### 2.4 Version comparison and preservation
- MechCraft: comparing against the previous version cut breakages of passing checks (13 → 7) **[measured]**.
- EditHero (long-horizon part edits), https://arxiv.org/html/2610.02298v1 : agents editing by code against named part slots preserved untouched regions far better than generative editors (preservation 0.95-0.98 vs best non-agentic 0.90); instruction following only 0.26-0.62; removals easy, additions/replacements hard **[measured]**. No ablation of the render-before-commit step.

### 2.5 Semantic part names
- EditHero instructions address named slots **[design, not ablated]**. No study found that isolates the gain from semantic names versus indices **[unverified]**. Treat names as required for editability, not as a proven accuracy boost.

### 2.6 What follows for design [inference]
1. Return errors with a location; let the agent retry.
2. Give numbers (bbox, volume, clearances, per-part counts, check pass/fail) after every edit; images second.
3. Show a diff against the last valid revision, including checks that newly fail.
4. The checker, not the authoring agent's eyes, marks validity. Keep a human look for appearance.

## 3. MCP specification, SDK and client support

### 3.1 Specification
- Current revision **2026-07-28**: https://modelcontextprotocol.io/specification/versioning ; changes: https://modelcontextprotocol.io/specification/2026-07-28/changelog
- **Stateless**: `initialize` handshake and `Mcp-Session-Id` removed; `server/discover` mandatory. Cross-call state must be an explicit server-minted handle passed as a tool argument (use `projectId` + `baseRevision`).
- Transports: stdio and Streamable HTTP; HTTP+SSE deprecated. SSE resumability removed: a broken stream loses the in-flight request and the client re-issues it (so edits need an idempotency key). [design inference]
- Server→client requests replaced by multi round-trip `input_required` results. Roots, Sampling, Logging deprecated.
- `resources/subscribe` replaced by `subscriptions/listen`.
- Long-running: progress notifications flow on the request's response stream; cancellation page not read (**[unverified]** details); **Tasks moved to extension** `io.modelcontextprotocol/tasks` (poll `tasks/get`, `tasks/update`).
- Tool results (https://modelcontextprotocol.io/specification/2026-07-28/server/tools): content types text, image, audio, `resource_link`, embedded resource; `structuredContent` = any JSON, validated against `outputSchema`; servers SHOULD also send the JSON as text. Expected failures go in `isError: true` results. `tools/list` should be deterministic.
- **MCP Apps** (`io.modelcontextprotocol/ui`, spec 2026-01-26): `ui://` HTML resource in a sandboxed iframe, linked by `_meta.ui.resourceUri`. https://modelcontextprotocol.io/extensions/apps/overview (examples include a Three.js server).

### 3.2 Official TypeScript SDK
- v2, split packages `@modelcontextprotocol/server` / `client`; **2.6.0, 17 Dec** (year not printed on page; 2026 by context); v1 line `@modelcontextprotocol/sdk` 1.32.3 same day. https://github.com/modelcontextprotocol/typescript-sdk/releases
- npm page returned 403, so registry version, licence and Node engine field are **[unverified]**.

### 3.3 Client support (documented)
**Claude Code** (https://code.claude.com/docs/en/mcp)
- stdio, HTTP, SSE (deprecated), WebSocket. 2026-07-28 negotiated from v2.1.323 (stdio retry may need `MCP_PROTOCOL_NEGOTIATION=auto`).
- Images PNG/JPEG/GIF/WebP shown inline (may be downscaled); original bytes saved to a file (v2.1.283+).
- Output: warning at 10k tokens; default max 25,000 tokens (`MAX_MCP_OUTPUT_TOKENS`); text >50,000 chars goes to a file unless tool sets `_meta["anthropic/maxResultSizeChars"]` (ceiling 500,000); image results still count against the token max; HTTP response hard stop 16 MiB; error text >~11,000 chars truncated to head+tail.
- Resources via @-mention plus list/read tools. Tasks extension from v2.1.304. Calls over 2 min auto-backgrounded; default tool timeout ~28 h, idle 30 min stdio / 5 min HTTP.
- MCP Apps UI: not rendered; docs say `ui://` resources are for host apps and are hidden from lists.

**Claude Desktop** (https://claude.com/docs/connectors/building , https://modelcontextprotocol.io/extensions/apps/overview)
- Tools, prompts, resources, text and image results; **~150,000 characters** per tool result, **240 s** timeout; no resource subscriptions or sampling; elicitation on 2026-07-28; local servers as MCPB desktop extensions. Listed as an MCP Apps host.
- A ~1 MB result cap is reported in community issues only **[unverified]**.
- That limits table is written for connectors; whether it applies identically to local stdio servers is **[unverified]**.

**Codex** (https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- stdio and Streamable HTTP; `startup_timeout_sec` 10, `tool_timeout_sec` **60**; per-tool `output_token_limit`. Docs say nothing about images, resources, structuredContent, MCP Apps or protocol version **[unverified]**.
- **Important:** https://github.com/openai/codex/issues/10334 (open; opened 2026-02-01): when `structuredContent` is present, Codex drops `content[]` including screenshots; a maintainer called it by design. Rule for us: **tools that return images must not set `structuredContent`** (put the JSON in a text block), or gate it per client.
- Codex is not listed as an MCP Apps host.

The extension matrix page (https://modelcontextprotocol.io/extensions/client-matrix) lost its check marks in conversion, so it was not used for yes/no.

## 4. Large meshes: evidence without vertex arrays

### 4.1 Hard numbers
- Claude Code: see 3.3 (25k tokens default incl. images; 50k chars of text before spill to file). Claude Desktop: ~150k characters per result (connector docs).
- Images (https://platform.claude.com/docs/en/build-with-claude/vision): tokens = ceil(w/28) x ceil(h/28). Long edge / token cap: 2576 px / 4,784 (Claude 4.7+), 1568 px / 1,568 (others). 10 MB per image; more than 20 images in one request brings a stricter per-image dimension limit.
- So a **1092x1092 2x2 contact sheet = 1,521 tokens** (table in the same page) and fits both tiers without downscaling.

### 4.2 Evidence ladder to return (cheapest first) [recommendation, built on sections 1-2]
1. **Summary**: revision id, per-part (semantic name) vertex/triangle counts, bbox, area, volume or "open", component count. Sorted, capped, paginated; "N more" rather than silent cut.
2. **Delta** against base revision: parts added/removed/changed, numeric changes, checks newly failing / newly passing (MechCraft version comparison, 2.2).
3. **Witnesses**: each failed check carries check id, part names, a point/region in project coordinates, measured value, limit, and a ready-made camera/section spec that shows it.
4. **Section measurements**: plane given relative to a part or bbox fraction; return loop count, open/closed, perimeter, area, min wall/gap, plus optional 2D section image. (build123d `cross_sections`, `clip_at`.)
5. **Images on request**: fixed named views + isolate/ghost part + clip; labels and scale bar (cad-render-mcp); ≤6 views (3D-DefectBench: 14 no better than 6); shaded RGB, not normals/depth alone.
6. **Files by reference**: meshes/exports as `resource_link` or a path under the project root, never inline arrays. Whether each client follows resource links is **[unverified]**, so also print the path in text.
- Keep inline images around 100 KB or less (community advice for Desktop, **[unverified]**).
- Viewer transport is not agent transport: send binary (glTF) to the browser over local HTTP/WebSocket, keyed by content hash.

## 5. Live viewer

### 5.1 Candidates
| Option | Version seen | Licence | Fit | Gap for us |
|---|---|---|---|---|
| **three.js** https://github.com/mrdoob/three.js/releases | r188, 21 Dec | MIT (https://raw.githubusercontent.com/mrdoob/three.js/dev/LICENSE) | glTF, skinned animation, clipping planes, stencil-cap example, scissor A/B | library only: you write tree, compare, history UI |
| Babylon.js https://github.com/BabylonJS/Babylon.js/releases | 9.40.0, 14 Dec | Apache-2.0 (license.md) | clip planes, inspector, 9.0 animation retargeting (https://blogs.windows.com/windowsdeveloper/2026/03/26/announcing-babylon-js-9-0) | equally capable; smaller pool of agent/CAD examples [judgement] |
| viser https://github.com/viser-project/viser/releases | 1.1.1, 15 Sep | Apache-2.0 | Python-driven web viewer, live updates | Python server (we are Node); skinned-mesh playback only partly documented |
| rerun https://github.com/rerun-io/rerun | not confirmed | Apache-2.0 / MIT | timeline, logging, Mesh3D | robotics data tool; no skinning or clipping in type index (https://rerun.com/docs/reference/types) |
| model-viewer https://github.com/google/model-viewer/releases | 4.4.0, 09 Oct | Apache-2.0 | drop-in glTF + animation | display widget; no sectioning or editing UI |

Release pages omit the year; 2026 inferred. All five show recent releases.
- Helper: three-mesh-bvh (MIT) for picking, distance queries and `SkinnedMeshBVH` (flagged as subject to change; must refit for deformation). https://github.com/gkjohnson/three-mesh-bvh
- **Section caps caveat**: stencil capping is fiddly; forum users report breakage with multiple/merged meshes and on a version upgrade (https://discourse.threejs.org/t/how-to-render-caps-like-webgl-clipping-stencil/36727). Stencil caps assume closed solids [own reasoning; unverified in docs], so thin sheets need outline-only sections. Take section *measurements* from the engine, never from pixels.
- Renderer: three.js is focusing new work on WebGPURenderer (https://threejs.org/manual/en/webgpurenderer , via search summary). Start on WebGLRenderer, pin the version, revisit. [recommendation]

### 5.2 Screenshots from the same scene the human sees
- One viewer web app; its whole view state is data: `{revision, camera, clip, visibility/isolate, shading, animationTime, compareRevision}`. A `?capture=` URL reproduces it. The human can "send this view to the agent" and the agent can propose a view to the human.
- The server drives its **own** headless Chromium (Playwright) on that page, not the human's tab (which may be closed, resized or throttled).
- Playwright's default headless is a separate *headless shell*; `channel: 'chromium'` uses the real browser headless (https://playwright.dev/docs/browsers). Community reports: the shell falls back to SwiftShader; on Windows `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist` gives GPU rendering (https://github.com/cnskycn/lowcpu-browser-verify , https://renderscreenshot.com/glossary/webgl-headless). **[unverified on this machine]** Log the WebGL renderer string with each capture.
- Stamp revision id and view state into the image/metadata; wait for an explicit "scene loaded for revision X" signal before capture; fixed size, DPR 1, fixed lights.
- Do not expect pixel-identical output across GPU and software renderers **[unverified]**; validity comes from the geometric checker, not image hashes.
- Bind to 127.0.0.1 and check Origin/Host (as Epic and fxhoudinimcp do).
- MCP Apps could embed the viewer in Claude Desktop, but Claude Code is not documented to render it and Codex is not listed as a host: ship a standalone localhost page first.

## 6. Revision storage

### 6.1 What comparable tools do
| Tool | Model | Source |
|---|---|---|
| Onshape | immutable microversions storing the change + parent pointer; workspaces = branches; undo applies an inverse of *your* change as a new microversion; merge never blocks, "from" side wins | https://www.onshape.com/en/blog/under-the-hood-how-collaboration-works |
| Jujutsu | operation log; each operation stores a view snapshot + parent op; `undo`, `op restore`, `--at-op` inspection; no locks, concurrent edits show as divergence | https://raw.githubusercontent.com/jj-vcs/jj/main/docs/operation-log.md |
| OpenUSD | non-destructive layering; no built-in history seen in the part of the glossary read (**partial**); versioning is external | https://openusd.org/release/glossary.html |
| build123d-mcp | named in-memory snapshots + metric diff | 1.3 |
| Houdini / FreeCAD MCP | host undo steps / transaction rollback | 1.4, 1.6 |

### 6.2 Recommended model [recommendation]
- **Source of truth = the editable project document** (graph/parameters/named parts/seeds), not meshes.
- Each revision: immutable, **content-addressed** snapshot of the whole document (small text), with `parent`, author (agent/human), ops applied, engine+schema version, seed. Refs: `head`, `lastValid`, branch names.
- **Append-only operation log** (jj-style): every attempt, including failures and ref moves. Undo/redo = move a ref (new log entry), never delete.
- Three states: *rejected* (did not evaluate: log entry + witness, no revision), *unverified/invalid* (evaluates, checks pending or failing: revision exists, `lastValid` unchanged), *valid* (only the separate checker writes this, as an attestation bound to revision hash + checker version).
- Edits carry `baseRevision` (compare-and-swap) and `idempotencyKey` (stateless MCP, dropped streams, 3.1).
- Meshes, renders, measurements: cache keyed by (revision hash, evaluator version, resolution); safe to evict.
- Compare = semantic diff by part name + numeric deltas + side-by-side/overlay. **No auto-merge in v1**: branch, compare, re-apply ops.
- Implement as plain files (objects/, log.jsonl, refs.json) with atomic rename; no database or git library needed at this size.

## 7. Recommendations, each with the best argument against

### 7.1 Tool surface: 12 typed tools, one batched edit tool, no general code execution in v1
| Tool | Purpose |
|---|---|
| `describe` | operations, part vocabulary, check list, schemas (searchable, so tool definitions stay small) |
| `open_project` | open/create; returns `projectId`, head, lastValid |
| `inspect` | part tree/summary by semantic name, paginated |
| `apply_edit` | atomic batch of typed ops on `baseRevision`; `dryRun` flag |
| `measure` | distances, volumes, clearances, thickness, attachments |
| `section` | plane cut: numbers + optional 2D image |
| `render` | views/isolate/clip/pose/time; contact sheet; optional compare revision |
| `validate` | invoke the separate checker; returns witnesses |
| `history` | log, diff two revisions |
| `checkout` | move ref: undo, redo, restore, branch |
| `human_notes` | read/resolve pins placed in the viewer (FreeCAD spatial comments pattern) |
| `export` | platform-neutral output (glTF etc.) to a scoped path |

Add Tasks/progress only when an evaluation exceeds ~30-60 s (Codex default timeout 60 s, Desktop 240 s); keep a plain "returns job id, poll `history`" fallback. Return errors as `isError: true` under ~11,000 characters. No `structuredContent` on image-returning tools (Codex issue 10334).
**Strongest argument against:** the most-used Blender servers lead with code execution, and frontier models scored 100-105/105 writing Blender Python (1.2). A fixed op set caps expressiveness to what we anticipated; organic forms may need loops and custom curves. Fallback if ops prove too narrow: a sandboxed program that *is* the project document (build123d style), still evaluated, checked and versioned the same way.

### 7.2 Feedback after every edit
Compact text (same JSON everywhere): `status` (committed/rejected), revision + base, on rejection the op index, part name, location, reason and hint, plus "lastValid unchanged"; on commit the changed parts, key numeric deltas, newly failing / newly passing quick checks, `validity: unverified`, and suggested view specs. No image by default; `preview:true` adds one ≤1092 px sheet.
Evidence: 2.1 (error feedback 0.69→0.97 execution), 2.2 (78.7→92.6% with measurements), 2.3-2.4.
**Strongest argument against:** the numeric gains come from CAD with exact drawing requirements. Organic shape has no drawing; checks can all pass while the model looks wrong (1.2), and agents may optimise the checks instead of the form. 3DCodeBench found small visual-critique gains in text-to-3D that a numbers-only loop would miss. Mitigation: artist's review and render on request remain part of acceptance.

### 7.3 Viewer: three.js standalone localhost app + headless Chromium capture
**Strongest argument against:** we must build scene tree, history, compare and section-cap UI ourselves, and capping and renderer churn are real maintenance costs; Babylon.js ships a richer inspector under Apache-2.0, and viser/rerun give live updates with little code (but in Python, without solid sectioning or full animation).

### 7.4 Revision model: immutable content-addressed document snapshots + operation log + validity attestations
**Strongest argument against:** git already provides hashes, DAG, branches and diff; a home-grown store is code to test for crash safety. Also, whole-document snapshots say nothing about *intent* for merging, and replaying an old revision needs the old evaluator (pin engine version, or store the evaluated mesh for milestone revisions).

## 8. Unverified or unread
- Official Blender Lab MCP details (blender.org and projects.blender.org 403).
- TypeScript SDK npm metadata (403); release years on GitHub release pages (inferred 2026).
- Codex handling of images/resources/resource links/progress; Codex bug 10334 may have changed in app behaviour since.
- Claude Desktop limits for local stdio servers; 1 MB cap; resource_link handling in all three clients.
- Headless GPU flags on this Windows machine; render determinism; WebGPU capture.
- No study isolating semantic part names; no organic-modelling feedback ablation found.
- No maintained MCP server for procedural creatures found (searches, not exhaustive).
- MechCraft and 3DCodeBench pages only partly read (first 100k characters, plus one extra part of 3DCodeBench).

