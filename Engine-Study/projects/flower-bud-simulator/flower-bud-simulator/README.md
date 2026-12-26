# Flower bud simulator

A 3D editor for designing a flower that opens from a compact bud and returns to the same bud. Shorten a petal, curl its neighbour, and see how the others make room. The motion is an artist-directed geometric approximation: it does not model biological growth or material behaviour, and makes no safety or manufacturing claims.

## Start

**Quickest:** open `dist/flower-bud-editor.html` in Chrome. It is one file, works offline and needs no installation. It also opens in file previews that block background workers, where it runs less smoothly.

**From the source** (Node 22 or newer, nothing to install):

    npm start            # serves the editor on localhost and prints the address

Three.js 0.188.0 is included in `vendor/`. The runtime loads nothing from the network.

**Only for the browser test, the film and rebuilding the single file:**

    npm ci               # esbuild 0.28.2 and playwright-core 1.66.1, exact versions
    npm run bundle       # writes dist/flower-bud-editor.html
    npm run test:browser # needs Chrome; set CHROME_PATH if it is not /usr/bin/google-chrome
    npm run test:embed   # the single file inside restricted preview frames
    npm run film         # also needs ffmpeg

## Using the editor

- **Timeline:** drag the opening, or press space to play. "Last 10%" magnifies the end of closing. Drag a ring's bar to change when it opens. A red band marks openings the flower cannot reach.
- **Petal and Ring tabs:** click a petal in the view or on the map, then shape it. Requested and achieved values are shown side by side. Changing a petal count waits for "Rebuild".
- **Order tab:** shows which petal lies on which. Press a dot to swap two neighbours.
- **Inspect tab:** movable cut, exploded view, gaps, tips, names, and coverage of the centre.
- **Report tab:** per-petal measurements and export. Presets and snapshots are under Presets and Export.
- If a change does not fit, the last valid flower stays on screen and the message names the petals in the way.
- Keys: space play, arrows scrub, F frame, Z undo, Shift+Z redo.

## Using the core without the editor

    import { build, toSnapshot, defaultRequest } from './src/core/index.js';
    const result = build(defaultRequest(), { opening: 0.05, petals: { R2P3: { lengthScale: 1.2, tipCurl: 40 } } });
    result.status;                 // ok | infeasible | numerical-failure | unverified | invalid
    JSON.stringify(toSnapshot(result));

`build(request, fixture)` merges the fixture over the request. The core needs no DOM and no packages. API details: `docs/CORE_READY.md`. Method, guarantees and limits: `docs/METHOD.md`.

## Checking it

    npm run verify -- examples/default-closed.snapshot.json --coverage   # independent of src/, reads the exported triangles
    npm test             # core and verifier tests
    npm run review       # the five review cases, about 1 min
    npm run transfer     # oval-base flowers through the public API, about 1 min
    npm run sweeps       # 3,668 poses, about 5 min; -- --case "<id>" repeats one
    npm run bench        # about 1 min
    npm run examples     # regenerates examples/

## Folders

| Folder | Content |
|---|---|
| `src/core` | Numerical core |
| `src/editor`, `index.html` | Three.js editor |
| `verify` | Independent checker; imports nothing from `src` |
| `examples` | Requests, presets, snapshots, flowering sequence, per-petal report, failing and malformed inputs |
| `results` | Measured output behind `RESULTS.md`, screenshots, `review-sequence.mp4` |
| `docs` | Brief, contract, method, core API |

Units are mm and degrees; coordinates are right-handed with z up.
