// Reads a snapshot file and checks its format, types and index ranges.
import { readFileSync } from 'node:fs';

/** Input that cannot be measured at all: exit code 2. */
export class UnreadableError extends Error {}
const bad = (m) => { throw new UnreadableError(m); };

const TYPES = { Float64Array, Uint32Array, Uint16Array, Int32Array, Uint8Array };

function typed(node, name, wanted, defects) {
  if (!node || typeof node !== 'object' || !Array.isArray(node.data)) bad(`${name}: expected {type, data:[...]}`);
  if (!wanted.includes(node.type)) bad(`${name}: declared type ${node.type}, expected ${wanted.join(' or ')}`);
  if (node.length !== undefined && node.length !== node.data.length) bad(`${name}: declares ${node.length} values but holds ${node.data.length}`);
  const isFloat = node.type === 'Float64Array'; const max = isFloat ? 0 : 2 ** (8 * TYPES[node.type].BYTES_PER_ELEMENT) - 1;
  let n = 0, first = -1;
  for (let i = 0; i < node.data.length; i++) {
    const v = node.data[i];
    if (typeof v !== 'number' || !Number.isFinite(v) || (!isFloat && (!Number.isInteger(v) || v < 0 || v > max))) { if (!n++) first = i; }
  }
  if (n) defects.push({ code: isFloat ? 'NON_FINITE' : 'BAD_INTEGER', text: `${name}: ${n} value(s) are not valid ${node.type} entries, first at ${first}`, fatal: true });
  return TYPES[node.type].from(node.data, (v) => (typeof v === 'number' ? v : NaN));
}

export function parseSnapshot(json) {
  if (!json || typeof json !== 'object') bad('top level is not an object');
  if (json.format !== 'flower-bud-snapshot') bad(`format is ${JSON.stringify(json.format)}, expected "flower-bud-snapshot"`);
  if (json.version !== 1) bad(`version ${JSON.stringify(json.version)} is not supported (this verifier reads 1)`);
  const defects = [];
  const need = (ok, code, text, fatal = false) => { if (!ok) defects.push({ code, text, fatal }); return ok; };
  need(json.units === 'mm', 'UNITS', `units is ${JSON.stringify(json.units)}, expected "mm"`);
  need(json.handedness === 'right', 'HANDEDNESS', `handedness is ${JSON.stringify(json.handedness)}, expected "right"`);
  need(json.up === 'z', 'UP_AXIS', `up is ${JSON.stringify(json.up)}, expected "z"`);
  const m = json.mesh; if (!m) bad(`no mesh in snapshot (status ${json.status ?? 'missing'})`);
  const P = typed(m.positions, 'mesh.positions', ['Float64Array'], defects);
  const rest = typed(m.restPositions, 'mesh.restPositions', ['Float64Array'], defects);
  const I = typed(m.indices, 'mesh.indices', ['Uint32Array'], defects);
  const mat = typed(m.triangleMaterial, 'mesh.triangleMaterial', ['Uint16Array', 'Uint8Array', 'Uint32Array'], defects);
  if (!Array.isArray(json.petals) || !json.petals.length) bad('petals is missing or empty');
  need(P.length % 3 === 0 && P.length > 0, 'POSITIONS_LENGTH', `positions has ${P.length} numbers, not a positive multiple of 3`, true);
  need(rest.length === P.length, 'REST_LENGTH', `restPositions has ${rest.length} numbers, positions has ${P.length}`, true);
  need(I.length % 3 === 0 && I.length > 0, 'INDEX_LENGTH', `indices has ${I.length} entries, not a positive multiple of 3`, true);
  need(mat.length === I.length / 3, 'MATERIAL_LENGTH', `triangleMaterial has ${mat.length} entries for ${I.length / 3} triangles`, true);
  const nv = P.length / 3; let out = 0, at = -1;
  for (let i = 0; i < I.length; i++) if (I[i] >= nv) { if (!out++) at = i; }
  need(!out, 'INDEX_RANGE', `${out} index value(s) point past the last vertex (${nv - 1}), first at entry ${at}`, true);
  need(['ok', 'infeasible', 'numerical-failure', 'unverified', 'invalid'].includes(json.status), 'STATUS_TERM', `unknown status ${JSON.stringify(json.status)}`);
  return { json, P, rest, I, mat, nv, nt: Math.floor(I.length / 3), status: json.status, petals: json.petals, opening: json.opening ?? json.request?.opening ?? null, base: json.base ?? null, request: json.request ?? {}, materials: json.materials ?? [], hash: m.connectivityHash, refinement: m.refinement ?? json.refinement ?? null, defects };
}

export function loadFile(path) {
  let text, json;
  try { text = readFileSync(path, 'utf8'); } catch (e) { throw new UnreadableError(`cannot read ${path}: ${e.code ?? e.message}`); }
  try { json = JSON.parse(text); } catch (e) { throw new UnreadableError(`${path} is not JSON: ${e.message}`); }
  return parseSnapshot(json);
}
