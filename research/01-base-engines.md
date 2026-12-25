# 01. Base for a programmable organic 3D modelling engine

Research date: 2026-12-25. Read-only web research; nothing installed or run from any candidate. Sections are appended as they are finished.

Status marks: **[P]** confirmed from a primary source (URL + date checked beside it). **[unverified]** not confirmed. **[judgement]** my assessment, not a sourced fact.

## What the base must support (from Engine-Study)

From `Engine-Study/reports/UNIFIED-ARCHITECTURE.md` and `MISSING-CAPABILITIES.md` (checked 2026-12-25):

- Several small solvers with one shared language. The reports say explicitly: do **not** use one mesh as the common base.
- Addresses `{part, chart, u, v, side}` with exact `evaluate`, periodic charts, stable through refinement.
- Declared height budgets per detail layer, contact solved with them; an obstacle interface (`clearance`, `foot`, `facetError`).
- An independent inspector (crossings, folds, resting contact) outside all solvers.
- Missing: branching forks, organic joints between solids (rank 4), shared tolerant contact (ranks 1-3), refinement (rank 7), shell bending, growth/taper families.

So a "base" is judged on: (1) forks and smooth organic joins, (2) refinement that can carry our addresses, (3) collision/intersection queries for the inspector, (4) being callable from a JS process on Windows, headless, deterministic, (5) a licence that allows private use now and commercial games later.

All "checked" dates below are 2026-12-25. GitHub release dates come from each repo's `releases.atom` feed (the entry's "updated" stamp, which can differ from first publication if a release was edited).

Our existing code: about 33k lines of plain ES-module JavaScript; the `package.json` files of the eight prototypes and `app/` list only `three` as a runtime dependency (esbuild/Playwright are dev tools). So the solvers are portable to any host that can run Node.

---

## 1. Blender (headless, `bpy` module, Geometry Nodes)

