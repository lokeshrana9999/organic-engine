// Turns the core's schema metadata into slider settings.
import { schema as core } from '../core/index.js';

const digitsOf = (step) => { const s = String(step); return s.includes('.') ? s.split('.')[1].length : 0; };
function spec(m, extra = {}) {
  const scale = m.unit === '%' ? 100 : 1, step = extra.step ?? m.step;
  return { min: Number((m.min * scale).toFixed(6)), max: Number((m.max * scale).toFixed(6)), step: Number((step * scale).toFixed(6)), digits: digitsOf(Number((step * scale).toFixed(6))), unit: m.unit === 'deg' ? '°' : m.unit, scale, hint: m.help || undefined, ...extra, label: m.label };
}
const drop = ({ label, ...s }) => s;
const angle = { min: -180, max: 180 };
/** Ordered list for the shape groups: { key, label, ...spec }. */
const list = (block, names) => Object.keys(block).map((key) => ({ key, ...spec(block[key]), label: names[key] ?? block[key].label }));

export const editorSchema = {
  petal: Object.fromEntries(Object.entries(core.petalOverride).map(([k, m]) => [k, drop(spec(m))])),
  ring: {
    radius: drop(spec(core.ring.radius, { min: 1, max: 12 })), angularOffset: drop(spec(core.ring.angularOffset, angle)), attachAngle: drop(spec(core.ring.attachAngle)),
    length: drop(spec(core.petal.length)), width: drop(spec(core.petal.width)), thickness: drop(spec(core.petal.thickness)), baseWidth: drop(spec(core.petal.baseWidth)), attachLength: drop(spec(core.petal.attachLength)), taper: drop(spec(core.petal.taper)),
  },
  closed: list(core.closed, { bellyRadius: 'Belly radius', bellyPosition: 'Belly position', tipRadius: 'Tip radius', cup: 'Cup', edgeRoll: 'Edge roll' }),
  open: list(core.open, { angle: 'Opening angle', recurve: 'Recurve', recurveStart: 'Recurve start', cup: 'Cup', edgeRoll: 'Edge roll' }),
  flower: {
    radiusX: drop(spec(core.base.radiusX)), radiusY: drop(spec(core.base.radiusY)), height: drop(spec(core.base.height)), clearance: drop(spec(core.clearance)),
    leanAmount: drop(spec(core.apexLean.amount)), leanDirection: drop(spec(core.apexLean.direction, angle)), maxOffset: drop(spec(core.fit.maxOffset)), iterations: drop(spec(core.fit.iterations)),
  },
  count: core.ring.count,
};
