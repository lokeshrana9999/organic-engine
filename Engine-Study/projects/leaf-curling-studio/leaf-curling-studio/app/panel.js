// Control panel: labelled sliders with editable numbers, switches, the status
// block and the requested/achieved table. Emits 'edit', 'done' and 'focusregion'.
import { RANGES, DEFAULT_REQUEST, DEFAULT_FIXTURE } from '../core/index.js';
import { $, el, icon, fmt, UNIT } from './dom.js';

const get = (o, path) => path.split('.').reduce((x, k) => x?.[k], o);
export const patchFor = (path, value, now) => { // arrays are replaced whole by the core merge
  const keys = path.split('.'), out = {}; let o = out;
  if (/^\d+$/.test(keys.at(-1))) { const i = +keys.pop(), list = [...get(now, keys.join('.'))]; list[i] = value; value = list; }
  keys.forEach((k, i) => { o = o[k] = i === keys.length - 1 ? value : {}; }); return out;
};
const c = (path, label, extra = {}) => ({ path, label, unit: RANGES[path]?.unit ?? 'mm', min: RANGES[path]?.min, max: RANGES[path]?.max, step: 1, ...extra });
const C = 'request.controls.', B = 'request.base.', F = 'fixture.branch.', K = 'fixture.blade.';
export const SECTIONS = [
  { id: 'leaf', title: 'Leaf', open: true, items: [
    c(`${C}rootBend`, 'Root bend', { region: 'bump' }), c(`${C}middleBend`, 'Middle bend', { region: 'bump' }), c(`${C}tipBend`, 'Tip bend', { region: 'bump' }), c(`${C}roll`, 'Roll', { region: 'bump' }),
    c(`${C}curlLeft`, 'Left edge curl', { region: 'left', swatch: 'left' }), c(`${C}curlRight`, 'Right edge curl', { region: 'right', swatch: 'right' }), c(`${C}cup`, 'Cupping', { region: 'all' }), c(`${C}looseTip`, 'Loose tip', { region: 'loose' })] },
  { id: 'route', title: 'Route', open: true, follow: true, items: [
    c('request.route.wrap', 'Wrap angle', { region: 'contact' }), { kind: 'choice', path: 'request.route.face', label: 'Direction', options: [['back', 'Over the top'], ['front', 'From below']] },
    { kind: 'check', label: 'Let edges lift clear of the branch', read: (r) => r.request.response.margins === 'lift', patch: (on) => ({ request: { response: { margins: on ? 'lift' : 'rigid' } } }) }] },
  { id: 'branch', title: 'Branch', open: true, items: [
    c(`${F}radius`, 'Radius', { step: 0.5 }), c(`${F}center.0`, 'Position X', { min: 10, max: 150, step: 0.5 }), c(`${F}center.1`, 'Position Y', { min: -90, max: 90, step: 0.5 }), c(`${F}center.2`, 'Position Z', { min: -60, max: 60, step: 0.5 }),
    c(`${F}yaw`, 'Yaw'), c(`${F}tilt`, 'Tilt'), c(`${F}roll`, 'Roll')] },
  { id: 'base', title: 'Base', open: true, items: [
    { kind: 'check', label: 'Lock base direction', read: (r) => r.request.base.lockDirection, patch: (on) => ({ request: { base: { lockDirection: on } } }) }, c(`${B}yaw`, 'Yaw', { region: 'pinned' }), c(`${B}pitch`, 'Pitch', { region: 'pinned' }), c(`${B}roll`, 'Roll', { region: 'pinned' })] },
  { id: 'more', title: 'Blade and branch shape', open: false, items: [
    c(`${K}length`, 'Blade length'), c(`${K}maxWidth`, 'Blade width', { step: 0.5 }), c(`${K}thickness`, 'Blade thickness', { step: 0.05, digits: 2 }),
    c(`${F}oval`, 'Branch oval', { step: 0.01, digits: 2, unit: 'ratio' }), c(`${F}ovalAngle`, 'Oval angle'), c(`${F}taper`, 'Taper', { step: 0.005, digits: 3 }), c(`${F}bend`, 'Branch bend', { step: 0.0005, digits: 4 })] },
];
export const CONTROLS = SECTIONS.flatMap((s) => s.items).filter((i) => i.path && !i.kind);

export function regionOf(item, result) { // where a slider acts, in mm along the leaf
  if (!item?.region || !result) return null;
  const key = item.path.split('.').at(-1), R = result.spine?.regions, L = result.fixture.blade.length, loose = result.request.controls.looseTip;
  if (item.region === 'loose') return { kind: 'all', from: L - loose, to: L };
  if (item.region === 'pinned') return { kind: 'all', from: 0, to: result.fixture.blade.pinned };
  if (item.region === 'contact') return result.route ? { kind: 'all', from: result.route.contactStart, to: Math.min(L, result.route.contactEnd) } : null;
  return R?.[key] ? { kind: item.region, from: R[key][0], to: R[key][1] } : null;
}