**Version / maintenance.** 5.3 is current stable (10 Nov 2026), 5.2 LTS (14 Jul 2026, supported to Jul 2028), 4.5 LTS (to Jul 2027) [P: https://projects.blender.org/blender/blender-developer-docs/raw/branch/main/docs/release_notes/index.md]. Latest patches 5.3.1 (7 Dec 2026), 5.2.6 (14 Dec 2026) [P: https://github.com/blender/blender/releases]. Very actively maintained.

**What it gives us.**
- Plants and creatures: the widest toolbox of any option. Curves, subdivision, sculpt, Geometry Nodes, armatures, shape keys, exporters.
- Forks / organic solid joins: Skin modifier (vertices and edges with per-vertex radius to a surface) [P: https://projects.blender.org/blender/blender-manual/raw/branch/main/manual/modeling/modifiers/generate/skin.rst]; voxel Remesh via OpenVDB [P: .../modifiers/generate/remesh.rst]; since 4.5 a "Manifold" boolean solver that needs manifold inputs [P: .../release_notes/4.5/modeling.md]; since 5.0 SDF grid nodes (Mesh to SDF Grid, SDF Grid Boolean, Offset, Fillet, smoothing) [P: .../release_notes/5.0/geometry_nodes.md]; 5.1 and 5.3 extend volume grids [P: .../5.1/ and .../5.3/geometry_nodes.md]. SDF Grid Boolean plus Fillet is close to a ready-made organic joint.

**Install and calling.** `pip install bpy` gives Blender as a module; 5.3.1 has `win_amd64` wheels and requires Python exactly 3.13 [P: https://pypi.org/pypi/bpy/json]. Or run normal Blender with `--background` and `--python script.py` [P: .../manual/advanced/command_line/arguments.rst]. From our JS: spawn a process and pass JSON/mesh files, or keep a long-lived Python worker on a local socket. No in-process JS binding.

**Determinism.** Not guaranteed. Blender's tracker has a report of Mesh Boolean vertex indices changing between runs with multiple threads and stable with `-t 1` [P: https://projects.blender.org/blender/blender/issues/92962], plus several node determinism fixes. Status on 5.x: **[unverified]**. Plan on single-thread runs plus our own canonical vertex ordering. Output can also change between Blender versions, so pin one.

**Addresses.** Named attributes can carry `{chart,u,v}`, but voxel/SDF remeshing creates new topology and attributes must be re-projected **[judgement]**.

**Licence.** GPL. The Blender licence page says published scripts using the Python API must be GPL-compatible, and files you create are your own [P, read through a search-indexed copy because direct fetch returned 403: https://www.blender.org/about/license/ ; repo statement: https://raw.githubusercontent.com/blender/blender/main/COPYING].
- Private personal use: no obligation. GPL duties start on distribution.
- Assets for a commercial game: program output is not covered. Fine.
- Distributing the engine: `bpy` scripts and add-ons must be GPL. `import bpy` in our own process is one combined program.
- Separate-process use: a JS core talking to a small GPL Blender script by files is the usual way to keep the core ours. Whether the two form one program is a legal judgement **[unverified, not legal advice]**.

**Where it falls short.** Our solvers are JS and Blender's Python cannot call them in-process; a mesh is Blender's native model, which the architecture report rejects as the common base; no height-budget or contact-clearance concept; the inspector is still ours; the Python API churns between versions.

---

## 2. Manifold (`manifold-3d` WASM, `manifold3d` Python, C++)

**Version / maintenance.** v4.0.0: npm and PyPI 9 Dec 2026, GitHub release feed 12 Dec 2026 [P: https://registry.npmjs.org/manifold-3d , https://pypi.org/pypi/manifold3d/json , https://github.com/elalish/manifold/releases/tag/v4.0.0]. Commits on 25 Dec 2026. Very active. v4.0.0 has many breaking changes (IDs, precision, removed `SmoothOut`/`Compose`).

**What it gives us.**
- Solid joins and forks: guaranteed-manifold booleans (union of branch tubes), `LevelSet` (SDF to mesh, so smooth-union blends), `SmoothByNormals` + `Refine`/`RefineToLength`/`RefineToTolerance`, `MinkowskiSum` [P: https://raw.githubusercontent.com/elalish/manifold/master/include/manifold/manifold.h , .../bindings/wasm/manifold-encapsulated-types.d.ts]. No one-call fillet seen: a soft joint is an SDF blend or smoothing after union **[judgement]**.
- Inspector queries: `MinGap`, `RayCast`, `NearestPoint` (header), `WindingNumber` (4.0 notes).
- **Addresses:** arbitrary per-vertex float properties are carried through operations, and output triangle runs record `runOriginalID`, `faceID`, `runTransform` [P: manifold.h and include/manifold/mesh.h comments]. Best fit found for carrying `{part, u, v}` through a join. Caveats: properties are interpolated linearly at cut edges, periodic seams need split property vertices, and blended or level-set regions have no source address **[judgement]**. Not tested.
- Plants/creatures: a kernel only. No curves, sweeps of our kind, sculpt or rig.

**Install and calling.** `npm i manifold-3d` (WASM, called directly from our JS, Node and browser, no native build) or `pip install manifold3d` (Windows x64 wheels, Python 3.10-3.14). Headless by nature. The published WASM build is single-threaded [P: README].

**Determinism.** Good but not absolute: 4.0 notes list fixes making `LevelSet` and `Hull` deterministic and corrections to boolean tie-breaking [P: release page]. An issue about parallel `Hull` varying between runs exists [P: https://github.com/elalish/manifold/issues/2080 , current state unverified]. The serial WASM build is the safest path.

**Licence.** Apache-2.0 [P: LICENSE]. Commercial and closed use fine; keep notices.

**Where it falls short.** Needs watertight manifold input: open sheets (leaves, petals) must be thickened into shells before booleans. No bevel/fillet, shell bending or contact solving. Listed users include Blender and OpenSCAD [P: README], a good robustness sign.

---

## 3. Mesh and geometry libraries

### libigl
2.6.4 (15 Sep 2026); Python bindings `libigl` 2.6.3 on PyPI (1 Sep 2026) with Windows wheels [P: https://github.com/libigl/libigl/releases , https://pypi.org/pypi/libigl/json]. Winding numbers, distances, parameterisation, geodesics, ARAP and biharmonic weights: useful for posing and the inspector. Forks/joins only through `igl::copyleft`, which includes GPL code [P: https://raw.githubusercontent.com/libigl/libigl/main/include/igl/copyleft/README.md]. Core is MPL-2.0 (file-level copyleft). C++ or Python only; from JS via subprocess. Determinism: no statement checked [unverified].

### CGAL
6.2.1 stable (4 Sep 2026), 6.1.4 (8 Dec 2026), 6.3 beta [P: https://github.com/CGAL/cgal/releases]. PyPI `cgal` 6.2.1 build (17 Dec 2026), Windows abi3 wheel, GPL-3.0-or-later [P: https://pypi.org/pypi/cgal/json]. The strongest exact toolbox (booleans, self-intersection tests, alpha wrapping, remeshing). Polygon Mesh Processing, AABB tree, Alpha Wrapping, Surface Mesh are **GPL**; 3D Subdivision is LGPL [P: https://doc.cgal.org/latest/Manual/packages.html]; commercial licences from GeometryFactory [P: https://www.cgal.org/license.html]. Fine privately; a problem if the engine ships. Heavy C++. At most a separate-process cross-check.

### OpenVDB
14.0.0 (29 Oct 2026) [P: https://github.com/AcademySoftwareFoundation/openvdb/releases]; Apache-2.0 [P: LICENSE]. Sparse level sets: excellent smooth unions, offsets, fillets for forks. Windows build is CMake + vcpkg, Python module off by default [P: README]; `openvdb` is not on PyPI and `pyopenvdb` 0.1.4 is from 2020 with no Windows wheel [P: pypi.org]. No JS binding found [unverified]. Easiest access is *through Blender*. Loses addresses (new topology).

### geometry-central
v1.1.0 (19 May 2026), MIT [P: https://github.com/nmwsharp/geometry-central]. Surface geodesics, intrinsic triangulations, direction fields: useful for addressing and relief on joined meshes. No booleans. C++; Python via `potpourri3d` 1.4.0 (25 Mar 2026, MIT, Windows wheels) [P: PyPI].

### OpenSubdiv
3.8.0 (feed stamp 23 Oct 2026), Tomorrow Open Source Technology License (modified Apache, trademark clause) [P: https://github.com/PixarAnimationStudios/OpenSubdiv]. Standard crease subdivision with limit-surface evaluation, which would give exact `evaluate(u,v)` on control cages. No joins. C++; no maintained JS binding found [unverified].

### meshoptimizer
v1.3 (27 Sep 2026), MIT, npm `meshoptimizer` 1.3.0 (25 Sep 2026) [P: https://github.com/zeux/meshoptimizer , npm]. Simplification and LOD. An export-stage tool; adopt under any option, not a modelling base.

### Others found
- **geogram** v1.10.2 (25 Nov 2026), BSD-3 [P: https://github.com/BrunoLevy/geogram]: exact predicates, booleans/CSG, remeshing, parameterisation. Best permissive alternative to CGAL for an independent checker. C++ build; no JS binding found [unverified].
- **pmp-library** 3.0.0 (2023), commits to Dec 2026, MIT: small remeshing/subdivision kit; releases slow.
- **MeshLib** 3.2.1 (23 Dec 2026), with wheels, but its licence is **non-commercial and education** [P: https://raw.githubusercontent.com/MeshInspector/MeshLib/master/LICENSE]. Excluded.
- **PyMeshLab** 2025.7.post1 (30 Jan 2026), GPL-3 [P: PyPI]: batch repair filters; offline checking only.
- **trimesh** 5.2.6 (21 Dec 2026), MIT; **gpytoolbox** 0.3.8 (6 Oct 2026), MIT: Python glue, not a base.
- **geometry3Sharp**: last NuGet release 2019; skip.

---

## 4. SDF / implicit libraries

- **Fidget** v0.6.0 (19 Dec 2026), MPL-2.0 [P: https://github.com/mkeeter/fidget]. Rust; JIT evaluation; its own Manifold Dual Contouring mesher; Rhai scripting; WASM build without JIT; `x86_64-pc-windows-msvc` is Tier 2 with CI [P: README]. Strong for blended organic bodies. Calling from JS means building a WASM or CLI wrapper in Rust.
- **libfive**: MPL-2.0 for library and Python bindings (other layers differ) [P: README]; no tagged release since 2017, commits to 17 Dec 2026. C++ with C API, Python and Guile. Windows build effort [unverified].
- **fogleman/sdf**: MIT; Python, marching cubes; last commit 10 Aug 2024, no releases. A reference for operators, not a dependency.
- **Curv**: last release 0.5 (2021), last commit 2023. Skip.
- **ImplicitCAD** (Haskell-Things/ImplicitCAD): 0.4.1.0 (Dec 2023). Haskell; skip.
- **Own SDF + Manifold `LevelSet`**: a smooth union of swept spheres/capsules written in JS and meshed by `LevelSet` gets forks with no further dependency **[judgement]**. All implicit routes share one weakness: the blended region has no parametric address unless we define one (e.g. project back to the nearest part and store blend weights).

---

## 5. Procedural and code-CAD tools

### Open CASCADE (OCCT), CadQuery, build123d, replicad, opencascade.js
OCCT V8_0_2 (26 Nov 2026), LGPL-2.1 with exception [P: https://github.com/Open-Cascade-SAS/OCCT/releases , OCCT_LGPL_EXCEPTION.txt]. build123d 0.15.0 (18 Dec 2026), Apache-2.0, Python >=3.12; `cadquery-ocp` 8.0.1.1.0 (5 Oct 2026) has Windows wheels for 3.11-3.14 [P: PyPI]. CadQuery 2.8.0 (22 Jun 2026). JS: `replicad` 1.2.2 (9 Dec 2026, MIT, over opencascade WASM); `opencascade.js` latest npm 1.1.1 (2020), LGPL [P: npm registry].
True fillets, sweeps and lofts on B-rep faces that have their own (u,v). But it is an engineering kernel: organic multi-branch blends are where NURBS filleting tends to fail, and leaves, petals and relief fit badly **[judgement]**. Not recommended as base.

### OpenSCAD (+ BOSL2)
OpenSCAD 2026.11-RC1 (15 Dec 2026), GPL-2.0 with CGAL linking exception [P: https://github.com/openscad/openscad , COPYING]; BOSL2 v2.0.794 (20 Dec 2026). Own language, CLI export, uses Manifold. Hard-surface CSG; no surface addresses or rigging. Gives nothing Manifold does not give directly. Skip.

### Infinigen (Princeton)
1.27.0 (9 Dec 2026), BSD-3 [P: https://github.com/princeton-vl/infinigen , PyPI]. Procedural plants, trees and **creatures** (beetle, bird, carnivore, crustacean, fish, herbivore, reptile, jellyfish, with rigging and animation utilities). Creature parts are addressed by `(length, yaw, rad)` along a skeleton curve, and are joined by boolean attach, remesh and smoothing around intersection curves [P: src/infinigen/assets/objects/creatures/README.md, util/joining.py, util/creature.py in the repo]. Close to our address idea; the best **reference design** found for creature assembly.
As a dependency: pins `bpy==4.2.0`, Python 3.11; on native Windows the minimal install is "experimental" and terrain "no" [P: https://raw.githubusercontent.com/princeton-vl/infinigen/main/docs/source/Installation.md]. BSD code, but it runs on GPL `bpy`. Built to make random varieties for synthetic data, not to take precise edits from an agent **[judgement]**. Borrow ideas and code; do not build on it.

### Dust3D (found during research)
1.1.6 (8 Jun 2026), commits to 23 Dec 2026, **MIT** [P: https://github.com/huxingyi/dust3d]. Node skeleton to mesh, with rigging, procedural animation (biped, quadruped, bird, fish, insect, snake, spider), UVs, GLB/FBX export. Its core (`dust3d/mesh`) has tube and stitch builders, a solid boolean and a seam recombiner [P: repo listing]. Batch mode (`-output`, `-paste-xml`) [P: application/sources/main.cc].
The closest open tool to "organic creature from a skeleton". Limits: C++/Qt GUI application; batch mode still creates a `QApplication` with OpenGL; appears to be essentially one maintainer; no JS binding; no documented headless API or determinism [unverified]. Worth a half-day trial as a creature blockout generator; its fork/stitch code is MIT reference material.

### Plant generators
- **ez-tree** 1.1.0 (15 Jan 2026), MIT, JS/Three.js [P: npm]: tree generator readable from our code. Whether its branches are welded forks or overlapping tubes: [unverified].
- **tree-gen** (GPL-3, Blender, last release 2021) and **modular_tree** (last release 2021, Blender): stale.
- **MakeHuman** 1.3.0 (May 2024): humans only.

---

## 6. Browser / JavaScript options

- **three.js** r188 (21 Dec 2026), MIT [P: https://github.com/mrdoob/three.js/releases]. Viewer and glTF export layer; already used. Not a modelling kernel.
- **three-mesh-bvh** 0.10.1 (9 Dec 2026), MIT [P: npm]. Closest point, raycast, triangle-pair intersection: the natural speed layer for the inspector and for `Obstacle.foot/clearance`. Runs in Node. Tolerant resting contact stays ours.
- **three-bvh-csg** 0.0.19 (24 Nov 2026), MIT. Self-described experimental; requires two-manifold input, warns results may not be fully manifold, and points to Manifold for robustness [P: https://raw.githubusercontent.com/gkjohnson/three-bvh-csg/main/README.md]. Preview only.
- **manifold-3d**: section 2. The main JS-native kernel.
- **replicad / opencascade.js**: section 5.
- **bitbybit** 1.8.3 (15 Dec 2026) [P: https://github.com/bitbybit-dev/bitbybit]: a JS CAD layer over several kernels. Licence and headless Node use not checked [unverified]. Not needed if we call Manifold directly.

---

## 7. Open-source alternatives to Houdini

One search found no maintained open-source Houdini equivalent for general 3D procedural modelling (https://alternativeto.net/software/houdini , secondary source).
- **Blender Geometry Nodes** is the practical answer (section 1).
- **Sverchok** 1.4.0 (5 Mar 2026), Blender add-on (GPL, licence file not re-read): parametric nodes; adds little for an agent that can write `bpy`.
- **ProtonGraph** (Godot, experimental), **K-3D**, **Nodi** (archived): not viable [secondary sources; unverified].
- **Gaffer** 1.7.9.0 (24 Dec 2026): VFX look-dev and lighting, not modelling **[judgement]**.
- Houdini Apprentice/Indie are not open source.

---

## 8. Licences and output

| Licence | Tools | Private use | Engine shipped to others | Game assets |
|---|---|---|---|---|
| MIT / BSD / Apache / TOST | Manifold, OpenVDB, geometry-central, meshoptimizer, geogram, Infinigen (own code), Dust3D, three.js, three-mesh-bvh, OpenSubdiv | free | free, keep notices | unrestricted |
| MPL-2.0 | libigl core, Fidget, libfive | free | publish changes to their files | unrestricted |
| LGPL-2.1 | OCCT | free | allow relinking/replacement | unrestricted |
| GPL | Blender/`bpy`, CGAL mesh packages, OpenSCAD, PyMeshLab, `igl::copyleft` | free | combined program must be GPL | program output not covered |
| Non-commercial | MeshLib | non-commercial only | no | risky |

Asset files are a separate matter from code. Exception to watch: if a tool copies its own content into output (bundled textures, preset meshes), that content's licence applies **[unverified per tool]**.

---

## 9. Three options, ranked

All of section 9 is **[judgement]** built on the facts above. Nothing was installed or tested.

### 1st: (A) Own JS core plus libraries

Our solvers stay the source of truth: carriers, addresses, height budgets, contacts, inspector. Add `manifold-3d` for solid unions, level-set blends and refinement; `three-mesh-bvh` for clearance and crossing queries; `meshoptimizer` for LOD. Forks: a JS skeleton (swept capsules/spheres with radii) joined either by boolean union (keeps addresses) or by smooth-union SDF through `LevelSet` (organic, loses addresses).

- **Why it wins:** the 33k lines are already JS and run in-process; Apache/MIT only, so any later shipping is free; matches "several small solvers, one shared language, no mesh as common base"; serial WASM gives the best determinism on offer; small install; viewer and core share one language.
- **What makes it lose:** (1) a spike shows Manifold joints look creased or lumpy and smoothing them destroys `{u,v}`; (2) re-addressing blended regions proves to be a research problem; (3) creature work needs sculpt-like shaping that we end up rebuilding; (4) the first usable creature takes months.

### 2nd: (C) Hybrid

Own core owns form and addresses; a separate-process Blender worker does selected operations (SDF Grid Fillet/remesh for creature bodies, final finishing and export), receiving mesh plus attributes and returning a mesh. One direction wherever possible.

- **Why it wins:** gets Blender's joint and finishing tools without rewriting the solvers; GPL stays confined to the small Blender script if the boundary is files or messages; degrades to (A) if Blender is removed.
- **What makes it lose:** two sources of truth (edits in Blender that cannot flow back to addresses); attribute transfer through remeshing is lossy; inspector must re-check Blender's output; version pinning of Blender and Python 3.13; more moving parts for an agent to debug.

### 3rd: (B) Blender as the base, solvers bridged in

Scene, meshes and operations live in Blender; our JS solvers run as a Node side process that sends vertex data in.

- **Why it wins:** the broadest capability on day one, creatures included; existing Blender MCP servers; Infinigen shows procedural creatures with joins and rigging are achievable this way; the live viewer is close to free.
- **What makes it lose:** mesh becomes the common base, which our own evidence argues against; exact `evaluate(address)` lives outside the host; JS/Python bridge for every solve; GPL if ever distributed; multithread nondeterminism; API churn. It flips to first if the goal becomes "good-looking creatures soon" and exact addresses and checked contacts matter less.

### Not ranked as bases
OCCT family (wrong kind of kernel), OpenSCAD (subset of Manifold), Infinigen (reference, not a base), Dust3D (GUI app; trial as blockout tool), CGAL (GPL), MeshLib (non-commercial), OpenVDB direct (build cost; reach it through Blender if needed).

### The case against (A), the top pick

The things missing today (forks, solid joints, refinement) are the hard part, and (A) does not hand any of them over finished:
- Manifold union gives a hard crease, not an organic collar, and there is no fillet call. The blend that does look organic (level set) throws away the addresses that are the reason to keep our own core.
- Manifold needs watertight solids, while much of our plant geometry is open sheets (leaves, petals). Leaf-on-stem therefore needs a thickening step that does not exist yet.
- Blender already ships Skin, voxel remesh, SDF fillet, sculpt and armatures. For creatures, (A) rebuilds what (B) has.
- The 33k lines are prototype solvers with recorded failures (the audit reports rejected and failing poses); "we already have the code" may overstate how much is reusable.
- Manifold 4.0.0 is weeks old and made breaking changes.

### Decide with one short spike (needs installs, so it was not run)

Build the same two joints both ways: a Y-fork with unequal radii, and a leaf base on a stem. Path 1: `manifold-3d` (union + smooth/refine, and `LevelSet` blend). Path 2: Blender SDF Grid Boolean + Fillet. Pass only if: zero self-crossings from an independent check; same output hash on 10 runs; `{part,u,v}` recovered on at least 95% of surface outside a declared blend band; joint smooth to the eye at close range. If path 1 fails on smoothness or addresses, take (C).

---

## 10. Ranking table

Scores: 3 good, 2 workable with effort, 1 weak, 0 absent. **[judgement]**

| Candidate | Plants | Creatures | Forks / organic joins | Addresses survive | Called from our JS | Headless, deterministic | Licence for later shipping | Maintained | Role |
|---|---|---|---|---|---|---|---|---|---|
| Own core + `manifold-3d` + `three-mesh-bvh` (A) | 3 | 1 | 2 | 3 | 3 | 3 | 3 | 3 | **Recommended** |
| Hybrid with Blender worker (C) | 3 | 3 | 3 | 2 | 2 | 2 | 2 | 3 | Fallback |
| Blender base (B) | 3 | 3 | 3 | 1 | 1 | 1 | 1 | 3 | Third |
| Infinigen | 2 | 3 | 2 | 2 | 0 | 1 | 1 (runs on `bpy`) | 3 | Reference |
| Dust3D | 1 | 2 | 3 | 0 | 1 | 1 | 3 | 2 | Trial / reference |
| Fidget / libfive (SDF) | 1 | 2 | 3 | 0 | 1 | 2 | 3 (MPL) | 3 / 2 | Possible blend engine |
| OpenVDB direct | 1 | 2 | 3 | 0 | 0 | 2 | 3 | 3 | Via Blender only |
| OCCT / build123d / replicad | 1 | 0 | 1 | 2 | 2 | 2 | 2 | 3 | No |
| CGAL | 1 | 1 | 2 | 1 | 0 | 3 | 0 (GPL) | 3 | Checker cross-check only |
| geogram | 1 | 1 | 2 | 1 | 0 | 2 | 3 | 3 | Permissive checker option |

---

## 11. Uncertain / not verified

1. Nothing was run. All fit, quality, speed and address-survival claims for Manifold and Blender are untested.
2. Determinism: Blender 5.x boolean/geometry-node repeatability; current state of Manifold issue #2080; identical output across machines for any option.
3. Exact scope of attribute propagation through Blender's Manifold boolean solver and SDF/remesh nodes.
4. Blender licence text was read through a search-result copy (direct fetch 403). Whether a JS core plus a separate GPL Blender script counts as one program is a legal judgement, not confirmed.
5. Dust3D: headless behaviour on Windows without a display session, determinism, maintainer count, licences of its bundled third-party code.
6. JS or WASM bindings for OpenVDB, OpenSubdiv, geogram: none found, not exhaustively searched. Fidget Python bindings and libfive Windows build not checked.
7. ez-tree branch topology (welded or overlapping).
8. bitbybit licence and headless use.
9. Houdini-alternative list rests on one secondary source.
10. GitHub feed dates can reflect edits, notably OpenSubdiv (3.7.0 and 3.8.0 show the same day).
11. CGAL per-package licences were read from the first part of the packages page only; packages listed here were in that part.
12. 33k line count of our solvers is taken from the task description, not recounted.
