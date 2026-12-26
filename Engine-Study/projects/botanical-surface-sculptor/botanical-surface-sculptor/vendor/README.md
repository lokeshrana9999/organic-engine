# Vendored runtime

`three/` holds the unmodified files of three.js 0.188.0 (MIT, see `three/LICENSE`) that the
editor uses, copied from the npm package so the app runs without a network or `npm install`:

- `build/three.module.js`, `build/three.core.js`
- `addons/controls/OrbitControls.js`, `addons/lines/{LineSegments2,LineSegmentsGeometry,LineMaterial}.js`
  (from `examples/jsm/`)

`index.html` maps the bare specifiers `three` and `three/addons/` to this folder.
