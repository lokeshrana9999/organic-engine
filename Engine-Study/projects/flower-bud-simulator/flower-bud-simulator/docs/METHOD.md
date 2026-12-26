# How the core works

An artist-directed geometric model. It does not model growth, stress or material behaviour. Units are mm and degrees, right-handed, z up.

## 1. One profile per ring
A petal's spine follows a pitch angle θ(s) from the vertical, with s the arc length:

    R(s) = r₀ + ∫ sin θ ds      Z(s) = z₀ + ∫ cos θ ds      θ = θ_closed + p · (θ_open − θ_closed)

p is the ring's progress, from its start, duration and easing. θ_closed is solved so that the bud reaches the requested belly radius and heads for the tip radius. Near the tip the wound margins may leave no room for that radius; the profile then follows the smallest radius at which they still fit around the axis. A tip radius below about 1 mm therefore means "as tight as possible"; θ_open comes from the open angle and recurve. Over the attachment strip θ does not contain p.

## 2. One height field per ring
All petals of a ring are heights over the same profile. With N the profile normal and φ the azimuth:

    ρ = r̂(φ) · R + h · N_ρ      z = Z + h · N_z

r̂ is the base ellipse divided by its mean radius. A circle is the case r̂ = 1, so round and oval bases run the same code.

    h_J = S(φ − c_J) + E · (S(φ − c_J) + lift) + up_J − down_J + D

| Term | Role |
|---|---|
| S | Increasing spiral shared by the ring. Neighbours sit one spacing apart along the normal: half of both thicknesses, plus clearance, plus an allowance for flat facets. Dimensions, azimuth shifts and the oval widen it where needed. |
| up, down | Cup, edge roll, tip curl. Each petal takes a running 4-norm over the shapes of the petals below it (up) or above it (down), so a curled petal lifts what lies on it. |
| E ≥ 0 | Extra spacing where the surface is sloped, because distance = spacing · cos(slope). |
| D ≥ 0 | Outward displacement of the whole stack, to make room for an inner ring or for the wound-up margins at the axis. |

E and D are smooth splines (13 × 24 coefficients per ring) that fade to zero at the strip.

**Apex lean.** The neck of the bud (its top 22%, or more for a large lean) is shifted sideways, scaled by how closed the bud is. The axis stays straight below. From above, the hole at the outer tips then lies over the wall of the neck instead of over the holes below it. The petal spacing in the neck allows for the slope.

**Order exceptions.** Two neighbours swap by trading their levels in S over the full length of their overlap. A swap over part of an overlap would push the petals through each other and is refused. Cycles are searched among petals that share an area.

## 3. Lengths
Rows are closest in the outer half of a petal, where the bud is tightest. Columns on the inward half are spread so that all facets of the wound margin turn by the same angle. Rows and columns are placed by stepping until the straight distance to the previous node equals the authored distance: along the spine, then outward from the spine in every row. Where that does not settle quickly the step is bracketed. Displaced petals slide; they do not stretch. Area is not held; it is measured.

## 4. Fit
Rings are solved from the inside out. Each pass measures, against the current field, the missing room between rings (nodes of each side against the other), at the axis, and on slopes. It adds the missing amount to D or E, faded over 11 or 13 mm, and generates the ring again. It stops when nothing is missing by more than 0.004 mm, or after `fit.iterations` passes. D and E start from zero every time, so there is no history.

If a petal needs more displacement than `fit.maxOffset`, the result is `infeasible` and names the petals. The attempted mesh is returned for inspection; its lengths are not reliable then.

Inside a closed bud, cup, roll and curl give way unless `hold` is 1. Requested and achieved values are reported apart.

## 5. Solid and check
Each petal is offset by half its thickness along the field normal and closed with a rounded rim. The final triangles are tested pair by pair (plane-interval test, bounding-box trees), petals against petals, against themselves and against the base. The strip enters the base by design; those triangles are excluded by id.

If triangles cross although the budget is not used up, more room is planted there and the pose is solved again, at most four times. With `validate:false` neither check nor repair runs, so such a preview can differ from the checked pose.

## 6. What is guaranteed
True by construction:
- A pose depends on the request and the opening only. Forward, backward and fresh builds give the same bits on the same machine and engine.
- The attachment strips do not move with the opening, bit for bit.
- Petal ids and connectivity change only through `rebind`.
- `ok` means the triangle test found no crossing in that pose.

Sampled observations, with their numbers in `results/`:
- Freedom from crossings between tested openings (`scanMotion` samples and then bisects the first failure).
- Length drift, area change, gaps, thinnest spots and coverage.

An `infeasible` budget verdict is relative to this family of shapes and to the budget. It does not prove that no arrangement exists. `numerical-failure` makes no claim at all.

Edits do change strips: `lengthScale` and `widthScale` reshape the width of the petal's own strip but leave its centre line and all other strips in place. Thickness, clearance and azimuth edits space the whole ring anew.

## 7. Known limits
- **Thickness at folds.** Facets that meet at a sharp fold are closer than the authored thickness. At default resolution the closed default bud has a thinnest spot of 0.466 mm (requested 0.5) and its sharpest fold is 46 degrees. Doubled sampling gives 0.490 mm and 28 degrees. Extreme edits go lower: 47% of the requested thickness in the worst sampled pose.
- **Clearance is a target, crossing is a limit.** The fit works on nodes, so real gaps can fall below the clearance without crossing. The default flower keeps 0.050 mm of 0.06 mm, the oval example 0.039 mm of 0.08 mm at 15% opening. `gaps:true` reports gaps below 75% as `CLEARANCE_SHORT`.
- **Doubled sampling moves the closed bud.** The spacing allowance depends on facet size, so matching vertices differ by up to 0.57 mm in the closed default bud, 0.19 mm when open, and 1.06 mm in the worst edited pose. Verdicts agree in all 20 compared poses.
- **Rolled tips.** A 45 degree edge roll, or several strong edits together, can fold a narrow tip onto itself. Seven of 3,668 sampled poses end as `numerical-failure` for this reason.
- **Tip hole.** Seen from straight above, the outer ring of the closed default bud leaves an opening of 0.12 mm² (0.78 mm at its widest). The target disc on the axis is hidden. The opening grows quickly: about 0.9 mm across at 3%, 2.2 mm at 5% and 6.6 mm at 10% opening.
- **Oval bud.** Its outer ring leaves a hole of about 3 mm; the centre is hidden by the inner ring and the lean.
- **Strong combinations** in one petal (30% longer plus another extreme, or 35° cup in an open middle ring) exceed the default 5 mm budget.

## 8. Departures from the contract
Listed in `CORE_READY.md`.

## 9. Reproduce
    node scripts/gen-examples.mjs     examples/
    node scripts/review-cases.mjs     results/review-cases.json, five review cases, about 1 min
    node scripts/tip-metrics.mjs examples/default-closed.snapshot.json     tip hole, folds and thinnest spot, by ray casts
    node scripts/sweeps.mjs           results/sweeps.json, about 6 min on three workers
    node scripts/bench.mjs            results/bench.json
    node --test tests/core.test.mjs   about 1 min
