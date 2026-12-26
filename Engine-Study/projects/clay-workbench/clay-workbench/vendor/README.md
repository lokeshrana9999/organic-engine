# Vendored runtime

`three/` is copied unmodified from the npm package `three@0.188.0` (MIT, see `three/LICENSE`):

- `three.module.js`, `three.core.js` from `build/`
- `lines/*.js` from `examples/jsm/lines/` (wide lines for the cut line and stroke paths)

They are here so that the editor runs offline without `npm install`. `scripts/build-app.mjs` bundles the same files
into the single-file build.
