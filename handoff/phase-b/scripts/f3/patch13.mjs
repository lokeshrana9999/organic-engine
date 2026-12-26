import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'E:/projects/personal/engine/src/solvers/leaf/';
let t = '';
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
const edit = (f, g) => { t = readFileSync(dir + f, 'utf8'); g(); writeFileSync(dir + f, t); };
edit('blade.ts', () => {
  swap(`  const { x, z, a } = out, dw = half / SECTION_STEPS;
  let X = 0, Z = 0, prev = 0;
  x[0] = 0; z[0] = 0; a[0] = 0;
  for (let i = 1; i <= SECTION_STEPS; i++) {`, `  const { x, z, a } = out, dw = half / SECTION_STEPS;
  let X = 0, Z = 0, prev = 0;
  x[0] = 0; z[0] = 0; a[0] = 0;
  // Up to where the curl sets in every step turns by the same angle, so one rotation does for all of them.
  const even = curl === 0 ? SECTION_STEPS : Math.floor(CURL_FROM * SECTION_STEPS), turn = ((cupRate + lift) * half) / SECTION_STEPS;
  const co = Math.cos(turn), si = Math.sin(turn), h = Math.sin(turn / 2), run = Math.abs(turn) < 1e-6 ? dw : (dw * h) / (turn / 2);
  for (let i = 1, c = Math.cos(turn / 2), s = h; i <= even; i++) {
    X += run * c;
    Z += run * s;
    x[i] = X; z[i] = Z; a[i] = prev = i * turn;
    const next = c * co - s * si;
    s = s * co + c * si;
    c = next;
  }
  for (let i = even + 1; i <= SECTION_STEPS; i++) {`);
  swap(`curl * smoothstep(0.6, 1, v);`, `curl * smoothstep(CURL_FROM, 1, v);`);
  swap(`export const SECTION_STEPS = 24;
`, `export const SECTION_STEPS = 24;
/** Share of the half width from which on a margin curls. */
const CURL_FROM = 0.6;
`);
});
edit('spine.ts', () => {
  swap(`for (let k = 0; k < 12; k++) {
        const m = (under + clear) / 2;`, `for (let k = 0; k < CLOSING; k++) {
        const m = (under + clear) / 2;`);
  swap(`const DIRECTIONS = 36;
`, `const DIRECTIONS = 36;
/** Halvings of the step between two of them: a sixth of a degree is close enough for a first guess. */
const CLOSING = 6;
`);
});
