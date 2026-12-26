# Duct Routing Studio

An interactive design tool for routing a ventilation duct between two fixed flanges: clear a beam, change a round section into a flat one, and see whether the perimeter can be held.

Lengths are abstract design units (`du`). Every dimension and threshold is a software test target. Nothing here states wall thickness, flow, pressure, elasticity or fitness for manufacture. The clearance envelope in the 3D view is an offset surface and is not evidence of wall thickness.

## Open it

**Without a server.** Open `duct-routing-studio.html` in a current desktop browser. It is one offline file.

**From source.** Node 20 or newer, no install step:

```
node serve.mjs
```

Then open the address it prints (default http://127.0.0.1:5173). The source version uses JSON module imports, which need roughly Chrome 123, Safari 17.2 or Firefox 138. It was tested in Chrome 159 only.

## A short review

The seven steps across the top are the review sequence.

1. **Straight coupon.** Flanges 10 du apart, perimeter 4 du. The beam cuts the duct.
2. **Clear the beam.** The route drops under the beam at a held length of 10.6 du. Neither flange moves. Drag H1 or H2 in the elevation.
3. **Flatten at .60.** Aspect 2.4. The area lane dips and the perimeter lane does not. Turn on *Section cut* to measure the displayed triangles.
4. **Fit the cover.** A removable cover with its own tilt, offset and closure. The panel states 3 boundary loops with the cover and 2 without.
5. **Ask for the impossible.** Length 8 du is refused before any solve, and the last valid duct stays on screen.
6. **Self-crossing.** A wide, gently curved loop whose ends collide. The attempt is drawn in red.
7. **Three options.** Same length, same perimeter. The length lock is what blocks the third.

*Presets* also holds a pair of awkward flanges, a U-turn and the transfer S-bend. *Hold camera* stops every edit and step from moving the view. In the section editor, *Load one that folds* shows where a radial outline fails.

## Check it

| Command | What it does | Needs |
|---|---|---|
| `node verify/verify.mjs` | 525 independent checks on exported triangles, about 2 minutes. `--quick` takes about 25 s | Node |
| `node verify/transfer.mjs` | the unseen transfer fixture through the public API | Node |
| `node scripts/bench.mjs` | cold build and 300 warm edits | Node |
| `node scripts/generate-examples.mjs`, `node scripts/generate-transfer.mjs` | rewrite every example, preset and fixture from code | Node |
| `node scripts/browser-check.mjs` | 96 checks in headless Chrome, new screenshots and a new bundle | `npm ci`, Chrome (or set `CHROME_PATH`) |
| `node scripts/bundle.mjs` | rebuild `duct-routing-studio.html` | `npm ci` |

`npm ci` installs only the pinned development tools: three 0.188.0, esbuild 0.28.2 and playwright-core 1.66.1. The app itself uses the copy of Three.js in `vendor/three`.

## Use the core

```js
import { build, defaultRequest, defaultFixture, toSnapshot, loadSnapshot } from './core/index.js';

const fixture = defaultFixture();
const request = defaultRequest();
request.route.handles = [[3.4, 0, -1.1], [6.6, 0, -1.1]];
const result = build(request, fixture);

result.status;                      // 'ok'
result.evaluator.path(0.6);         // position, tangent, normal, binormal, curvature
result.evaluator.section(0.6).area; // smooth area, by quadrature
result.evaluator.entrance();        // marked inlet loop
const saved = JSON.stringify(toSnapshot(result, fixture));
loadSnapshot(saved).mesh.positions; // Float64Array, bit-identical
```

The full contract is in [docs/API.md](docs/API.md).

## How it is built

- **Route.** A C2 cubic spline through inlet, two handles and outlet, clamped to the flange tangents and re-parameterized by arc length. A length lock slides both handles by one common amount along a stated direction. A target below the chord is refused before solving. A target between the chord and the shortest route those handles can make is refused as a conflict with the handles, not as a geometric impossibility.
- **Frame.** Double reflection from the inlet mark on a fixed 320-step grid. Straight steps skip the vanishing reflection, inflections need no special frame because curvature direction is never used, and a reversed tangent is reported instead of guessed. The remaining angle to the outlet mark is reported and is only absorbed through a named adapter.
- **Sections.** Each station is a closed cubic B-spline of 96 control points in material order: a crown spline and a floor spline that meet at two lateral turns with a finite radius. Stations blend at equal material coordinate and are rescaled to the specified perimeter after every shape change, by Gauss quadrature on each span.
- **Flange loops.** The real loops are kept exactly. A loop that disagrees with its station is a conflict until you choose an adapter.
- **Cover.** Collar, tilted shoulder, rounded rings, then a square grid in the middle instead of a fan. It touches the outlet and is not welded to it.
- **Checks.** Fold factor, planar section crossings, triangle crossings between distant bands, cover against itself and the duct, frame flips, and beam clearance. Each says `pass`, `fail`, `unverified` or `not-applicable`, and how it was reached.

Outcomes are kept apart: `infeasible` (the request contradicts itself, a lock or valid geometry), `numerical-failure` (a solver stopped), `unverified` (a check had no verdict), `unsupported` (outside the declared input, or an adapter is needed). A missed goal, such as beam clearance, is listed separately because the geometry is still valid.

## Known limits

- Validity checks are exact for the mesh that was built and sampled for the smooth wall between its points.
- With a length lock on, moving both handles across the shortest route flips the bulge to the other side. This is the one jump found in the sweeps.
- With a length lock on, moving both handles along the slack direction changes nothing, because the lock takes the movement back.
- Section aspect 0.2 to 12, roundness 0.25 to 1. A corner too tight for the spline is reported as `unverified`.
- The cover needs an outlet section that is visible from its own centroid.
- One obstacle, a box with yaw.

## Folder

`core/` numerical core, no DOM. `studio/`, `index.html` editor. `vendor/three/` pinned Three.js. `examples/`, `presets/` generated JSON. `verify/` independent verification, which shares no code with the core. `scripts/` generators, benchmark, bundle, browser check. `docs/` API, reports and screenshots. Results are in [RESULTS.md](RESULTS.md).
