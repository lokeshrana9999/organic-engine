// Built-in leaves, the test patch and default layers. Plain data: every call returns a fresh copy.

const LANDMARK_COLORS = ['#7a4b2a', '#d1495b', '#edae49', '#66a182', '#2e86ab', '#8d5a97', '#f26419', '#33658a', '#86bbd8', '#c17c74'];
const colored = (list) => list.map(([id, name, address], i) => ({ id, name, color: LANDMARK_COLORS[i], address }));

/** Ten landmarks at fixed addresses. `at` lists u for: midrib low/high, margins low/high, lamina; `lamina` is |v|. */
function leafLandmarks({ midrib = [0.35, 0.7], left = [0.3, 0.68], right = [0.3, 0.68], lamina = [0.48, 0.48], v = 0.5 } = {}) {
  return colored([
    ['base', 'Base', { region: 'blade', side: 'M', u: 0, v: 0 }],
    ['tip', 'Tip', { region: 'blade', side: 'M', u: 1, v: 0 }],
    ['midrib-lower', 'Lower midrib', { region: 'blade', side: 'M', u: midrib[0], v: 0 }],
    ['midrib-upper', 'Upper midrib', { region: 'blade', side: 'M', u: midrib[1], v: 0 }],
    ['margin-left-lower', 'Left margin, lower', { region: 'blade', side: 'L', u: left[0], v: 1 }],
    ['margin-left-upper', 'Left margin, upper', { region: 'blade', side: 'L', u: left[1], v: 1 }],
    ['margin-right-lower', 'Right margin, lower', { region: 'blade', side: 'R', u: right[0], v: -1 }],
    ['margin-right-upper', 'Right margin, upper', { region: 'blade', side: 'R', u: right[1], v: -1 }],
    ['lamina-left', 'Left blade centre', { region: 'blade', side: 'L', u: lamina[0], v }],
    ['lamina-right', 'Right blade centre', { region: 'blade', side: 'R', u: lamina[1], v: -v }],
  ]);
}

const SAMPLING = { spacing: 1.1, refine: true, maxVertices: 120000, scale: 1, samplesAcross: 6.5 };
const NO_SWEEP = [[0, 0], [1, 0]];

/** The default ovate leaf: blade 100 x 46 mm with a pointed tip. */
export function defaultFixture() {
  return {
    schema: 'bss/fixture@1', id: 'leaf-ovate', name: 'Ovate leaf', kind: 'blade',
    form: { length: 100, widthLeft: 23, widthRight: 23, fullnessLeft: 0, fullnessRight: 0, cupping: 17, tipCurl: 12, waviness: 0.7, wavinessCount: 3, arch: 30, bend: 9 },
    outline: {
      // [u, fraction of the half width]; sweep is [u, fraction of the half width pushed towards the base]
      left: { width: [[0, 0], [0.025, 0.2], [0.05, 0.375], [0.1, 0.63], [0.17, 0.835], [0.26, 0.965], [0.35, 1], [0.45, 0.968], [0.57, 0.84], [0.69, 0.64], [0.79, 0.43], [0.87, 0.253], [0.93, 0.13], [0.97, 0.054], [1, 0]], sweep: NO_SWEEP },
      right: { width: [[0, 0], [0.025, 0.185], [0.05, 0.35], [0.1, 0.6], [0.17, 0.81], [0.26, 0.95], [0.37, 1], [0.47, 0.972], [0.58, 0.855], [0.7, 0.645], [0.8, 0.425], [0.875, 0.252], [0.93, 0.133], [0.97, 0.055], [1, 0]], sweep: NO_SWEEP },
    },
    stem: { length: 24, halfWidth: 1.2 },
    landmarks: leafLandmarks(),
    sampling: { ...SAMPLING },
  };
}

/** An independently shaped, asymmetric heart leaf whose lobes reach behind the base. */
export function heartFixture() {
  return {
    schema: 'bss/fixture@1', id: 'leaf-heart', name: 'Asymmetric heart leaf', kind: 'blade',
    form: { length: 88, widthLeft: 38, widthRight: 32, fullnessLeft: 0, fullnessRight: 0, cupping: 14, tipCurl: 20, waviness: 0.9, wavinessCount: 2, arch: 24, bend: -10 },
    outline: {
      left: {
        width: [[0, 0], [0.006, 0.0175], [0.013, 0.0403], [0.022, 0.0728], [0.033, 0.1166], [0.046, 0.1748], [0.06, 0.2458], [0.078, 0.3465], [0.1, 0.4757], [0.125, 0.6189], [0.155, 0.7707], [0.19, 0.9015], [0.23, 0.9783], [0.29, 1], [0.38, 0.955], [0.5, 0.8], [0.63, 0.57], [0.76, 0.34], [0.87, 0.165], [0.94, 0.068], [1, 0]],
        sweep: [[0, 0], [0.006, 0.0118], [0.013, 0.0284], [0.022, 0.0548], [0.033, 0.0941], [0.046, 0.1468], [0.06, 0.2085], [0.078, 0.2951], [0.1, 0.4087], [0.125, 0.5317], [0.155, 0.6189], [0.19, 0.6408], [0.23, 0.6208], [0.29, 0.6033], [0.38, 0.374], [0.5, 0.1931], [0.63, 0.0724], [0.76, 0.0181], [0.87, 0], [0.94, 0], [1, 0]],
      },
      right: {
        width: [[0, 0], [0.006, 0.0301], [0.013, 0.0662], [0.022, 0.1137], [0.033, 0.1727], [0.046, 0.2441], [0.06, 0.3231], [0.078, 0.4231], [0.1, 0.5418], [0.125, 0.6735], [0.155, 0.8181], [0.19, 0.9355], [0.23, 0.9914], [0.31, 1], [0.4, 0.95], [0.52, 0.79], [0.65, 0.55], [0.78, 0.31], [0.88, 0.15], [0.945, 0.06], [1, 0]],
        sweep: [[0, 0], [0.006, 0.0123], [0.013, 0.0306], [0.022, 0.0595], [0.033, 0.1014], [0.046, 0.1569], [0.06, 0.2213], [0.078, 0.309], [0.1, 0.4186], [0.125, 0.5276], [0.155, 0.5961], [0.19, 0.6083], [0.23, 0.592], [0.31, 0.5869], [0.4, 0.3521], [0.52, 0.1761], [0.65, 0.0587], [0.78, 0.0117], [0.88, 0], [0.945, 0], [1, 0]],
      },
    },
    stem: { length: 30, halfWidth: 1.3 },
    landmarks: leafLandmarks({ midrib: [0.32, 0.66], left: [0.34, 0.7], right: [0.38, 0.72], lamina: [0.45, 0.5], v: 0.55 }),
    sampling: { ...SAMPLING },
  };
}

