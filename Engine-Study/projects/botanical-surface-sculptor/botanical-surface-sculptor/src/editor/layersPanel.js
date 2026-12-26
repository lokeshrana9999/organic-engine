// "Layers" tab: the stack, and the settings of the selected layer or branch.
import { PARAMETER_RANGES, defaultLayer, duplicateLayer } from '../core/index.js';
import { isShown } from './app.js';
import { checkbox, el, format, icon, iconButton, select, slider } from './controls.js';
import { branchName, LAYER_WORDS } from './words.js';

const TYPES = ['veins', 'undulation', 'grain', 'strokes'];
const freshId = (app, type) => { let n = 1; while (app.layer(`${type}-${n}`)) n++; return `${type}-${n}`; };
const freshSeed = () => 1 + Math.floor(Math.random() * 9999);

export function layersPanel(app, brush) {
  const list = el('ol.layer-list', { 'aria-label': 'Layers, applied from top to bottom' });
  const editor = el('div.layer-editor');
  const allOff = el('button.toggle.all-off', { type: 'button', 'data-control': 'all-off', onclick: () => setAllOff(app, !isAllOff(app)) }, el('span.lamp'), 'All patterns off');
  const soloNote = el('div.solo-note', { hidden: true }, el('span', { text: 'Solo is on, so the other layers are hidden.' }), el('button.small', { type: 'button', text: 'End solo', 'data-action': 'end-solo', onclick: () => app.commit('End solo', (r) => { for (const l of r.layers) l.solo = false; }) }));
  const add = el('div.add-row', {}, el('span', { text: 'Add' }), TYPES.map((type) => el('button.small', {
    type: 'button', title: `Add a ${LAYER_WORDS[type].name.toLowerCase()} layer`, 'data-add': type, onclick: () => addLayer(app, type),
  }, icon(type), { veins: 'Veins', undulation: 'Undulation', grain: 'Grain', strokes: 'Strokes' }[type])));
  const node = el('div.panel-body', { id: 'tab-layers', role: 'tabpanel', 'aria-labelledby': 'tab-layers-button' },
    el('section.group', {}, el('div.group-head', {}, el('h3', { text: 'Pattern layers' }), allOff), list,
      soloNote, el('p.hint', { text: 'Applied from top to bottom.' }), add),
    editor);

  const move = (id, to) => app.commit('Reorder layers', (r) => {
    const from = r.layers.findIndex((l) => l.id === id);
    if (from < 0) return;
    const [l] = r.layers.splice(from, 1);
    r.layers.splice(Math.min(r.layers.length, Math.max(0, to)), 0, l);
  });

  // ---- list --------------------------------------------------------------
  let listKey = '';
  const flagged = () => {
    const map = new Map();
    if (!app.view.diagnostics) return map;
    for (const d of app.attempt?.diagnostics ?? []) if (d.severity !== 'info') for (const id of d.layers ?? []) if (map.get(id) !== 'error') map.set(id, d.severity);
    return map;
  };
  function drawList() {
    const flags = flagged(), { layers } = app.request;
    const key = JSON.stringify([layers.map((l) => [l.id, l.name, l.type, l.visible, l.solo]), app.layerId, [...flags]]);
    if (key === listKey) return;
    listKey = key;
    const refocus = list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    soloNote.hidden = !layers.some((l) => l.solo);
    list.replaceChildren(...layers.map((l, i) => {
      const selected = l.id === app.layerId, flag = flags.get(l.id);
      const silent = !isShown(l, layers);
      const key2 = (k) => ({ 'data-key': `${l.id}/${k}` });
      return el(`li.layer${selected ? '.selected' : ''}${silent ? '.silent' : ''}${flag ? `.flag-${flag}` : ''}`, { 'data-layer': l.id },
        el('div.layer-main', {},
          el('span.grip', { title: 'Drag to reorder', onpointerdown: (e) => startDrag(e, l.id) }, icon('grip')),
          el('button.layer-name', { type: 'button', 'aria-pressed': String(selected), ...key2('name'), onclick: () => app.select(l.id) }, icon(l.type), el('span', { text: l.name }),
            flag ? el('span.flag', { title: flag === 'error' ? 'This layer causes the problem' : 'This layer needs attention' }, icon('warn'), el('span.sr', { text: flag === 'error' ? 'Problem' : 'Needs attention' })) : null),
          el('button.letter', { type: 'button', 'aria-pressed': String(l.solo), title: 'Solo: hide the layers that are not on solo. A muted layer stays hidden.', 'aria-label': `Solo ${l.name}`, ...key2('solo'), 'data-action': 'solo',
            onclick: () => app.commit('Solo', (r) => { const x = app.layer(l.id, r); x.solo = !x.solo; }) }, 'Solo'),
          iconButton(l.visible ? 'eye' : 'eyeOff', `${l.visible ? 'Mute' : 'Unmute'} ${l.name}`, () => app.commit(l.visible ? 'Mute' : 'Unmute', (r) => { const x = app.layer(l.id, r); x.visible = !x.visible; }), { ...key2('mute'), 'data-action': 'mute' })),
        selected ? el('div.layer-tools', {},
          iconButton('up', `Move ${l.name} up`, () => move(l.id, i - 1), { ...key2('up'), disabled: i === 0, 'data-action': 'up' }),
          iconButton('down', `Move ${l.name} down`, () => move(l.id, i + 1), { ...key2('down'), disabled: i === layers.length - 1, 'data-action': 'down' }),
          el('button.small', { type: 'button', ...key2('copy'), 'data-action': 'duplicate', onclick: () => duplicate(l) }, icon('copy'), 'Duplicate'),
          el('button.small', { type: 'button', ...key2('delete'), 'data-action': 'delete', onclick: () => app.commit('Delete layer', (r) => { r.layers = r.layers.filter((x) => x.id !== l.id); }) }, icon('trash'), 'Delete')) : null);
    }));
    if (!layers.length) list.append(el('li.empty', { text: 'No layers. This is a plain, smooth leaf, and it can be saved as it is.' }));
    if (refocus) list.querySelector(`[data-key="${CSS.escape(refocus)}"]:not(:disabled)`)?.focus();
    allOff.setAttribute('aria-pressed', String(isAllOff(app)));
    allOff.disabled = !layers.length;
  }

  function duplicate(l) {
    const id = freshId(app, l.type);
    app.commit('Duplicate layer', (r) => {
      const i = r.layers.findIndex((x) => x.id === l.id);
      r.layers.splice(i + 1, 0, duplicateLayer(r.layers[i], id));
    });
    app.select(id);
  }

  function startDrag(e, id) {
    if (e.button !== 0) return;
    e.preventDefault();
    const rows = [...list.children], row = rows.find((r) => r.dataset.layer === id), from = rows.indexOf(row);
    const grip = e.currentTarget, y0 = e.clientY;
    grip.setPointerCapture(e.pointerId);
    row.classList.add('dragging');
    const boxes = rows.map((r) => r.getBoundingClientRect());
    let to = from;
    const onMove = (m) => {
      row.style.transform = `translateY(${m.clientY - y0}px)`;
      to = boxes.filter((b, i) => i !== from && m.clientY > b.top + b.height / 2).length;
      rows.forEach((r, i) => {
        r.classList.remove('drop-before', 'drop-after');
        const others = rows.filter((x) => x !== row), at = others.indexOf(r);
        if (at === to) r.classList.add('drop-before');
        if (to === others.length && at === others.length - 1) r.classList.add('drop-after');
      });
    };
    const stop = (done) => {
      grip.removeEventListener('pointermove', onMove);
      row.style.transform = ''; row.classList.remove('dragging');
      rows.forEach((r) => r.classList.remove('drop-before', 'drop-after'));
      if (done && to !== from) move(id, to);
    };
    grip.addEventListener('pointermove', onMove);
    grip.addEventListener('pointerup', () => stop(true), { once: true });
    grip.addEventListener('pointercancel', () => stop(false), { once: true });
  }

  // ---- settings of the selected layer --------------------------------------
  let editorKey = null, syncs = [];
  const patch = (path, v) => (r) => {
    const l = app.layer(app.layerId, r);
    const keys = path.split('.'), last = keys.pop();
    let o = l;
    for (const k of keys) o = o[k] ??= {};
    o[last] = v;
  };
  const read = (l, path) => path.split('.').reduce((o, k) => o?.[k], l);

  function addSlider(parent, path, options, fallback = 0) {
    const row = slider({
      ...options, name: `layer.${path}`, value: read(app.layer(), path) ?? fallback,
      onLive: (v) => app.live(patch(path, v)), onCommit: (v) => app.commit(options.label, patch(path, v)),
    });
    syncs.push((l) => row.set(read(l, path) ?? fallback));
    parent.append(row);
    return row;
  }
  const rangeOf = (group, key, lo, hi) => { const r = PARAMETER_RANGES[group][key]; return { min: Math.max(lo, r.min), max: Math.min(hi, r.max) }; };
  const strengthRange = (type, lo, hi) => rangeOf(type, 'strength', lo, hi);

  /** Is this vein on the leaf now? Edits outlive their vein, for example when the number of veins is lowered. */
  const onLeaf = (l, id) => { const paths = app.result?.networks?.[l.id]?.paths; return !paths || paths.some((p) => p.id === id); };

  function drawEditor() {
    const l = app.layer();
    const key = l ? `${l.id}|${l.type}|${app.branchId ?? ''}|${!!l.params.network}|${app.branchId ? onLeaf(l, app.branchId) : ''}` : 'none';
    if (key === editorKey) { if (l) for (const s of syncs) s(l); return; }
    editorKey = key; syncs = [];
    editor.replaceChildren();
    if (!l) return;
    if (l.type === 'veins' && app.branchId) return drawBranch(l);
    const words = LAYER_WORDS[l.type];
    const name = el('input.layer-title', { type: 'text', value: l.name, 'aria-label': 'Layer name', maxLength: 60, onchange: () => app.commit('Rename layer', patch('name', name.value.trim() || words.name)) });
    syncs.push((x) => { if (document.activeElement !== name) name.value = x.name; });
    const main = el('section.group', {}, name);
    editor.append(main);

    if (l.type === 'veins' && l.params.network) {
      main.append(el('p.hint', { text: 'These veins follow fixed paths, so there is no number or angle to set.' }));
      addSlider(main, 'strength', { label: words.strength, unit: 'mm', ...strengthRange('veins', 0, 1.5), step: 0.01 });
      addSlider(main, 'params.width', { label: 'Base width', unit: 'mm', ...rangeOf('veins', 'width', 0.4, 5), step: 0.05 });
    } else if (l.type === 'veins') {
      addSlider(main, 'params.count', { label: 'Side veins on each half', ...rangeOf('veins', 'count', 0, 18), step: 1 });
      addSlider(main, 'params.angle', { label: 'Branch angle', unit: '°', ...rangeOf('veins', 'angle', 15, 75), step: 1 });
      addSlider(main, 'strength', { label: words.strength, unit: 'mm', ...strengthRange('veins', 0, 1.5), step: 0.01 });
      addSlider(main, 'params.width', { label: 'Base width', unit: 'mm', ...rangeOf('veins', 'width', 0.4, 5), step: 0.05 });
      addSlider(main, 'params.spacingVariation', { label: 'Spacing variation', unit: '%', min: 0, max: 100, step: 1, scale: 100 });
      addSlider(main, 'params.curvature', { label: 'Curve towards the tip', unit: '%', min: 0, max: 100, step: 1, scale: 100 });
      addSlider(main, 'params.taper', { label: 'Taper', unit: '%', min: 0, max: 90, step: 1, scale: 100 });
      const rib = checkbox({ label: 'Raised midrib', name: 'layer.params.midrib', value: l.params.midrib, onChange: (v) => app.commit('Midrib', patch('params.midrib', v)) });
      syncs.push((x) => rib.set(x.params.midrib));
      main.append(rib);
      addSlider(main, 'params.midribWidth', { label: 'Midrib width, times a side vein', unit: '×', ...rangeOf('veins', 'midribWidth', 0.5, 4), step: 0.05 });
      addSlider(main, 'params.midribHeight', { label: 'Midrib relief, times a side vein', unit: '×', ...rangeOf('veins', 'midribHeight', 0, 3), step: 0.05 });
      const branch = select({ label: 'Edit one vein', name: 'branch', value: '', options: [['', 'Choose, or click one on the leaf']], onChange: (id) => { if (id) app.select(l.id, id); } });
      const fillBranches = () => {
        const paths = app.result?.networks?.[app.layerId]?.paths ?? [];
        const now = paths.map((p) => p.id).join();
        if (branch.dataset.ids === now) return;
        branch.dataset.ids = now;
        branch.input.replaceChildren(el('option', { value: '', text: 'Choose, or click one on the leaf' }), ...paths.map((p) => el('option', { value: p.id, text: branchName(p.id) })));
      };
      fillBranches(); syncs.push(fillBranches);
      const changed = el('div.edited-branches');
      const link = (id) => el('button.link', { type: 'button', text: branchName(id), onclick: () => app.select(l.id, id) });
      const listChanged = (x) => {
        const ids = Object.keys(x.params.overrides ?? {}), here = ids.filter((id) => onLeaf(x, id)), away = ids.filter((id) => !onLeaf(x, id));
        const now = JSON.stringify([here, away]);
        if (changed.dataset.ids === now) return;
        changed.dataset.ids = now;
        changed.replaceChildren(...(here.length ? [el('p', {}, 'Edited by hand:', ...here.map(link))] : []), ...(away.length ? [el('p', {}, 'Edited, but not on the leaf now:', ...away.map(link))] : []));
      };
      listChanged(l); syncs.push(listChanged);
      main.append(branch, changed);
    } else if (l.type === 'undulation') {
      addSlider(main, 'strength', { label: words.strength, unit: 'mm', ...strengthRange('undulation', 0, 4), step: 0.05 });
      addSlider(main, 'params.wavelength', { label: 'Distance between waves', unit: 'mm', ...rangeOf('undulation', 'wavelength', 4, 80), step: 0.5 });
      addSlider(main, 'params.anisotropy', { label: 'Stretch along the direction', unit: '×', ...rangeOf('undulation', 'anisotropy', 1, 8), step: 0.1 });
    } else if (l.type === 'grain') {
      addSlider(main, 'strength', { label: words.strength, unit: 'mm', ...strengthRange('grain', 0, 0.3), step: 0.005 });
      addSlider(main, 'params.wavelength', { label: 'Grain size', unit: 'mm', ...rangeOf('grain', 'wavelength', 0.2, 6), step: 0.05 });
      addSlider(main, 'params.anisotropy', { label: 'Stretch along the grain', unit: '×', ...rangeOf('grain', 'anisotropy', 1, 8), step: 0.1 });
    } else {
      const panel = brush.settings(l);
      main.append(panel.node);
      syncs.push(panel.sync);
      addSlider(main, 'strength', { label: words.strength, unit: '×', ...strengthRange('strokes', 0, 2), step: 0.05 });
    }

    const seed = el('input.number', { type: 'text', inputMode: 'numeric', value: l.seed, 'aria-label': 'Variation number', onchange: () => { const n = Number(seed.value); if (Number.isInteger(n) && n >= 0) app.commit('Variation', patch('seed', n)); else seed.value = app.layer().seed; } });
    syncs.push((x) => { if (document.activeElement !== seed) seed.value = x.seed; });
    if (l.type !== 'strokes') main.append(el('div.seed-row', { 'data-control': 'layer.seed' }, el('span', { text: 'Variation' }), seed, el('button.small', { type: 'button', 'data-action': 'reseed', title: 'Try another random variation', onclick: () => app.commit('Variation', patch('seed', freshSeed())) }, icon('dice'), 'Try another')));

    // Where the pattern appears
    const where = el('div.fold-body');
    addSlider(where, 'direction', { label: words.direction, unit: '°', min: l.type === 'veins' ? -30 : -90, max: l.type === 'veins' ? 30 : 90, step: 1 });
    addSlider(where, 'extent', { label: 'Reach towards the margin', unit: '%', min: l.type === 'veins' ? 10 : 0, max: 100, step: 1, scale: 100 });
    addSlider(where, 'mask.marginFade', { label: 'Fade at the margin', unit: '%', min: 0, max: 50, step: 1, scale: 100 });
    const halves = el('fieldset.halves', {}, el('legend', { text: 'Show on' }));
    for (const [side, label] of [['L', 'Left half'], ['R', 'Right half']]) {
      const box = checkbox({ label, name: `mask.${side}`, value: l.mask.sides.includes(side), onChange: (on) => app.commit('Mask', (r) => { const m = app.layer(app.layerId, r).mask; m.sides = ['L', 'R'].filter((s) => (s === side ? on : m.sides.includes(s))); }) });
      syncs.push((x) => box.set(x.mask.sides.includes(side)));
      halves.append(box);
    }
    where.append(halves, el('p.hint', { text: 'With one half only, the pattern fades in from the midrib, so the crest of the midrib itself stays flat. Show it on both halves to keep the midrib.' }));
    const span = (path, i, label) => {
      const get = (x) => read(x, path)[i];
      const change = (v) => (r) => { 
        // The limits push each other along, so the start never passes the end.
        const m = app.layer(app.layerId, r).mask, k = path.split('.')[1];
        m[k] = m[k].map((o, n) => (n === i ? v : i === 0 ? Math.max(o, v) : Math.min(o, v)));
      };
      const row = slider({ label, unit: '%', min: 0, max: 100, step: 1, scale: 100, value: get(l), name: `layer.${path}.${i}`, onLive: (v) => app.live(change(v)), onCommit: (v) => app.commit('Mask', change(v)) });
      syncs.push((x) => row.set(get(x)));
      where.append(row);
    };
    span('mask.uRange', 0, 'Starts at (base 0, tip 100)'); span('mask.uRange', 1, 'Ends at (base 0, tip 100)');
    span('mask.vRange', 0, 'From (midrib 0, margin 100)'); span('mask.vRange', 1, 'To (midrib 0, margin 100)');
    addSlider(where, 'mask.feather', { label: 'Soft edge', unit: '%', min: 0, max: 30, step: 1, scale: 100, hint: 'Softens the limits set above. It does nothing while the whole leaf is covered.' });

    // How it combines
    const how = el('div.fold-body');
    const blend = select({ label: 'Combine with layers above', name: 'layer.blend', value: l.blend, options: [['add', 'Add to them'], ['max', 'Keep whichever is higher'], ['replace', 'Replace them here']], onChange: (v) => app.commit('Blend', patch('blend', v)) });
    syncs.push((x) => blend.set(x.blend));
    const carrier = select({ label: 'Made of', name: 'layer.carrier', value: l.carrier, options: [['geometry', 'Real geometry (exported)'], ['shading', 'Shading only (not exported)']], onChange: (v) => app.commit('Made of', patch('carrier', v)) });
    syncs.push((x) => carrier.set(x.carrier));
    how.append(blend, carrier);
    if (l.type !== 'strokes') {
      const lock = select({ label: 'When the leaf is resized, keep', name: 'layer.lock', value: l.lock, options: [['count', 'The same number'], ['spacing', 'The same spacing in mm']], onChange: (v) => app.commit('Resize lock', patch('lock', v)) });
      syncs.push((x) => lock.set(x.lock));
      how.append(lock);
    }
    editor.append(fold('Where it appears', where, 'where'), fold('How it combines', how, 'how'));
  }

  const openFolds = new Set();
  function fold(title, body, key) {
    const d = el('details.fold', { open: openFolds.has(key), 'data-fold': key, ontoggle: () => (d.open ? openFolds.add(key) : openFolds.delete(key)) }, el('summary', { text: title }), body);
    return d;
  }

  // ---- one branch ----------------------------------------------------------
  function drawBranch(l) {
    const id = app.branchId, path = app.result?.networks?.[l.id]?.paths?.find((p) => p.id === id);
    const isRib = /midrib/i.test(id), here = onLeaf(l, id);
    const override = (key, v) => (r) => {
      const x = app.layer(l.id, r);
      const o = { ...(x.params.overrides?.[id] ?? {}) };
      if (v === undefined) delete o[key]; else o[key] = v;
      x.params.overrides = { ...x.params.overrides };
      if (Object.keys(o).length) x.params.overrides[id] = o; else delete x.params.overrides[id];
    };
    const box = el('section.group.branch', {},
      el('div.group-head', {}, el('h3', { text: branchName(id) }), el('button.small', { type: 'button', text: 'Back to layer', 'data-action': 'branch-back', onclick: () => app.select(l.id) })),
      el('p.hint', { text: here ? 'Changes here affect only this vein. The others keep their places.' : isRib ? 'The midrib is switched off now. Its edits are kept, and return with it.' : 'This vein is not on the leaf now, because there are fewer side veins. Its edits are kept, and return with it when you add veins again.' }));
    const addOverride = (key, options, fallback) => {
      const get = (x) => x.params.overrides?.[id]?.[key] ?? fallback(x);
      const row = slider({ ...options, name: `branch.${key}`, value: get(l), onLive: (v) => app.live(override(key, v)), onCommit: (v) => app.commit(`${branchName(id)}: ${options.label.toLowerCase()}`, override(key, v)) });
      syncs.push((x) => row.set(get(x)));
      box.append(row);
    };
    if (here) {
    if (!isRib) addOverride('angle', { label: 'Branch angle', unit: '°', ...rangeOf('veins', 'angle', 15, 75), step: 1 }, (x) => x.params.angle);
    addOverride('height', { label: 'Relief height', unit: 'mm', min: 0, max: isRib ? 3 : 1.5, step: 0.01 }, (x) => (isRib && path ? path.height0 : x.strength));
    addOverride('width', { label: 'Base width', unit: 'mm', min: PARAMETER_RANGES.veins.width.min, max: isRib ? 10 : 5, step: 0.05 }, (x) => (isRib && path ? path.width0 : x.params.width));
    if (!isRib) {
      addOverride('offset', { label: 'Slide along the midrib', unit: '%', min: -100, max: 100, step: 1, scale: 100 }, () => 0);
      addOverride('curvature', { label: 'Curve towards the tip', unit: '%', min: 0, max: 100, step: 1, scale: 100 }, (x) => x.params.curvature);
      addOverride('extent', { label: 'Reach towards the margin', unit: '%', min: 10, max: 100, step: 1, scale: 100 }, (x) => x.extent);
      const reach = checkbox({ label: 'Run all the way to the margin', name: 'branch.reachesMargin', value: !!l.params.overrides?.[id]?.reachesMargin, onChange: (v) => app.commit(`${branchName(id)}: reach the margin`, override('reachesMargin', v || undefined)) });
      syncs.push((x) => reach.set(!!x.params.overrides?.[id]?.reachesMargin));
      box.append(reach);
    }
    }
    const clear = el('button.small', { type: 'button', text: 'Undo hand edits to this vein', 'data-action': 'branch-reset', onclick: () => app.commit(`${branchName(id)}: clear edits`, (r) => { delete app.layer(l.id, r).params.overrides?.[id]; }) });
    const showClear = (x) => { clear.disabled = !x.params.overrides?.[id]; };
    showClear(l); syncs.push(showClear);
    box.append(el('div.button-row', {}, clear));
    editor.append(box);
  }

  const draw = () => { drawList(); drawEditor(); };
  app.on('request selection result view', draw);
  draw();
  return node;
}

