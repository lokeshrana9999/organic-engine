# Rigging, animation and export: from procedural organic mesh to Unreal (platform-agnostic)

Research date: 2026-12-25. Every claim carries a source URL and was checked on 2026-12-25 unless stated otherwise.
Tags: **[V]** verified on a primary source, **[S]** secondary source only, **[W]** weak source, **[U]** unverified / not confirmed, **[I]** my own inference or design judgement.

Sections are appended as found. Final recommendation is at the end.

## 1. Interchange formats into current Unreal

### 1.0 Current engine version
- **[V]** Unreal Engine 5.9 was released 2026-12-10. https://forums.unrealengine.com/t/unreal-engine-5-9-released/2880274 (checked 2026-12-25). Epic news post: https://www.unrealengine.com/news/unreal-engine-5-9-is-now-available
- **[S]** Coverage says 5.9 is the last major UE5 release before UE6 (early access planned 2027). https://www.tweaktown.com/rss/click/news/115245/?c=news-mf

### 1.1 Importer status
- **[V]** Interchange is the import framework; unsupported files fall back to the legacy framework. Its **FBX path is still Experimental** and off unless `Interchange.FeatureFlags.Import.FBX` is set; glTF/GLB and MaterialX are listed for Import Into Level. https://dev.epicgames.com/documentation/en-us/unreal-engine/importing-assets-using-interchange-in-unreal-engine
- **[V]** Legacy FBX pipeline uses **FBX 2020.2**; other export versions may be incompatible. Supports static mesh, skeletal mesh, animation, morph targets, materials/textures, scenes. https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-content-pipeline
- **[V]** Interchange options: Import LODs (needs Bake Meshes), Import Morph Targets, Build Nanite, Bone Influence Limit, Offset translation/rotation/scale. https://dev.epicgames.com/documentation/en-us/unreal-engine/interchange-import-reference-in-unreal-engine
- **[V]** USD support is labelled **Beta**. USD Stage lists static meshes, skeletal meshes, HISM, materials, lights, cameras, variants, animation, blend shapes; Stage content can be imported as assets. UsdPreviewSurface supported. https://dev.epicgames.com/documentation/en-us/unreal-engine/universal-scene-description-in-unreal-engine
- **[S]** A forum reply says the legacy USD importer is deprecated in favour of the Interchange OpenUSD importer. https://forums.unrealengine.com/t/required-structure-for-skeletal-mesh-nanite-assembly-using-usd-and-the-future-roadmap-for-nanite-foliage/2701126
- **[V]** 5.9 release notes add "automatic import of skeletal wind data directly from USD". https://dev.epicgames.com/documentation/en-us/unreal-engine/unreal-engine-5-9-release-notes

