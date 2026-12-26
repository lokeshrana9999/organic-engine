# Design and interface contract

Authority order: `docs/BRIEF.md`, then this file. If this file is wrong or unworkable, change it in the same commit as the code and say so.

## Layout and ownership

| Path | Contents | Owner |
|---|---|---|
| `src/core/` | Renderer-independent ES modules, no DOM, no deps. `index.js` is the public entry | core |
| `test/` | `node --test` unit tests of the core | core |
| `examples/` | JSON fixtures, presets, recipes, snapshots; `scripts/make-examples.mjs` generates all | core |
| `src/editor/`, `index.html`, `scripts/serve.mjs`, `scripts/bundle.mjs`, `vendor/` | Three.js editor, zero-dependency static server, single-file offline build `dist/botanical-surface-sculptor.html` | editor |
| `verify/` | Independent verification, transfer script, benchmark, browser check | verifier |
| `README.md`, `RESULTS.md`, `package.json` | shared | lead |

Plain JavaScript ES modules, Node >= 20, JSDoc types. Pinned exact deps: `three` (runtime, vendored), `esbuild` and `playwright` (dev only).

## Conventions

- Right-handed, millimetres, +X base to tip, +Y the leaf's left, +Z the upper face. Triangles are counter-clockwise seen from +Z. Angles in degrees in JSON.
- Status, everywhere: `"valid" | "unverified" | "infeasible" | "numerical-failure"`. `infeasible`: the request cannot be met (out of range, folded, self-intersecting). `unverified`: a mesh exists but a claim could not be established (undersampled feature, skipped check). `numerical-failure`: NaN or non-converged solve.
- Out-of-range input is never clamped. It returns `infeasible` with code `OUT_OF_RANGE`.

## Geometry model

**Address.** Blade: `{region:"blade", side:"L"|"R"|"M", u, v}`, `u` in [0,1] along the midrib, `v` in [-1,1] (v>0 is left, v=0 midrib, |v|=1 margin). Stem: `{region:"stem", u in [-1,0], v}`. An address never changes under a form edit.

**Rest plane** (developed layout, mm). One formula for every leaf, with no shape-specific branches:
`x = u*L - |v|*sweep_s(u)`, `y = sign(v)*|v|*w_s(u)`.
`w_s` and `sweep_s` come from per-side fixture knot tables (C1 or better interpolation, values scaled by the half width, fullness reshapes the table and preserves the maximum). Positive sweep pushes the margin behind the base, which gives a recessed heart base. `w_s(0)` equals the stem half width so stem and blade join conformingly.

`w_s(u) = W f + h_stem (1 - f)(1 - u/u_peak)^2` with `f` the knot table after fullness; the second term is 0 from the widest row on, so the maximum is exactly the requested half width.

**Base surface.** The rest x axis is arc length along a 3D midrib with a smooth frame: a gentle arch and sideways bend plus tip curl, which is extra turning spread smoothly over the last part of the blade. Cross-sections are circular arcs (cupping). Edge waviness is an offset growing towards the margin, phased by `u`. `S(u,v)` is evaluated exactly at each vertex, never by interpolating a mesh. `cupping` is the section angle in degrees reached at the widest margin of each half; `arch` is the total midrib turning over the blade (positive: domed), `bend` the same sideways; `tipCurl` is the extra turning over the last 40 % of the blade, positive towards the upper face.

**Displacement.** `P = S + h*N`, `h` a scalar height in mm from the layer stack, evaluated at the vertex address. N is the normal of S.

**Mesh.** Rows of constant `u`, each with its own number of columns for its width, zipped into triangles, so no slivers at the stem or tip. Then conforming edge-split refinement around veins and strokes: each new vertex is the midpoint address of its two parents, and `parentage` records them. Around a vein or stroke edges may be 3 times longer along it than across it. Edges are also split where a mask weight changes quickly. The target is `sampling.samplesAcross` (default 6.5) edges across a footprint. Veins and strokes without any height (also a whole layer at strength 0) do not shape the mesh. Splits stop at the target edge length or the vertex budget. Last, the mesh is fitted to the feet of veins and strokes (`d = W/2`, where the slope of the profile has a kink) and to the creases of their joints: vertices next to such a line move onto it, edges that still cross it are split there, and the remaining diagonals are flipped to run along the vein. Heights, normals and the profile are not touched. A fitted vertex is not a midpoint, so it and any vertex whose parent moved have no parents (`0xffffffff`). A cut that would leave an angle below about 5° is left out. The fit does not depend on the layer's `strength`. On frozen connectivity the fit stays where it was built. The pointed tip is one vertex with address (1, 0); it has no `v` of its own, so a midpoint next to it takes the `v` of the other parent. What stays coarse is reported, not hidden.

