// Generates every JSON file in examples/ from the public core. Usage: node scripts/make-examples.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  build, defaultFixture, defaultLayer, defaultRequest, flatPatchFixture, heartFixture, toRecipe, toSnapshot, transferRecipe,
} from '../src/core/index.js';

const root = new URL('../examples/', import.meta.url);
const compact = (v) => JSON.stringify(v, null, 1).replace(/\[\s+(-?[\d.eE+-]+(?:,\s+-?[\d.eE+-]+)*)\s+\]/g, (_, list) => `[${list.replace(/\s+/g, ' ')}]`);
const save = (name, value) => {
  const url = new URL(name, root); mkdirSync(new URL('.', url), { recursive: true });
  const text = value.schema === 'bss/snapshot@1' ? JSON.stringify(value) : compact(value);
  writeFileSync(url, `${text}\n`); console.log(`examples/${name}  ${(text.length / 1024).toFixed(1)} kB`);
};
const layer = (type, id, patch = {}, params = {}) => { const l = defaultLayer(type, id); return { ...l, ...patch, mask: { ...l.mask, ...patch.mask }, params: { ...l.params, ...params } }; };
const request = (fixture, form, layers, more = {}) => ({ ...defaultRequest(fixture), form: { ...fixture.form, ...form }, layers, ...more });

const leaf = defaultFixture(), heart = heartFixture(), patch = flatPatchFixture();
save('fixtures/leaf-ovate.json', leaf); save('fixtures/leaf-heart.json', heart); save('fixtures/patch-flat.json', patch);

/** Saves a preset after checking that it builds to the status it is meant to show. */
const preset = (file, name, description, fixture, req, expected, code) => {
  const result = build(req, fixture);
  if (result.status !== expected || (code && !result.diagnostics.some((d) => d.code === code))) throw new Error(`${file}: expected ${expected} ${code ?? ''}, got ${result.status}: ${result.diagnostics.map((d) => d.message).join(' | ')}`);
  save(file, { schema: 'bss/preset@1', name, description, expected: { status: expected, ...(code ? { code } : {}) }, fixture, request: req });
  return result;
};

preset('presets/plain.json', 'Plain leaf', 'No layers at all: a valid saved result.', leaf, request(leaf, {}, []), 'valid');
preset('presets/sparse.json', 'Sparse leaf', 'Three low side veins per half on a calm blade.', leaf,
  request(leaf, { waviness: 0.3 }, [layer('veins', 'veins', { strength: 0.32 }, { count: 3, angle: 45, width: 1.5 })]), 'valid');
preset('presets/strongly-veined.json', 'Strongly veined leaf', 'Eleven high side veins per half, broad at the base.', leaf,
  request(leaf, { cupping: 24, fullnessLeft: 0.2, fullnessRight: 0.2 }, [layer('undulation', 'undulation', { strength: 0.4 }), layer('veins', 'veins', { strength: 0.95 }, { count: 11, angle: 52, width: 2.2 })]), 'valid');
preset('presets/irregular-rippled.json', 'Irregular rippled leaf', 'Uneven spacing, unequal halves, a wavy margin and strong undulation.', leaf,
  request(leaf, { widthRight: 26, waviness: 2.4, wavinessCount: 4, fullnessRight: 0.35, arch: 38 }, [
    layer('undulation', 'undulation', { strength: 1.3, seed: 7, direction: 25 }, { wavelength: 19 }),
    layer('veins', 'veins', { seed: 5 }, { count: 8, spacingVariation: 0.85 }), layer('grain', 'grain')]), 'valid');

// The key demonstration: one half doubled, the tip curled, strokes painted on the other half only.
const painted = layer('strokes', 'strokes', { name: 'Painted on the left half', mask: { sides: ['L'], feather: 0.12 } }, { strokes: [
  { id: 'S01', points: [[0.24, 0.42], [0.32, 0.55], [0.41, 0.62], [0.5, 0.63]], radius: 3.2, height: 0.9 },
  { id: 'S02', points: [[0.46, 0.3], [0.54, 0.36], [0.62, 0.38]], radius: 2.4, height: -0.7 },
  { id: 'S03', points: [[0.66, 0.5]], radius: 2.6, height: 0.6 }] });
