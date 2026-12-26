# Waiting for the owner

On 2026-12-26 the owner said "continue through all phases without waiting for me". The build no longer stops at the points where the plan hands a step to the owner. Each such point is listed here, with what was done in the meantime.

Two rules while the owner is away:

- A choice made in the owner's place is provisional, can be undone, and is listed here as provisional.
- Nothing is recorded as approved by the owner until the owner says so in chat.

| # | Step | What the owner decides | Done in the meantime | State |
|---|---|---|---|---|
| 1 | 12 | Whether the finished plant looks right | Not built yet | open |
| 2 | 12 | How the stylised-to-realistic setting is expressed | Not built yet | open |
| 3 | 13 | Whether the plant's opening clip looks right | Not built yet | open |
| 4 | 4 | What "local radius" means at a join (D31) | Provisional: the mean distance of the seam from its middle, or half its greatest extent when it has ends. A declared radius over 1.1 times that is refused | open |
| 5 | 4 | How small a rounding still counts as smooth (D31) | Provisional: turning within 2% of the seam radius counts as one crease, so a 30 degree fillet narrower than about a tenth of the radius does not pass | open |
| 6 | 4 | Whether a sharp edge close to a join is the join's fault | Provisional: yes, within 0.45 local radii of the seam. A blend's last triangles may reach 2 local radii | open |
| 7 | 4 | Whether a surface may overhang itself without touching | Provisional: allowed when its normals agree with it | open |
| 8 | 4 | Whether a thorn resting on its tip counts as resting (D31 asks for opposing normals) | Provisional: yes, up to 0.02 mm deep, if it goes in and out on the same side | open |
| 9 | 5 | Whether the 5 degree crease mark (D31) is read with natural curvature taken out | Provisional: yes, as `src/contract/types.ts` says. Raw angles between neighbouring facets reach 12.4 degrees in the blend and 9.4 where the parts meet | open |
| 10 | 6 | Whether a leaf may differ from the prototype by one halving step (up to 0.0165 mm seen), and on purpose where the prototype cuts over 0.02 mm into the branch | The 1e-6 mm mark is recorded as not met | open |
| 11 | 6 | Whether 30 ms for a leaf means the median or the 95th percentile, and for which blades | The mark is recorded as not met: about 31 ms median on the front face of a 160 mm blade | open |
| 12 | 6 | Whether at most 10% growth is needed for all relief on a bud | Shown only for the default flower with the study's veins (7.4 to 7.6%). Other relief of the same height gives 11 to 20% | open |
| 13 | 6 | Whether obstacles in the contract get `axis` and `elsewhere` | Both are optional questions the leaf solver asks; not in `src/contract/types.ts` | open |
| 14 | 6 | Whether the contract gets a word for a hinge folded flat | Without it the fixture `hairpin-hinge` is refused, and the 41 of 41 mark is not met | open |
| 15 | 6 | Whether the contract gets a bound on motion that is not straight between frames | Without it two gasket motions are accepted where the study says unresolved | open |