**Frozen connectivity.** `build(request, fixture, {previous, freeze:true})` keeps `previous` topology exactly (same `topologyId`) and re-evaluates positions. A build that makes new connectivity returns `rebinds` (`added`, `removed`, `kept` for vertex counts and motif IDs). Vertex anchor IDs are deterministic from the address construction, so a kept vertex keeps its ID.

## Veins

Profile across a vein: `h(d) = H*(1-(2d/W)^2)^2` for `|d| < W/2`, else 0. `W` is the footprint ("base") width, half-height width is `0.541196*W`. `d` is in mm in the *current* rest plane, so relief width stays physical when the blade is resized. H and W taper along the path and H fades smoothly to 0 at a free end.

Paths are polylines of addresses: `{id, parent, side, points:[[u,v],...], width0, width1, height0, height1, reachesMargin}`. They are generated by marching in the **reference** form at the requested angle, then stored as addresses, so they ride with the leaf. Requested and achieved angle are therefore reported separately. IDs: `<layerId>:midrib`, `<layerId>:L03`. Per-branch randomness is hashed from (seed, id). `overrides[id]` edits one branch only. Branches end before the margin (`extent`, default 0.88) unless `reachesMargin`.

Path fields that shape the profile, all visible in `networks`: `fade: [start, end]` (fractions of the length over which H eases from or to 0 with `t^3(6t^2-15t+10)`), and for branches `rise`, `flare`, `flareLength` (mm, ratio, mm): H starts at 0.72 of its value on the parent's crest and reaches it after `rise`; W starts `1 + flare` times wider and eases to normal over `flareLength`. All are 0 for paths without a parent. `d` is measured to a smooth curve through the path points; free ends have round caps.

An explicit `network` is `{strength?, width?, paths}`. Path heights and widths are mm. If `strength` / `width` are given they record the slider values the paths were made with, and the layer sliders then scale the paths.

**Junction rule** (declared): `h = (sum h_i^p)^(1/p)`, `p = 6`. Overshoot above the tallest participating vein is at most `n^(1/6)` with `n` overlapping veins (1.123 for 2, 1.201 for 3). Order independent.

## Layers

```js
{ id, type:"veins"|"undulation"|"grain"|"strokes", name, visible:true, solo:false, seed:1,
  blend:"add"|"max"|"replace",         // order matters for max/replace
  carrier:"geometry"|"shading",        // grain defaults to shading
  direction:0,                         // deg; rotates the pattern (veins: added to the branch angle)
  extent:0.88,                         // reach across the half blade, 0..1
  strength:0.45,                       // mm
  lock:"count"|"spacing",              // count: motifs measured in the reference form; spacing: in the current form
  mask:{ sides:["L","R"], uRange:[0,1], vRange:[0,1], feather:0.05, marginFade:0.08 },
  params:{...} }
```
Mask weight is exactly 0 outside the mask; feathering goes inwards. `marginFade` is a distance from the margin as a fraction of the widest half width. Vein `direction` is limited to -30..30 deg.

Masks, strokes and explicit paths are stored in addresses of the current leaf. Generated veins (`lock:"count"`) and patterns are measured in the reference form and may pass through `reference.warp` (see Transfer). The stem is always protected (h = 0), with a smooth fade just inside the blade base. `params`:
- veins: `{count:7, angle:40, width:1.6, taper, spacingVariation:0, midrib:true, curvature, overrides:{}, network?:{paths}}`; `count` is per half. Ranges: count 0-18, angle 15-75, strength 0-1.5, spacingVariation 0-1. An explicit `network` replaces the generator.
- undulation: `{wavelength:22}`. grain: `{wavelength:0.9, anisotropy}`.
- strokes: `{strokes:[{id, points:[[u,v],...], radius (mm), height (mm, signed)}]}`; a stroke's own height is multiplied by `strength` (default 1).

A layer with `visible: false` is never shown. When any layer has `solo`, only soloed layers that are visible take part. Zero layers is a valid saved result.