/** Flat (or cylindrically bent) rectangle for profile measurements. */
export function flatPatchFixture() {
  return {
    schema: 'bss/fixture@1', id: 'patch-flat', name: 'Flat patch', kind: 'patch',
    form: { length: 40, widthLeft: 10, widthRight: 10, bendAngle: 0, bendDirection: 0 },
    outline: { left: { width: [[0, 1], [1, 1]], sweep: NO_SWEEP }, right: { width: [[0, 1], [1, 1]], sweep: NO_SWEEP } },
    stem: null,
    landmarks: colored([
      ['start', 'Start', { region: 'blade', side: 'M', u: 0, v: 0 }],
      ['end', 'End', { region: 'blade', side: 'M', u: 1, v: 0 }],
      ['centre', 'Centre', { region: 'blade', side: 'M', u: 0.5, v: 0 }],
      ['left', 'Left edge', { region: 'blade', side: 'L', u: 0.5, v: 1 }],
      ['right', 'Right edge', { region: 'blade', side: 'R', u: 0.5, v: -1 }],
    ]),
    sampling: { ...SAMPLING, spacing: 1, samplesAcross: 12 },
  };
}

const LAYER_TYPES = {
  veins: { name: 'Branching veins', strength: 0.45, extent: 0.88, carrier: 'geometry', params: { count: 7, angle: 40, width: 1.6, taper: 0.55, spacingVariation: 0, midrib: true, midribWidth: 1.5, midribHeight: 1.4, curvature: 0.75, overrides: {} } },
  undulation: { name: 'Broad undulations', strength: 0.6, extent: 1, carrier: 'geometry', marginFade: 0.25, params: { wavelength: 22, anisotropy: 1.4 } },
  grain: { name: 'Fine grain', strength: 0.04, extent: 1, carrier: 'shading', params: { wavelength: 0.9, anisotropy: 2.5 } },
  strokes: { name: 'Painted strokes', strength: 1, extent: 1, carrier: 'geometry', params: { strokes: [] } },
};

/** @param {"veins"|"undulation"|"grain"|"strokes"} type */
export function defaultLayer(type, id = type) {
  const base = LAYER_TYPES[type];
  if (!base) throw new TypeError(`Unknown layer type "${type}"`);
  return {
    id, type, name: base.name, visible: true, solo: false, seed: 1, blend: 'add', carrier: base.carrier,
    direction: 0, extent: base.extent, strength: base.strength, lock: 'count',
    mask: { sides: ['L', 'R'], uRange: [0, 1], vRange: [0, 1], feather: 0.05, marginFade: base.marginFade ?? 0.08 },
    params: structuredClone(base.params),
  };
}

/** Deep copy under a new ID. Motif IDs that carry the layer ID are renamed with it. */
export function duplicateLayer(layer, newId) {
  const copy = structuredClone(layer), rename = (id) => (typeof id === 'string' && id.startsWith(`${layer.id}:`) ? newId + id.slice(layer.id.length) : id);
  copy.id = newId; copy.name = `${layer.name} copy`; copy.solo = false;
  if (copy.params.overrides) copy.params.overrides = Object.fromEntries(Object.entries(copy.params.overrides).map(([k, v]) => [rename(k), v]));
  if (copy.params.network) for (const p of copy.params.network.paths) { p.id = rename(p.id); p.parent = rename(p.parent); }
  return copy;
}

/** Default request for a fixture. The patch gets the single tapered vein of the first review case. */
export function defaultRequest(fixture = defaultFixture()) {
  let layers;
  if (fixture.kind === 'patch') {
    const vein = { ...defaultLayer('veins'), name: 'Single tapered vein' };
    vein.params.network = { strength: 0.45, width: 1.6, paths: [{ id: 'veins:single', parent: null, side: 'M', points: [[0.05, 0], [0.95, 0]], width0: 1.6, width1: 0.9, height0: 0.45, height1: 0.25 }] };
    layers = [vein];
  } else layers = [defaultLayer('undulation'), defaultLayer('veins'), defaultLayer('grain')];
  return { schema: 'bss/request@1', form: { ...fixture.form }, layers, sampling: { ...fixture.sampling }, checks: { selfIntersection: true } };
}