const stack = [layer('undulation', 'undulation'), layer('veins', 'veins'), painted, layer('grain', 'grain')];
preset('presets/key-demo-before.json', 'Key demo, before', 'The starting leaf with painted strokes on the left half.', leaf, request(leaf, {}, stack), 'valid');
preset('presets/key-demo.json', 'Key demo: right half doubled, tip curled', 'Same layers and addresses as the starting leaf; only the form differs.', leaf, request(leaf, { widthRight: 46, tipCurl: 95 }, stack), 'valid');
preset('presets/patch-vein.json', 'Single vein on a flat patch', 'One tapered raised vein, the smallest useful example.', patch, defaultRequest(patch), 'valid');
preset('presets/patch-vein-bent.json', 'Single vein on a bent patch', 'The same vein after bending the patch by 120 degrees.', patch, { ...defaultRequest(patch), form: { ...patch.form, bendAngle: 120 } }, 'valid');

preset('negative/undersampled.json', 'Undersampled veins', 'Hair-thin veins on a coarse mesh without refinement. Must be reported, not smoothed.', leaf,
  request(leaf, {}, [layer('veins', 'fine-veins', { name: 'Hair-thin veins', strength: 0.3 }, { count: 9, width: 0.5 })], { sampling: { ...leaf.sampling, spacing: 2.5, refine: false } }), 'unverified', 'UNDERSAMPLED');
const tight = { ...structuredClone(patch), id: 'patch-tight', name: 'Tightly bent patch', form: { ...patch.form, length: 8, widthLeft: 8, widthRight: 8 } };
preset('negative/folded-tight-bend.json', 'Folded on a tight bend', 'A 3 mm ridge on a bend of 1.8 mm radius passes the focal line. Must be blocked.', tight,
  request(tight, { bendAngle: 250 }, [layer('strokes', 'ridge', { name: 'Excessive ridge', mask: { marginFade: 0 } }, { strokes: [{ id: 'S01', points: [[0.5, -0.6], [0.5, 0.6]], radius: 3, height: 3 }] })]), 'infeasible', 'FOLDED');
preset('negative/crossing-in-curl.json', 'Spike inside a tight curl', 'A 6 mm spike inside a tightly rolled tip folds and passes through the opposite side. Must be blocked.', leaf,
  request(leaf, { length: 50, tipCurl: 200, arch: -90 }, [layer('veins', 'veins'), layer('strokes', 'spike', { name: 'Spike', strength: 2 }, { strokes: [{ id: 'S01', points: [[0.8, 0]], radius: 3, height: 3 }] })]), 'infeasible', 'SELF_INTERSECTION');

// Transfer: the saved stack, the landmark pairs and the result on the heart leaf.
const edge = { id: 'S04', points: [[0.78, -0.42], [0.84, -0.5], [0.9, -0.55]], radius: 1.7, height: 0.5 };
const recipe = toRecipe(request(leaf, {}, [layer('undulation', 'undulation'), layer('veins', 'veins'), layer('strokes', 'strokes', { name: 'Painted strokes' }, { strokes: [...painted.params.strokes, edge] }), layer('grain', 'grain')]), leaf);
save('recipes/veined-and-painted.json', { ...recipe, name: 'Veins, undulation, strokes and grain' });
const pairs = leaf.landmarks.map((l) => ({ source: l.id, target: l.id }));
save('correspondence/ovate-to-heart.json', { schema: 'bss/correspondence@1', name: 'Ovate leaf to heart leaf', sourceFixture: leaf.id, targetFixture: heart.id, pairs });
const moved = transferRecipe(recipe, leaf, heart, pairs);
if (!moved.recipe) throw new Error(moved.diagnostics.map((d) => d.message).join(' | '));
console.log('transfer:', moved.status, moved.ambiguous.map((a) => `${a.side} u ${a.uRange}`), moved.clipped.map((c) => `${c.motifId} ${c.amount.toFixed(2)} mm`));

// A small but complete snapshot: a patch with one wide vein on a coarse mesh.
const small = { ...structuredClone(patch), form: { ...patch.form, length: 16, widthLeft: 5, widthRight: 5 }, sampling: { ...patch.sampling, spacing: 1.4, samplesAcross: 6 } };
const smallRequest = defaultRequest(small), one = smallRequest.layers[0];
one.params.width = 3; one.params.network = { strength: 0.45, width: 3, paths: [{ ...one.params.network.paths[0], width0: 3, width1: 2.2 }] };
save('snapshots/patch-vein.json', toSnapshot(build(smallRequest, small), smallRequest, small));