## Request, fixture, result

```js
request = { schema:"bss/request@1",
  form:{ length:100, widthLeft:23, widthRight:23, fullnessLeft:0, fullnessRight:0, // fullness -1..1
         cupping, tipCurl, waviness, wavinessCount, arch, bend },   // partial: fixture.form fills the rest
  reference:{ form, outline },          // optional, self-contained; default is the fixture's own form and outline
  layers:[...],
  sampling:{ spacing, refine:true, maxVertices, scale:1 },          // scale 2 = double linear sampling
  checks:{ selfIntersection:true } }

fixture = { schema:"bss/fixture@1", id, kind:"blade"|"patch", form, outline:{left:{width:[[u,f]..], sweep:[[u,f]..]}, right:{...}},
  stem:{length, halfWidth}, landmarks:[{id, name, color, address}], sampling }
```
`kind:"patch"` is a flat or cylindrically bent rectangle (`form:{length,widthLeft,widthRight,bendAngle}`) which uses the same layer code. The bend is isometric; optional `bendDirection` (deg from +X) turns it.

```js
result = build(request, fixture, options?) = {
  status, ok,                       // ok === (status is valid or unverified)
  mesh | null,                      // null when blocked
  rejected | null,                  // same shape as mesh, for diagnostic display only
  diagnostics:[{code, severity:"error"|"warning"|"info", message, layers:[ids], witness:{vertices?,triangles?,motifs?}, observed, expected, units}],
  metrics:{ [name]:{requested, achieved, units, note?} },
  networks:{[layerId]:{paths}}, landmarks:[{id,name,color,address,position,normal}],
  rebinds,                          // null when connectivity is unchanged, else {from, to, vertices:{added,removed,kept}, motifs:{added:[ids],removed:[ids],kept:[ids]}}
  timings:{generate, validate, checks:{fold, selfIntersection}} }

mesh = { units:"mm", handedness:"right", topologyId,
  positions:Float64Array, basePositions:Float64Array, normals:Float64Array, baseNormals:Float64Array,
  indices:Uint32Array, materialIds:Uint32Array /*per triangle*/, materials:[{id,name}],   // 0 stem, 1 blade-left, 2 blade-right
  addresses:Float64Array /*u,v pairs*/, regionIds:Uint32Array /*per vertex*/, rest:Float64Array /*x,y*/,
  height:Float64Array, layerHeights:{[id]:Float64Array},   // each layer's contribution
  undersampled:Uint8Array, boundaryLoops:[{id, closed, vertices, orientation}], regions:[...],
  anchorIds:[string]|typed, parentage:Uint32Array /*pairs, 0xffffffff = none*/ }
```
Diagnostic codes: `OUT_OF_RANGE, BAD_SCHEMA, UNDERSAMPLED, FOLDED, SELF_INTERSECTION, NONFINITE, VERTEX_BUDGET, CHECK_SKIPPED, CORRESPONDENCE_REQUIRED, CORRESPONDENCE_NOT_MONOTONE, AMBIGUOUS_REGION, MOTIF_CLIPPED, MASKED_OUT, NOT_USED`.

- `FOLDED` (error, blocks): a displaced triangle's normal turns against the base normal, or the offset reaches the base surface's focal distance. Names the layers contributing most at the witnesses. Never fixed by smoothing.
- `SELF_INTERSECTION` (error, blocks): non-adjacent triangles cross.
- `UNDERSAMPLED` (warning, status `unverified`): a geometry-carried feature has fewer than `MIN_SAMPLES` = 5 mesh edges across it (footprint or wavelength over the longest incident edge as seen across the feature), lies between vertices altogether, or a mask edge is under 3 edges wide. Flags vertices, layer and smallest feature. The base form is covered too: when its normal turns more than 40° along a mesh edge, the same code is given with an empty `layers` list. The mesh is refined along mask edges and margin fades inside and around footprints, so this appears only when refinement is off, frozen or out of budget. Paths without height are not flagged; dots that fall between vertices are.
- `MASKED_OUT` (warning, `unverified`): the mask leaves less than half of a layer's requested relief everywhere (mask narrower than its feather, or beside the strokes). `observed` is the share left, `expected` 0.5.
- `MOTIF_CLIPPED`: info in a build, warning in a transfer. Also names veins that have no room when `lock:"spacing"` meets a shorter midrib.
- `NOT_USED` (info): a parameter or per-vein edit without effect, for example an edit of `veins:R03` while `count` is 2. The edit is kept.
- `CORRESPONDENCE_REQUIRED` (error, blocks a build too): `request.reference.target` names another leaf than the fixture.

