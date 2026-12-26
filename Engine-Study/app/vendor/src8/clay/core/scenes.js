// Built-in fixtures. Everything is generated from formulas; no external assets.

const PANEL = { x0: -2.95, x1: 1.05, y0: -1.5, y1: 1.5 };

function grid(nu, nv, at) {
  const vertices = [], faces = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) vertices.push(at(i / nu, j / nv, i, j));
  const id = (i, j) => j * (nu + 1) + i;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) faces.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]);
  const corners = [id(0, 0), id(nu, 0), id(nu, nv), id(0, nv)];
  const south = Array.from({ length: nu }, (_, i) => id(i, 0)), east = Array.from({ length: nv }, (_, j) => id(nu, j));
  const north = Array.from({ length: nu }, (_, i) => id(nu - i, nv)), west = Array.from({ length: nv }, (_, j) => id(0, nv - j));
  return { vertices, faces, corners, border: [...south, ...east, ...north, ...west] };
}

const round = (p) => p.map((x) => Math.round(x * 1e9) / 1e9); // stable JSON

function assemble(name, parts, extra) {
  const f = { schema: 'clay-fixture/1', name, units: 'du', vertices: [], faces: [], faceId: [], material: [], region: [], protectedLoops: [], corners: [], ...extra };
  for (const p of parts) {
    const o = f.vertices.length;
    f.vertices.push(...p.grid.vertices.map(round));
    p.grid.faces.forEach((q, i) => {
      f.faceId.push(p.idBase + i); f.faces.push(q.map((v) => v + o));
      f.material.push(p.material(i)); f.region.push(p.region(i));
    });
    f.corners.push(...p.grid.corners.map((v) => v + o));
    if (p.protect) f.protectedLoops.push({ id: f.protectedLoops.length + 1, name: p.protect, vertices: p.grid.border.map((v) => v + o), closed: true });
  }
  return f;
}

export function panelHeight(x, y) {
  const s = (x + 0.95) / 2, t = y / 1.5;
  return 0.35 * (1 - 0.62 * s * s - 0.38 * t * t) - 0.12 + 0.045 * Math.sin(2.1 * x + 0.6) * Math.cos(1.7 * y - 0.4);
}

export function createDefaultScene() {
  const NU = 8, NV = 6;
  const panel = grid(NU, NV, (u, v) => {
    const x = PANEL.x0 + (PANEL.x1 - PANEL.x0) * u, y = PANEL.y0 + (PANEL.y1 - PANEL.y0) * v;
    return [x, y, panelHeight(x, y)];
  });
  // Hairpin profile: front flank left to right, half circle, back flank right to left. The control radius is
  // inflated so that the limit curve (which pulls in by (4 + 2 cos t)/6) lands on the 0.06 du bend radius.
  const R = 0.06, BEND = 5, dt = Math.PI / BEND, Rc = R / ((4 + 2 * Math.cos(dt)) / 6);
  const xb = 2.45 - R, xs = [1.45, 1.75, 2.03, 2.26];
  const prof = [...xs.map((x) => [x, R])];
  for (let k = 0; k <= BEND; k++) { const t = Math.PI / 2 - k * dt; prof.push([xb + Rc * Math.cos(t), k === 0 ? R : k === BEND ? -R : Rc * Math.sin(t)]); }
  prof.push(...xs.slice().reverse().map((x) => [x, -R]));
  const nu = prof.length - 1, nFlank = xs.length;
  // u runs along the profile and v upwards; the front flank then faces +Z
  const fold = grid(nu, 5, (u, v, i) => {
    const y = 0.15 + 1.35 * v;
    return [prof[i][0], y, prof[i][1] + 0.05 * Math.sin(Math.PI * v)];
  });
  const lift = (x, y) => 0.05 * Math.cos(1.6 * (x - 2)) + 0.04 * Math.cos(1.9 * (y + 0.85));
  const sheet = (x0, x1, y0, y1, dz) => grid(3, 3, (u, v) => {
    const x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * v;
    return [x, y, lift(x, y) + dz];
  });
  return assemble('Default workbench', [
    { grid: panel, idBase: 1000, protect: 'Panel border', material: (i) => (i % NU < 5 ? 1 : 2), region: (i) => (i % NU < 5 ? 1 : 2) },
    { grid: fold, idBase: 2000, material: () => 3, region: (i) => { const c = i % nu; return c < nFlank ? 3 : c < nFlank + BEND ? 4 : 5; } },
    { grid: sheet(1.4, 2.32, -1.5, -0.52, 0), idBase: 3000, material: () => 4, region: () => 6 },
    { grid: sheet(1.7, 2.6, -1.2, -0.2, -0.05), idBase: 4000, material: () => 5, region: () => 7 },
  ], {
    materials: { 1: { name: 'Pale slip' }, 2: { name: 'Blue slip' }, 3: { name: 'Fold clay' }, 4: { name: 'Front sheet' }, 5: { name: 'Back sheet' } },
    regions: { 1: { name: 'Panel left' }, 2: { name: 'Panel right' }, 3: { name: 'Fold front' }, 4: { name: 'Fold bend' }, 5: { name: 'Fold back' }, 6: { name: 'Front sheet' }, 7: { name: 'Back sheet' } },
    contactPairs: [
      { name: 'Fold front / fold back', a: { region: 3 }, b: { region: 5 } },
      { name: 'Front sheet / back sheet', a: { component: 2 }, b: { component: 3 } },
    ],
    camera: { type: 'perspective', position: [2.9, 2.5, 8.6], target: [-0.16, -0.02, 0.05], up: [0, 1, 0], fovY: 26, width: 1440, height: 1000 },
  });
}

export function createMinimalScene() {
  const h = (x, y) => 0.06 * (1 - x * x - y * y);
  const front = grid(2, 2, (u, v) => { const x = u - 0.5, y = v - 0.5; return [x, y, h(x, y)]; });
  const back = grid(2, 2, (u, v) => { const x = u - 0.5, y = v - 0.5; return [x, y, h(x, y) - 0.05]; });
  return assemble('Minimal pair', [
    { grid: front, idBase: 100, protect: 'Front border', material: (i) => 1 + (i % 2), region: (i) => 1 + (i % 2) },
    { grid: back, idBase: 200, material: () => 3, region: () => 3 },
  ], {
    materials: { 1: { name: 'Slip A' }, 2: { name: 'Slip B' }, 3: { name: 'Backing' } },
    regions: { 1: { name: 'Front left' }, 2: { name: 'Front right' }, 3: { name: 'Back sheet' } },
    contactPairs: [{ name: 'Front / back', a: { component: 0 }, b: { component: 1 } }],
    camera: { type: 'perspective', position: [0.9, 0.7, 2.6], target: [0, 0, 0], up: [0, 1, 0], fovY: 28, width: 1440, height: 1000 },
  });
}