### 1.2 Known importer gaps
- **[V]** **glTF skeletal meshes are truncated to 4 influences per vertex** by the Interchange glTF importer (reported on 5.8, 2026-08-20; Epic ticket UE-392966 still open per tracker search, target fix "43.00" [S]). Extra JOINTS_1/WEIGHTS_1 sets are dropped. https://forums.unrealengine.com/t/interchange-gltf-importer-truncates-skeletal-mesh-bone-influences-to-4-per-vertex/2745391 and https://issues.unrealengine.com/issue/UE-392966 (tracker page itself returned 403; status from search snippet [S]). Whether 5.9 fixed it: **[U]** (no matching item seen in 5.9 notes).
- **[S/W]** Forum reports, not reproduced by me: glTF skinned mesh gets Import Offset applied twice (https://forums.unrealengine.com/t/interchange-gltf-skinned-mesh-gets-import-offset-applied-twice-bones-only-once/2875623); 5.8 glTF pipeline preset splits a skinned file into several skeletal meshes, a regression from 5.7 (https://forums.unrealengine.com/t/ue-5-8-gltf-skinned-gltf-splits-into-several-skeletal-meshes-the-shipped-gltf-pipeline-preset-ships-do-not-combine-regression-from-5-7/2740512); glTF morph targets import without animation curves on 5.5 (https://forums.unrealengine.com/t/ue5-5-gltf-morph-targets-are-imported-but-no-animation-curves/2051604).

### 1.3 Skinning limits in the engine
- **[V]** Default skinning cap is 4 or 8 influences by platform; "Unlimited Bone Influences" mode is capped **in practice at 12** by source data storage. 16-bit bone indices needed above 256 bones per section (project setting). https://dev.epicgames.com/documentation/en-us/unreal-engine/skeletal-mesh-rendering-paths-in-unreal-engine

### 1.4 Nanite
- **[V]** Nanite Skeletal Mesh is supported (one draw call; uses animation LODs, no geometry LODs). **Morph targets are not supported with Nanite.** Only Opaque/Masked blend modes; WPO is limited and must be clamped; per-vertex tangents not stored. https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-virtualized-geometry-in-unreal-engine
- **[V]** **Nanite Foliage is Experimental** (5.9 docs): skinning (bone hierarchy) replaces WPO for wind; Dynamic Wind plugin experimental, global wind direction only, no collision; assemblies hold up to 65k part instances. Wind skeletal data comes from JSON or a USD schema. https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-foliage
- **[V]** Nanite Assemblies: authored via USD (`NaniteAssemblyRootAPI`, `NaniteAssemblyExternalRefAPI`, `NaniteAssemblySkelBindingAPI`), experimental helper plugins; parts bind to bones with weights but **part vertices are not skinned** (rigid in bind pose); no nested assemblies. https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-assemblies

### 1.5 Units and axes
- **[V]** glTF: right-handed, **+Y up**, +Z forward, -X right; linear units **metres**. https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html and https://raw.githubusercontent.com/KhronosGroup/glTF/main/specification/2.0/Specification.adoc
- **[I]** Unreal is left-handed, Z-up, centimetres; the importer converts (GLTF import scale default 100 in the older Python API, https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/GLTFImportOptions?application_version=4.27 [S, old version]). Our data is mm, right-handed, +Z up: for glTF write metres, map (x, y, z) -> (x, z, -y). That is a proper rotation, so winding is preserved.

### 1.6 USD, FBX, licensing
- **[S]** Epic's "USD UE Format Support" article (search excerpt; page body not retrievable): Interchange USD changes listed for 5.5-5.8; blend-shape-only animation is not supported (needs joint animation too); 5.8 added import of separated skeletal meshes. https://dev.epicgames.com/community/learning/knowledge-base/jB8v/unreal-engine-usd-ue-format-support
- **[S]** Importing USD through Interchange applies Dynamic Wind data to skeletons carrying that schema. https://dev.epicgames.com/documentation/unreal-engine/dynamic-wind-for-nanite-foliage-in-unreal-engine
- **[U]** How UE 5.9 converts USD `metersPerUnit` / `upAxis` (not found in retrieved docs).
- **[V]** OpenUSD licence: Tomorrow Open Source Technology License 1.0 (modified Apache 2.0). https://raw.githubusercontent.com/PixarAnimationStudios/OpenUSD/release/LICENSE.txt . Latest release seen: v26.08 **[S]** https://aousd.org/blog/announcing-openusd-v26-08-key-features-and-improvements/
- **[V]** UsdSkel: any number of influences per point (`elementSize`), blend shapes with in-betweens. https://openusd.org/release/api/_usd_skel__schemas.html
- **[V]** FBX SDK: proprietary Autodesk EULA, free to download, current 2020.3.12. https://aps.autodesk.com/developer/overview/fbx-sdk . Older (2020) terms require the Autodesk notice on redistribution **[S]** https://unity.com/legal/autodesk-fbx
- **[V]** We do not need the FBX SDK: Blender has its own GPL-2.0-or-later FBX exporter (shape keys included) https://raw.githubusercontent.com/blender/blender/blender-v5.3-release/scripts/addons_core/io_scene_fbx/export_fbx_bin.py ; **ufbx** (MIT or public domain) can read FBX for tests https://github.com/ufbx/ufbx
- **[S]** Blender 5.3 released 2026-11-10, 5.3.1 on 2026-12-08 (search excerpt; blender.org returned 403). https://www.blender.org/releases/5-3/

### 1.7 Format matrix (into Unreal 5.9)
Yes = documented; codes as above.

| Capability | glTF/GLB | FBX | OpenUSD |
|---|---|---|---|
| Static mesh | yes **[V]** | yes **[V]** | yes **[V]** |
| Skeletal mesh | yes, **4 influences max** **[V]**; 5.8 splitting/offset bugs reported **[S]** | yes **[V]**, engine cap practical 12 | yes **[V]**, Beta |
| Skeletal animation | yes **[I from forum reports]**; no feature matrix found **[U]** | yes **[V]** | yes **[V]**, Beta |
| Morph targets | yes, animation-curve bugs reported on 5.5 **[S]** | yes, mature **[V]** | yes; blend-shape-only animation unsupported **[S]** |
| Vertex-cache animation | none in glTF (morphs only) **[I]** | FBX cache import not documented **[U]**; use Alembic | time-sampled points -> Geometry Cache **[S]** |
| Materials | PBR metallic-roughness, some extensions **[S]** | basic materials + textures **[V]** | UsdPreviewSurface, MDL **[V]**, MaterialX fixes in 5.9 **[V]** |
| LODs | no core glTF LOD; UE handling **[U]** | Interchange "Import LODs" **[V]**; LOD groups **[U]** | **[U]** |
| Nanite (static/skeletal) | "Build Nanite" on import **[V]** | same **[V]** | same, plus Assemblies via USD schemas **[V]** |
| Nanite Foliage wind/assemblies | no carrier **[U]** | no carrier **[U]** | **yes, the documented authoring route** **[V]** |
| Units / axes | metres, +Y up, right-handed; converted on import | file-declared; Convert Scene Unit option **[S]** | `metersPerUnit`, `upAxis` metadata; UE handling **[U]** |
| Spec/tool licence | open spec, permissive tools **[I]** | closed format; SDK EULA | TOST 1.0 **[V]** |
| Importer maturity | Interchange, no legacy fallback **[S]** | legacy stable path; Interchange FBX **Experimental** **[V]** | **Beta** **[V]** |

**Master vs delivery [I]:** the true master is neither: it is the procedural recipe plus solver data (float64, mm, +Z up) in the engine repo. Canonical exported asset: **GLB** (open, validatable, writable from Node, every engine). Unreal delivery: **GLB** by default with <= 4 influences; **FBX** (via Blender) if a canary import shows glTF problems; **USD** when Nanite Foliage/Assemblies are wanted.

<!-- S1 -->

## 2. Rigging and skinning

### 2.1 Classical weighting
| Tool | Code licence | What it needs | Notes |
|---|---|---|---|
| Blender "With Automatic Weights" (bone heat) | GPL-2.0-or-later **[V]** https://raw.githubusercontent.com/blender/blender/blender-v5.3-release/source/blender/editors/armature/meshlaplacian.cc | triangulated surface + bone segments | Baran & Popovic 2007 heat method with ray visibility; errors out with "failed to find solution for one or more bones" **[V]** (same source). Tracker reports: fails on disconnected islands, non-manifold geometry, small scale **[S]** https://projects.blender.org/blender/blender/issues/45493 , /issues/84609 , /issues/90340 |
| Rigify | GPL-2.0-or-later, add-on 0.6.10 **[V]** https://raw.githubusercontent.com/blender/blender/blender-v5.3-release/scripts/addons_core/rigify/__init__.py | hand-placed metarig | Builds animator control rigs from templates; game export should carry only deform bones **[I]**. No plant metarig known **[U]** |
| libigl bounded biharmonic weights | MPL2 core; `copyleft/tetgen` wrapper makes you accept **AGPLv3** **[V]** https://libigl.github.io/license/ | **tetrahedral volume mesh** + handles; active-set QP or Mosek (commercial) **[V]** https://libigl.github.io/tutorial/ | Smooth, high quality, but tet-meshing thin petals/leaves is the weak point **[I]** |
| Geodesic-voxel binding (Dionne & de Lasa 2013), surface heat-method distance | implementations not surveyed **[U]** | voxelised volume / surface | Good candidate for non-watertight organic meshes if written in-house **[I]** |

- **[I]** Petals, leaves and stems are typically many open, disconnected sheets: the worst case for bone heat.

### 2.2 Learned auto-rigging
| Model | Code | Weights | GPU / OS | Fit for us |
|---|---|---|---|---|
| UniRig (SIGGRAPH 2025) | MIT **[V]** | MIT on model card **[V]** https://huggingface.co/VAST-AI/UniRig | **>= 8 GB VRAM** to generate **[V]**; CUDA builds of spconv/torch_scatter/flash-attn; OS not stated | Does not meet 6 GB. https://github.com/VAST-AI-Research/UniRig |
| SkinTokens / TokenRig (successor, 2026) | MIT **[V]** https://github.com/VAST-AI-Research/SkinTokens | MIT on card **[V]** https://huggingface.co/VAST-AI/SkinTokens | **>= 14 GB VRAM** **[V]** | No. A community C++/GGML port runs on CPU/Vulkan (skin-tokens.cpp) **[W/U]** https://x.com/wecraveai/status/2094645329220255760 |
| MagicArticulate | Apache-2.0 **[V]** https://github.com/Seed3D/MagicArticulate | apache-2.0 tag **[V]** https://huggingface.co/Seed3D/MagicArticulate | **4.6 GB VRAM** **[V]**; CUDA 11.8 + flash-attn; Windows not stated | Only one here with a stated figure under 6 GB; skeleton generation |
| Puppeteer | Apache-2.0 **[V]** https://github.com/Seed3D/Puppeteer | apache-2.0 tag **[V]** https://huggingface.co/Seed3D/Puppeteer | VRAM not stated; CUDA 11.8; FBX export via bpy 4.2 | Skeleton + weights + video-driven animation; 6 GB **[U]** |
| RigNet (2020) | **GPL-3.0** **[V]** https://github.com/zhan-xu/RigNet | no licence stated **[V]** | tested on Windows 10/CUDA 10.1; Python 3.7, old stack | Dated; weights licence unclear: avoid |
| Anymate | **no licence file** **[V]** https://github.com/yfde/Anymate | none stated | Linux-oriented scripts | Do not use (all rights reserved by default **[I]**) |
| RigAnything (Adobe, SIGGRAPH 2025), RigMo (CVPR 2026) | release/licence not confirmed **[U]** | **[U]** | **[U]** | https://arxiv.org/abs/2502.09615 , https://arxiv.org/abs/2601.06378 |

- **[I]** A model-card licence tag does not settle training-data rights (several use ModelsResource / VRoid Hub / Objaverse-derived sets, per the SkinTokens README). Matters if assets are ever sold.
- **[U]** None of these publish evidence of good results on plants. Windows support is unstated for all but RigNet.

### 2.3 Rigs from our own procedural structure (recommended primary)
**[I]** The generator already knows the hierarchy (stem axis, branch graph, petal/leaf midribs, limb chains, segment parameters). So:
1. Emit joints along those curves at generation time (parent links, rest transforms), with a per-part bone budget as a parameter.
2. Emit weights analytically: for each vertex, its part id and longitudinal parameter t give the two bracketing joints (smoothstep blend), plus a junction blend to the parent part. At most 4 influences by construction, which also dodges the Unreal glTF truncation (section 1.2).
3. Deterministic, headless, no GPU, no licence issue, exact for disconnected sheets, and inspectable by an agent ("vertex 123: petal 4, t=0.6, weights ...").
4. Fallbacks for free-form bodies (creature torso blends): Blender bone heat on a watertight voxel-remeshed proxy, then transfer weights to the render mesh; BBW or a learned model only if that is not good enough.

<!-- S2 -->

## 3. Solver-driven motion bones cannot reproduce

Our solvers give per-pose vertex positions with (assumed) constant topology. Constant vertex count and order across poses is a precondition for every option below **[I]**.

### 3.1 Options
| Option | Unreal | Portability | Limits / facts |
|---|---|---|---|
| **Baked bones** (several joints per petal/leaf, rotations keyed from solver poses) | Skeletal Mesh + AnimSequence; works with Nanite Skeletal Mesh and foliage wind | Best: every engine and format | Cannot reproduce cupping, cross-curl, stretching beyond joint density **[I]**. Fit tool: Dem Bones, **BSD-3**, C++/Eigen, derives bones + LBS weights from mesh sequences **[V]** https://raw.githubusercontent.com/electronicarts/dem-bones/master/LICENSE.md |
| **Morph targets** (keyframe shapes, cross-faded) | Skeletal Mesh morphs, any number per file, curves drive them **[V]** https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-morph-target-pipeline-in-unreal-engine ; **not supported with Nanite** **[V]** (Nanite docs) | Very good: core glTF 2.0; clients SHOULD support at least 8 morphed attributes **[V]** https://raw.githubusercontent.com/KhronosGroup/glTF/main/specification/2.0/Specification.adoc ; UsdSkel supports in-between shapes **[V]** https://openusd.org/release/api/_usd_skel__schemas.html | Linear between keyframes; curled leaves need several in-betweens. UE import of USD in-betweens **[U]**. UE glTF animation-curve bugs reported on 5.5 **[S]** |
| **Alembic** -> Geometry Cache, or -> Skeletal Mesh with PCA morph bases | Both supported; tris/quads only; Geometry Cache cost scales with vertices; materials come from face sets **[V]** https://dev.epicgames.com/documentation/en-us/unreal-engine/alembic-file-importer-in-unreal-engine | DCC-friendly (BSD-3 **[V]** https://raw.githubusercontent.com/alembic/alembic/master/LICENSE.txt ), weak for real-time engines outside Unreal **[I]** | No skeleton, no blending with other animation. Geometry Cache + Nanite: not supported as far as found **[U]** |
| **Vertex animation textures** | Epic AnimToTexture (experimental plugin, skeletal input) https://dev.epicgames.com/documentation/unreal-engine/API/Plugins/AnimToTextureEditor ; legacy tool: **max 8192 vertices** per 2D texture, 16-bit float offsets, precision drops with distance from rest **[V, legacy tool]** https://dev.epicgames.com/documentation/unreal-engine/vertex-animation-tool-in-unreal-engine ; SideFX VAT wraps rows, so no hard 8192 cap **[S]** https://www.sidefx.com/docs/houdini//nodes/out/labs--vertex_animation_textures-3.1.html | Poor: textures plus an engine-specific shader per engine **[I]** | Cheap for many instances; Unreal applies it via WPO, which Nanite supports only in limited, clamped form **[V]** (Nanite docs) |

### 3.2 Size estimate, 10k-vertex flower, 60 frames (arithmetic, **[I]**)
- Raw per-frame positions (float32 x3): 10,000 x 60 x 12 B = 7.2 MB.
- 8 morph targets, position + normal deltas: 10,000 x 8 x 24 B = 1.9 MB before sparse storage.
- VAT RGBA16F position + normal: 10,000 x 60 x 16 B = 9.6 MB uncompressed.
- 200 baked bones, TRS per frame (40 B): 0.5 MB. Cheapest and most reusable.

### 3.3 Recommendation
**[I]** Hybrid, chosen per asset by measured error: (1) bake to bones; compute max and RMS vertex error in mm against solver positions for each pose; (2) if over tolerance, add corrective morph targets on the residual (bones carry rotation, morphs only the curl, so linear blending is accurate); (3) Alembic only for hero one-off growth shots; (4) VAT only for large instanced crowds/fields, generated as an optional Unreal-side output. Keep per-pose positions in the source data so any of these can be re-baked.

<!-- S3 -->

## 4. Finishing steps (headless, Windows, licences)

| Step | Tool | Licence | Headless on Windows | Notes |
|---|---|---|---|---|
| UVs | procedural (u,v) from the generator | ours | yes | **[I]** Best option: tubes and sheets have natural parameters; only packing is needed |
| UV unwrap/pack | **xatlas** | MIT **[V]** https://github.com/jpcy/xatlas | yes: C++ library, MSVC build; WASM npm `xatlasjs` 0.2.0, MIT, 2024-09-28 **[V]** https://registry.npmjs.org/xatlasjs | Node use of the three.js wrapper is "not tested" **[V]** https://github.com/repalash/xatlas-three |
| Normal/AO baking | Blender Cycles "Selected to Active" | Blender GPL | `blender --background --python` **[I]**, baking manual https://docs.blender.org/manual/en/5.1/render/cycles/baking.html **[S]** | Tangent-space normals are the animation-safe default **[S]**. Set a cage/extrusion distance; thin double sheets are prone to ray bleed **[I]** |
| Retopology | **Instant Meshes** | BSD-3 **[V]** https://raw.githubusercontent.com/wjakob/instant-meshes/master/LICENSE.txt | yes: `-o` batch mode, `-d` deterministic **[V]** https://raw.githubusercontent.com/wjakob/instant-meshes/master/src/main.cpp ; Windows binaries offered | 94 open issues, maintenance unclear **[V]** https://github.com/wjakob/instant-meshes |
| Retopology | **QuadriFlow** | MIT; Eigen sparse Cholesky part is LGPL unless `-DBUILD_FREE_LICENSE=ON` **[V]** https://github.com/hjwdzh/QuadriFlow | CLI; Windows build via CMake claimed, no steps given **[V]** | Needs manifold input. Blender also exposes it as a remesh operator **[I]** |
| LODs | **meshoptimizer** / gltfpack v1.3, 2026-09-25 | MIT **[V]** https://github.com/zeux/meshoptimizer , https://api.github.com/repos/zeux/meshoptimizer/releases/latest | yes: npm `meshoptimizer` and `gltfpack` (WASM/native) | Attribute-aware simplify; skin weights need no special update, renormalise if passed as attributes **[V]** (README) |
| glTF read/write/process | **glTF-Transform** 4.5.1 | MIT **[V]** https://registry.npmjs.org/@gltf-transform/core | yes: Node | Fits our JS stack https://github.com/donmccurdy/glTF-Transform |
| FBX / USD / Alembic export | Blender add-ons/exporters | GPL | yes (background) **[I]** | glTF exporter add-on 5.3.43: shape keys and shape-key animation on by default; 4 influences by default, "Include All Bone Influences" off **[V]** https://raw.githubusercontent.com/blender/blender/blender-v5.3-release/scripts/addons_core/io_scene_gltf2/__init__.py |

- **[I]** Retopology is mostly unnecessary for us: the generator can emit clean, chosen-resolution topology. Keep Instant Meshes/QuadriFlow for boolean/voxel-fused creature bodies.
- **[I]** LODs: regenerate from procedural parameters at lower tessellation first (keeps petals and silhouettes); use meshoptimizer for fused or dense parts. Nanite static meshes need no LODs; Nanite skeletal uses animation LODs (section 1.4).
- **[I]** Licensing: GPL covers Blender and add-on code, not exported assets. Running Blender as a separate process driven by our scripts keeps the GPL boundary at the scripts that `import bpy`; get proper advice before distributing the engine **[U]**.

### 4.1 Materials
- **[I]** Portable baseline: glTF metallic-roughness (base colour, normal, ORM, alpha MASK, doubleSided). Unreal-specific shading (two-sided foliage, subsurface, wind) is not carried by the interchange file; apply it as Unreal material instances after import.
- **[S]** Unreal's glTF material path exposes sheen, iridescence, specular, transmission and volume parameters; no official list of supported KHR extensions found **[U]** (search over dev.epicgames.com).
- **[S]** (search excerpt) For Nanite foliage, Epic advises against alpha-masked cards (overdraw, mask cost) in favour of real geometry, Assemblies and Voxels https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-foliage . Our procedural leaves as real geometry suit this.

<!-- S4 -->

## 5. Validation without Unreal

### 5.1 Khronos glTF Validator
- **[V]** Apache-2.0; npm `gltf-validator` latest 2.0.0-dev.3.10 (2024-10-22); CLI and Node, JSON report, non-zero exit on errors. https://github.com/KhronosGroup/glTF-Validator , https://registry.npmjs.org/gltf-validator
- **[V]** Catches (issue codes, https://raw.githubusercontent.com/KhronosGroup/glTF-Validator/main/ISSUES.md ):
  - skins: joint index out of range or duplicated, non-normalised/negative weights, JOINTS/WEIGHTS mismatch, bad inverse-bind matrices, no common skeleton root;
  - animation: non-increasing times, non-unit quaternions, wrong output counts, weights channel on a mesh without morphs;
  - morphs: unequal target counts, wrong attribute counts;
  - data: accessor min/max mismatch, invalid floats, non-unit normals, missing tangent space, degenerate triangles (information only), broken images.
- **[I]** Does not catch: wrong scale/axis, flipped winding, self-intersection, bad deformation, ugly weights, UV overlap, >4 influences being legal yet truncated by Unreal.

### 5.2 Our own checks (all scriptable now) **[I]**
1. Geometry: manifold/open-edge report per part, degenerate and duplicate faces, outward normals, triangle count against budget.
2. Rig: <= 4 influences (strict until the UE bug is fixed), weights sum to 1, no unweighted vertices, no unused joints, bone count against budget, single root, no non-uniform bone scale.
3. **Deformation fidelity: skin the exported file with a reference LBS evaluator and compare to solver positions per pose (max/RMS mm).** This is the most valuable agent-facing inspect/fix loop.
4. Scale/axis: assert bounding box of the exported file equals the source in metres with +Y up.
5. UV: in [0,1], overlap and texel-density report.
6. Round-trip: import GLB/FBX/USD into headless Blender, re-evaluate poses, compare; render turntable and pose sheets for visual review.
7. USD: `usdchecker` (ships with OpenUSD) **[U]** for exact rule coverage.

### 5.3 What only a real Unreal import can prove **[I, grounded in section 1]**
- Importer behaviour: influence truncation, double import offset, skeletal mesh splitting, morph curve loss, bone-name/root handling, unit and handedness conversion.
- Nanite build result, Nanite Foliage/Assembly setup, Dynamic Wind data.
- Material appearance (two-sided, masked, tangent basis: Unreal uses MikkTSpace-style tangents; verify baked normals), shadows, LOD transitions.
- Animation compression error, physics asset, performance.
Plan: once Unreal 5.9 is installed, add an automated editor import test (Python) on a fixed set of canary assets, run on every exporter change.

<!-- S5 -->

## 6. Budgets

### 6.1 Sourced figures
| Figure | Value | Source and strength |
|---|---|---|
| Influences per vertex, engine | 4 or 8 default by platform; practical max 12 | **[V]** https://dev.epicgames.com/documentation/en-us/unreal-engine/skeletal-mesh-rendering-paths-in-unreal-engine |
| Influences via glTF into UE | 4 | **[V]** forum ticket, section 1.2 |
| MetaHuman influence cap by LOD | 12 (LOD0-2), 8 (LOD3-5), 4 (LOD6-7) | **[S]** search excerpt of Epic MetaHuman docs https://dev.epicgames.com/documentation/en-us/metahuman/metahuman-dna-rig-definition-and-rig-operation . Humans, not creatures |
| Mobile limits | 75 bones per section/mesh, 65k vertices | **[V, but UE 4.27 page = old]** https://dev.epicgames.com/documentation/en-us/unreal-engine/meshes-for-mobile-platforms?application_version=4.27 |
| 16-bit bone index | needed above 256 bones per section | **[V]** rendering-paths page |
| Fortnite-style (low-end/stylised) LOD0 -> LOD3 **vertices**, trees | small 1,700 -> 150; medium 5,000 -> 1,200; large 15,000 -> 2,000 | **[V]** https://dev.epicgames.com/documentation/fortnite/fortniteready-assets-best-practices-in-fortnite . A floor, not a PC hero budget |
| Same, textures / materials | <= 2048, power of two; 512 for mobile/Switch; ideally one material | **[V]** same page |
| Fab listing textures (UEFN) | max 8192, <= 4096 recommended | **[V]** https://dev.epicgames.com/documentation/en-us/fab/asset-file-format-and-structure-requirements-in-fab |
| Nanite Foliage example tree | 41 M triangles, 12 assembly parts, 2,160 part instances, **850 bones** | **[V]** https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-foliage (experimental feature, showcase not budget) |
| Nanite skinning cost | about 100,000 bones updated in about 0.1 ms GPU | **[V]** same page |
| Trees LOD0 (artist rule of thumb) | hero 8-15k tris, background 3-6k, bush 500-2k | **[W]** third-party blog https://shint.tools/blog/unreal-engine-foliage-optimization |
| Characters LOD0 (rule of thumb) | about 40-50k tris | **[W]** forum/blog results; no authoritative creature budget found |

### 6.2 Proposed working presets (my judgement, **[I]**, tune by profiling)
| Preset | LOD0 tris | Bones | Influences | Textures |
|---|---|---|---|---|
| Small plant / instanced | 0.5-3k | 0-30 | 4 | 512-1k |
| Hero plant (non-Nanite) | 10-30k | 50-150 | 4 | 1-2k |
| Creature, standard | 15-50k | 40-75 (mobile-safe at <= 75) | 4 | 2k |
| Creature, hero | 50-120k | 75-250 | 4 (8 only via FBX) | 2-4k |
| Nanite variant | source-density geometry | per above / per foliage wind | 4 | 2-4k |

No official Epic PC/console triangle or bone budget for plants or creatures was found **[U]**.

<!-- S6 -->

## 7. Recommendation

### 7.1 Recommended pipeline: "generator-rigged GLB" (all **[I]**, built on the evidence above)
1. **Generate** mesh + joint graph + part ids + (u,v) from the same procedural parameters. Keep topology constant across poses. Store source data in mm, +Z up, float64.
2. **Weights** analytically, <= 4 influences, one root. Blender bone heat on a voxel proxy only as fallback for fused creature bodies. No ML dependency in v1.
3. **Motion**: bake solver poses to bones (own fitter; Dem Bones if needed) -> measure per-pose error in mm -> add corrective morph targets only where over tolerance.
4. **Finish**: xatlas pack; analytic or Blender-baked normals/AO; LODs by re-generation, meshoptimizer otherwise; glTF metallic-roughness materials, leaves as geometry.
5. **Export** GLB from Node (glTF-Transform), mm -> m, (x,y,z) -> (x,z,-y).
6. **Inspect/fix loop** for the agent: glTF Validator + own geometry/rig checks + reference skinning error report + headless Blender round-trip renders.
7. **Pose/animate**: agent sets joint rotations or solver parameters over MCP; clips stored as glTF animations.
8. **Unreal gate** (once 5.9 is installed): scripted canary import of a static plant, a skinned creature, a morphing flower; then decide on Nanite.

Why: fewest moving parts, Node-native, no GPU or weight-licence question, works with Nanite Skeletal when an asset needs no morphs, portable to Godot/Unity/web.

Known trade-offs: assets with morph targets cannot use Nanite; 4 influences; Unreal-specific shading and wind are set up in-engine.

### 7.2 Strongest runner-up: "Blender as rig/export hub -> FBX for Unreal"
Node writes mesh/rig/pose data; headless Blender 5.3 builds armature, weights and shape keys, bakes, and exports FBX (Unreal) plus GLB (portable).

It wins if any of:
- the canary shows Unreal's glTF skeletal/morph import is broken on 5.9 (splitting, offset, morph curves);
- an asset needs more than 4 influences (up to 12 in-engine) while UE-392966 is unfixed;
- LOD groups or other Unreal import conventions are only reliable through FBX;
- generator-side weighting proves poor and Blender's weighting/transfer tools become central anyway.
Cost: GPL scripting boundary, slower loop, a second coordinate conversion to test, FBX is closed and only partly validatable.

### 7.3 Third option to revisit: OpenUSD
Wins when Nanite Foliage leaves Experimental and dense vegetation with wind/assemblies becomes a goal, or when Unreal's Interchange USD import leaves Beta. Emit it as an extra output then; do not build v1 on it.

### 7.4 Unverified items to close
- glTF influence truncation status in 5.9.
- Full Interchange glTF feature/extension matrix; glTF LOD handling.
- UE handling of USD `metersPerUnit`/`upAxis` and in-betweens.
- Geometry Cache with Nanite.
- UniRig/SkinTokens/Puppeteer on Windows; Puppeteer VRAM; MagicArticulate on Windows with 6 GB; quality on plants (none tested).
- Weight training-data rights; GPL boundary for distributing bpy scripts.
- Official PC/console budgets for plants and creatures.
- Blender docs/release notes (403 to the fetcher); Blender 5.3 dates from search excerpt.
- Nothing here was installed or executed: all importer behaviour is from documents and forum reports.

<!-- end -->