`metrics["<layer>.relief"].achieved` is read from the mesh after mask and fades.

Validation refuses, and never throws on, malformed values anywhere in request or fixture. Landmarks need unique string ids and addresses on the leaf (u -1..1, on a patch 0..1; v -1..1); override keys must be `<layer>:midrib`, `<layer>:L01` and so on; `hidden` and `reachesMargin` are booleans; a stored `warp` must be monotone.

Other public exports, all from `src/core/index.js`: `defaultFixture()`, `heartFixture()`, `flatPatchFixture()`, `defaultRequest(fixture?)`, `MIN_SAMPLES`, `JUNCTION_POWER`, `defaultLayer(type, id?)`, `duplicateLayer(layer, newId)`, `PARAMETER_RANGES`, `validateRequest(request, fixture)`, `sectionMesh(mesh, {origin, normal}, {base?:bool}) -> {polylines:[Float64Array xyz...], closed:[bool], units}`, `locate(mesh, triangle, barycentric) -> address`, `bakeShadingDetail(request, fixture, {nu, nv}) -> {nu, nv, left, right}` (heights in mm on a u,|v| grid, index `j*nu + i` with u = i/(nu-1), |v| = j/(nv-1)), `toSnapshot(result, request, fixture)`, `loadSnapshot(json)` (restores typed arrays; throws an Error naming the first problem; the value can be used as `previous`. Checks content, not only shape: topology ID, regions, anchors, boundary loops, materials, parents, rest plane, unit normals, positions = base + height x normal, heights = sum of layers, tables, units, that `status` is what the diagnostics mean, and that the surface, normals, layer heights, landmarks and veins are those the stored request gives, to 1e-6; metrics and diagnostics take a rebuild), `compareResults(a, b, {tolerance?:0}) -> {same, differences:[{field, count, largest}]}` (every mesh array, tables, status, landmarks, networks, metrics, diagnostic codes; to check a snapshot: `compareResults(s, build(s.request, s.fixture, {previous:s, freeze:true}))`), `toRecipe(request, fixture)`, `applyRecipe(request, recipe, fixture?)`, `transferRecipe(recipe, sourceFixture, targetFixture, correspondence)`, `toOBJ(mesh)`.

**Snapshot** `bss/snapshot@1`: every array is `{type:"Float64Array", itemSize, data:[...]}`; carries units, handedness, status, request, fixture, metrics, diagnostics, networks, landmarks, topology, boundary loops, regions, rest, anchors, parentage.
**Recipe** `bss/recipe@1`: `fixture` (id of the leaf whose addresses it uses), layers and self-contained `reference`, no mesh and no target form. `applyRecipe` with a `fixture` of another id throws an Error with `code: "CORRESPONDENCE_REQUIRED"`; without `fixture` the request carries the id as `reference.target` and `build` refuses it on another leaf. `transferRecipe` returns a recipe with `fixture` set to the target, and refuses a source leaf that is not the recipe's.

**Transfer.** `correspondence = [{source:landmarkId, target:landmarkId}]` is required and must be monotone; it defines a piecewise monotone address warp per side. Returns `{status, recipe, diagnostics, ambiguous:[{region, side, uRange, vRange, reason}], clipped:[{motifId, reason, amount, units}]}`. Ambiguous: target areas with no source counterpart (lobes behind the base) or not bracketed by landmarks. Clipped: motifs whose footprint crosses the target margin or is cut by it. Neither is dropped silently.

The recipe's `reference` gains `warp`: monotone knot tables per side that take a target address to its source address. Generated veins and patterns stay live and follow it; strokes, explicit paths and mask edges are rewritten to target addresses. Veins with `lock:"spacing"` keep their spacing in mm; the landmarks place the stretch of midrib that carries them and their reach. Landmarks on the midrib, on a margin and inside a half are matched exactly.

**Saved examples** (`node scripts/make-examples.mjs`): presets and negative cases are `bss/preset@1` `{schema, name, description, expected:{status, code?}, fixture, request}`; landmark pairs are `bss/correspondence@1` `{schema, name, sourceFixture, targetFixture, pairs:[{source, target}]}`.
