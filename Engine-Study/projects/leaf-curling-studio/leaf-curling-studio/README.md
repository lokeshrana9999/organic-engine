# Leaf Curling Studio

An offline 3D editor for posing a long leaf around a branch. One end stays
pinned to its stem. The other can hang loose, rest on the branch, wrap partway
round it and leave on the far side. The tool shows whether the leaf has enough
length for the pose, and what is in the way when it does not.

This is a shape and routing study. It does not predict how a plant behaves.

## Open it

**No setup:** double-click `dist/leaf-curling-studio.html`. It is one file and
needs no network.

**From source:** Node 20 or newer, nothing to install.

```
node tools/serve.mjs            # then open http://127.0.0.1:5173
node tools/serve.mjs --port 8080
```

## Using the editor

- **Follow the branch** routes the leaf for you from the wrap angle, or from
  the exit guide you drag in the view. **Free posing** starts from exactly the
  shape you have and lets you bend it by hand.
- The solid blue leaf is always the last pose that works. A request that does
  not work appears as a red, see-through leaf with the reason beside it, and
  often a one-click fix.
- **Length along the leaf** is the blade unrolled flat, with the pinned,
  approach, contact, exit and loose parts to scale. Point at it to find the
  same place on the 3D leaf. Point at a slider to see which part it affects.
- **Requested and achieved** lists each value you asked for beside the value
  the leaf reached. In contact, the branch sets the shape, and tight bends make
  cup and curl open out. Both show up here.
- **Display** holds the diagnostics: contact ends, 10 mm marks, front and back
  tint, stretch map, frames. **Section** cuts the real triangles.
- **Record step** builds a sequence you can scrub, play and export.
- **Files** exports the posed leaf (JSON or OBJ), presets and sequences, and
  opens them again. Everything in `examples/` opens here.
- Ctrl+Z undoes, Ctrl+Shift+Z redoes, and the **?** button lists the other shortcuts.

## Use the core on its own

`core/index.js` has no DOM, renderer or package dependency.

```js
import { build, saveSnapshot } from './core/index.js';

const pose = build({ route: { wrap: 150 } }, { branch: { radius: 18, center: [60, -18.3, 0] } });
console.log(pose.status, pose.budget.spare, pose.contact.route);
const json = JSON.stringify(saveSnapshot(pose));
```

`build(request, fixture)` is a pure function. See [docs/CORE.md](docs/CORE.md)
for every field, status and export.

## Check it

```
npm run verify      # review cases, sweeps, extremes, random requests (about 2.5 min, 4 cores)
npm run transfer    # curved, tapered, oval branch through the public API (30 s)
npm run bench       # build times
node verify/repro.mjs <case.json>    # rebuild one recorded case
node tools/make-examples.mjs         # regenerate examples/

npm ci              # only for the two below; versions are pinned
npm run bundle                       # rebuild dist/
node tools/browser-check.mjs         # drive the app in Chrome (set CHROME to its path if it is not found)
```

Results are in [RESULTS.md](RESULTS.md).

## Folders

| Folder | Content |
| --- | --- |
| `core/` | Numerical core |
| `app/`, `vendor/` | Editor, and Three.js 0.188.0 copied in for offline use (MIT) |
| `dist/` | One-file build |
| `verify/` | Independent measuring code and checks; output in `verify/out/` |
| `examples/` | Presets, transfer fixture, failing fixtures, snapshot, review sequence |
| `docs/` | Core reference and screenshots |

## Limits

- Cross sections stay square to the spine. A leaf crossing a branch at a steep
  angle therefore shows more stretch than a real sheet would, and is refused
  earlier. From below with the default cup this starts near 27° of branch yaw.
- Clearance, crossing and stretch results are sampled, not proven between
  samples. `clearance.guaranteedLowerBound` is the proven figure and is much
  looser.
- The stretch limit applies to the middle of the blade's thickness. The faces
  stretch more on tight bends.
- Branches have round or oval sections, a linear taper and one constant bend.