/** "Fine grain", then "Fine grain 2", so that names in messages are clear. */
export function freshName(layers, name) {
  const used = new Set(layers.map((l) => l.name));
  let n = 1, out = name;
  while (used.has(out)) out = `${name} ${++n}`;
  return out;
}

export function addLayer(app, type) {
  const id = freshId(app, type);
  const done = app.commit(`Add ${LAYER_WORDS[type].name.toLowerCase()}`, (r) => {
    const l = defaultLayer(type, id);
    l.name = freshName(r.layers, l.name || LAYER_WORDS[type].name);
    r.layers.push(l);
  });
  app.select(id);
  return done;
}

export const isAllOff = (app) => app.request.layers.length > 0 && app.request.layers.every((l) => !l.visible);
const remembered = new WeakMap();
/** Mute every layer, or bring back the ones that were on before. */
export function setAllOff(app, off) {
  if (off) remembered.set(app, new Set(app.request.layers.filter((l) => l.visible).map((l) => l.id)));
  const back = remembered.get(app);
  return app.commit(off ? 'All patterns off' : 'Patterns on', (r) => {
    const known = back && r.layers.some((l) => back.has(l.id));
    for (const l of r.layers) l.visible = off ? false : known ? back.has(l.id) : true;
  });
}

export const describeStroke = (s, i) => `${i + 1}. ${s.height < 0 ? 'Recessed' : 'Raised'}, ${format(Math.abs(s.height), 2)} mm, ${format(s.radius * 2, 1)} mm wide`;