export class Panel extends EventTarget {
  constructor({ pose, values, status, mode }) {
    super(); this.rows = []; this.values = values; this.status = status; this.mode = mode; this.sections = {};
    for (const s of SECTIONS) {
      const box = el('details', { class: 'sect', id: `sect-${s.id}`, open: s.open }, el('summary', {}, s.title)), body = el('div', { class: 'rows' }); box.append(body); pose.append(box); this.sections[s.id] = box;
      for (const i of s.items) body.append(i.kind === 'choice' ? this.#choice(i) : i.kind === 'check' ? this.#check(i) : this.#slider(i, s));
    }
    this.modeButtons = [['follow', 'Follow the branch'], ['free', 'Free posing']].map(([id, label]) => el('button', { type: 'button', 'data-mode': id, 'aria-pressed': 'false', onclick: () => this.#send('mode', id) }, label));
    mode.append(el('div', { class: 'seg wide', role: 'group', 'aria-label': 'Posing' }, this.modeButtons));
    this.statusIcon = el('span', { class: 'status-icon' }); this.statusTitle = el('h2'); this.statusText = el('div', { class: 'status-text' }); this.fixes = el('div', { class: 'fixes' }); this.note = el('div', { class: 'note', hidden: true });
    status.append(el('div', { class: 'status-head' }, this.statusIcon, this.statusTitle), this.statusText, this.fixes, this.note);
  }
  #send(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  #slider(item, section) {
    const id = `c-${item.path.replaceAll('.', '-')}`, digits = item.digits ?? 1, name = `${section.id === 'leaf' || section.id === 'more' ? '' : `${section.title} `}${section.id === 'leaf' || section.id === 'more' ? item.label : item.label.toLowerCase()}`;
    const range = el('input', { type: 'range', id: `${id}-range`, min: String(item.min), max: String(item.max), step: String(item.step), 'aria-label': name }), num = el('input', { type: 'number', id, step: String(item.step), inputmode: 'decimal' }), got = el('span', { class: 'got', hidden: true });
    const row = el('div', { class: 'row', 'data-path': item.path }, el('label', { for: id }, item.swatch ? el('i', { class: `swatch ${item.swatch}` }) : null, item.label), el('span', { class: 'slide' }, range, got), el('span', { class: 'num' }, num, el('span', { class: 'unit', 'aria-hidden': 'true' }, UNIT[item.unit]?.trim() || '')));
    const fill = (v) => { const span = item.max - item.min, zero = Math.max(0, Math.min(1, (0 - item.min) / span)), at = Math.max(0, Math.min(1, (v - item.min) / span)); range.style.setProperty('--a', Math.min(zero, at)); range.style.setProperty('--b', Math.max(zero, at)); };
    const entry = { item, row, range, num, got, digits, fill, name };
    range.addEventListener('input', () => { this.dragging = entry; num.value = +(+range.value).toFixed(4); fill(+range.value); this.#send('edit', { item, value: +range.value, key: item.path }); });
    range.addEventListener('change', () => { this.dragging = null; this.#send('done', { item }); if (this.last) this.sync(this.last); });
    const commit = () => { const v = num.value.trim() === '' ? NaN : Number(num.value); if (!Number.isFinite(v)) { this.#fill(entry, this.last); return; } if (v === +get(this.last, item.path).toFixed(6) || +v.toFixed(digits) === +get(this.last, item.path).toFixed(digits)) return; this.#send('edit', { item, value: v, key: `${item.path}#` }); this.#send('done', { item }); };
    num.addEventListener('change', commit); num.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commit(); num.select(); } }); num.addEventListener('focus', () => num.select());
    row.addEventListener('pointerenter', () => this.#focus(entry, 'hover')); row.addEventListener('pointerleave', () => this.#focus(null, 'hover')); row.addEventListener('focusin', () => this.#focus(entry, 'focus')); row.addEventListener('focusout', () => this.#focus(null, 'focus'));
    row.querySelector('label').addEventListener('dblclick', (e) => { e.preventDefault(); const v = get({ request: DEFAULT_REQUEST, fixture: DEFAULT_FIXTURE }, item.path); this.#send('edit', { item, value: v, key: null }); this.#send('done', { item }); });
    this.rows.push(entry); return row;
  }
  #focus(entry, how) { this[how] = entry; const e = this.hover || this.focus; this.#send('focusregion', e ? e.item : null); }
  #choice(item) {
    const buttons = item.options.map(([v, t]) => el('button', { type: 'button', 'aria-pressed': 'false', 'data-value': v, onclick: () => { this.#send('edit', { item, value: v, key: null }); this.#send('done', { item }); } }, t));
    this.rows.push({ item, sync: (r) => { const v = get(r, item.path); buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === v))); } });
    return el('div', { class: 'row choice' }, el('span', { class: 'label' }, item.label), el('div', { class: 'seg', role: 'group', 'aria-label': item.label }, buttons));
  }
  #check(item) {
    const box = el('input', { type: 'checkbox', onchange: () => this.#send('patch', item.patch(box.checked)) });
    this.rows.push({ item, sync: (r) => { box.checked = item.read(r); } }); return el('label', { class: 'check' }, box, item.label);
  }
  #fill(e, r) { const v = get(r, e.item.path); if (!Number.isFinite(v)) return; const t = String(+v.toFixed(e.digits)); if (document.activeElement !== e.num || +e.num.value !== +t) e.num.value = t; if (document.activeElement !== e.range || Math.abs(+e.range.value - v) > e.item.step) e.range.value = v; e.fill(v); }
  sync(result) {
    this.last = result; const table = Object.fromEntries((result.table || []).map((t) => [t.key, t])), bad = new Set(result.issues.filter((i) => i.path).map((i) => i.path));
    for (const e of this.rows) {
      if (e.sync) { e.sync(result); continue; }
      this.#fill(e, result); const t = e.item.path.startsWith('request.') ? table[e.item.path.split('.').at(-1)] : null, off = t && Math.abs(t.requested - t.achieved) > 0.05, key = e.item.path.replace(/\.\d$/, '');
      if (this.dragging !== e) { e.got.hidden = !off; if (off) { e.got.textContent = `gets ${fmt(t.achieved)}${UNIT[t.unit]}`; e.got.title = `Achieved ${fmt(t.achieved)}${UNIT[t.unit]}. ${t.note || ''}`; } }
      const wrong = bad.has(key); e.row.classList.toggle('bad', wrong); wrong ? e.num.setAttribute('aria-invalid', 'true') : e.num.removeAttribute('aria-invalid');
    }
    const follow = result.request.mode === 'follow'; this.sections.route.hidden = !follow; for (const b of this.modeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === result.request.mode));
    this.#table(result);
  }
  setStatus({ status, title, lines, fixes = [] }) {
    const sig = JSON.stringify([status, title, lines, fixes.map((f) => f.label)]); if (sig === this.sig) return; this.sig = sig;
    this.status.dataset.status = status; this.statusIcon.innerHTML = icon(status, 20); this.statusTitle.textContent = title;
    this.statusText.replaceChildren(...lines.map((t) => el('p', {}, t))); this.fixes.replaceChildren(...fixes.map((f) => el('button', { type: 'button', class: `btn ${f.primary ? 'primary' : ''}`, onclick: f.run }, f.label)));
  }
  setNote(content) { this.note.hidden = !content; this.note.replaceChildren(...(content ? [content].flat() : [])); }
  #table(r) {
    if (this.values.hidden) return; const f = (v, u) => `${fmt(v)}${UNIT[u] ?? ''}`, rows = r.table || [], follow = !!r.route;
    const body = rows.map((t) => { const lift = t.key.startsWith('lift'), off = !lift && Math.abs(t.requested - t.achieved) > 0.05 && t.key !== 'length'; return [el('tr', { class: off ? 'off' : '' }, el('th', { scope: 'row' }, t.key === 'length' ? 'Length, needed and there' : t.label), el('td', {}, lift ? 'none set' : f(t.requested, t.unit)), el('td', {}, f(t.achieved, t.unit))), t.note ? el('tr', { class: 'why' }, el('td', { colspan: 3 }, t.note)) : null]; }).flat().filter(Boolean);
    const facts = []; if (r.stretch) {
      facts.push(['Largest stretch', `${fmt(100 * r.stretch.max)} %`], ['Largest compression', `${fmt(-100 * r.stretch.min)} %`], ['Stretch limit', `${fmt(100 * r.request.limits.maxStretch)} %`], ['Closest to the branch, sampled', r.clearance.minSampled > 6 ? 'more than 6 mm' : `${fmt(Math.abs(r.clearance.minSampled) < 5e-4 ? 0 : r.clearance.minSampled, 3)} mm`]);
      if (follow) facts.push(['Contact on the route', `${fmt(r.contact.route.start)} to ${fmt(r.contact.route.end)} mm`]);
      const span = (a) => (a.length ? a.map((q) => `${fmt(q.start)} to ${fmt(q.end)}`).join(', ') + ' mm' : 'no contact');
      facts.push([`Left edge within ${r.contact.gap} mm`, span(r.contact.withinGap.left)], [`Spine within ${r.contact.gap} mm`, span(r.contact.withinGap.spine)], [`Right edge within ${r.contact.gap} mm`, span(r.contact.withinGap.right)], ['Tip position X, Y, Z', `${r.tip.position.map((v) => fmt(v)).join(', ')} mm`]);
    }
    this.values.replaceChildren(rows.length ? el('table', {}, el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Control'), el('th', { scope: 'col' }, 'Requested'), el('th', { scope: 'col' }, 'Achieved'))), el('tbody', {}, body)) : el('p', { class: 'empty' }, 'This request has no shape, so nothing was achieved. The view shows the last pose that worked.'),
      ...(facts.length ? [el('h3', {}, 'Measured on this shape'), el('dl', { class: 'facts' }, facts.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]))] : []), el('p', { class: 'small' }, 'A shape and routing study. It does not predict how a real plant bends.'));
  }
  tab(which) { for (const k of ['pose', 'values']) { const on = k === which; $(`#tab-${k}`).setAttribute('aria-selected', String(on)); $(`#tab-${k}`).tabIndex = on ? 0 : -1; $(`#page-${k}`).hidden = !on; } if (this.last) this.#table(this.last); }
}
