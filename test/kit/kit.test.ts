// The rest of the kit: fixtures, sweeps, the record of a run, and the version of the checker.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkerVersion, versionFiles } from '../../src/check/version.ts';
import { MARKS, MAX_COORDINATE_MM, NO_CHART } from '../../src/contract/types.ts';
import { emptyRecipe, type Recipe } from '../../src/recipe/index.ts';
import { expectFault, withDamage } from './outcome.ts';
import { deleteTriangle, triangleAt } from './damage.ts';
import { BUDGETS, fixture, runFixture } from './fixture.ts';
import { countsIn } from './record.ts';
import { poses, sweep, table } from './sweep.ts';

const recipe = (parts: object, vertices = 2000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts: parts as Recipe['parts'] });
const pipe = (radius: number, wall: number): Recipe => recipe({ pipe: { type: 'tube', length: 40, radius, hollow: { wall, open: 'both' } } });

// The worked example of README.md.
test('an example: a pipe, and the same pipe with a triangle missing', () => {
  const whole = fixture({ name: 'open pipe', seed: 1, sizes: { length: 40, radius: 8, wall: 1.5 }, make: () => ({ recipe: pipe(8, 1.5) }), expect: { outcome: 'pass' } }), ran = runFixture(whole);
  assert.ok(ran.met, `${ran.outcome} ${ran.codes}`);
  const subject = ran.subject!, d = deleteTriangle(subject.mesh, triangleAt(subject.mesh, 'pipe', [8, 0, 20]));
  expectFault(withDamage(subject, d), { item: 'topology', code: 'open-edge', near: { at: d.at, within: 5 }, before: subject });
});

test('a fixture cannot be changed, and one that is possible but not managed is a failed ability', () => {
  const f = fixture({ name: 'wall thicker than the pipe', seed: 1, sizes: { radius: 5, wall: 6 }, budgets: { volume: 0.001, sealWidth: 1 }, make: () => ({ recipe: pipe(5, 6) }), expect: { outcome: 'pass' } });
  const said: string[] = [];
  assert.throws(() => { (f.sizes as Record<string, number>).wall = 1; }, TypeError);
  assert.throws(() => { f.budgets.volume = 1; }, TypeError);
  assert.deepEqual(f.budgets, { ...BUDGETS, volume: 0.001, sealWidth: 1 });
  const { met, outcome, failedAbility, codes } = runFixture(f, (name) => { said.push(name); });
  assert.deepEqual(said, [f.name]);
  assert.deepEqual({ met, outcome, failedAbility, codes }, { met: false, outcome: 'refused', failedAbility: true, codes: ['wall-too-thick'] });
  assert.ok(runFixture(fixture({ ...f, expect: { outcome: 'refused', code: 'wall-too-thick' } })).met);
});

test('a sweep gives one row for each setting and density, the same each time but for the clock', async () => {
  const plan = { settings: { small: pipe(5, 1), large: pipe(9, 1), 'too thick': pipe(5, 6) }, densities: [1000, 2000, 4000] as const, ask: [{ ask: 'thickness', part: 'pipe' }] as const, threads: 1 }, rows = await sweep(plan);
  assert.deepEqual(rows.map((r) => [r.setting, r.density, r.outcome]), ['small', 'large', 'too thick'].flatMap((s) => [1000, 2000, 4000].map((d) => [s, d, s === 'too thick' ? 'refused' : 'pass'])));
  assert.ok(rows[0].vertices < rows[1].vertices && rows[1].vertices < rows[2].vertices);
  const timeless = (list: typeof rows): object[] => list.map(({ ms: _, ...r }) => r);
  assert.deepEqual(timeless(await sweep(plan)), timeless(rows));
  const text = table(rows, { 'least wall, mm': (r) => (r.answers[0] as { leastMm: number }).leastMm }).split('\n');
  assert.equal(text.length, 11);
  assert.match(text[2], /^\| small \| 1000 \| \d+ \| pass \| (0\.9|1)/);
  assert.match(text[10], /refused: wall-too-thick \|  \|$/);
  await assert.rejects(sweep({ ...plan, ask: [{ ask: 'thickness', part: 'pope' }] }), /small at 1000: There is no part 'pope'/);
});

test('poses: 21 each way, more where something touches', () => {
  assert.equal(poses().there.length, 21);
  const { there, back } = poses([0.33, 1]);
  assert.ok(there.length > 25 && there.includes(0.33) && there.every((x) => x >= 0 && x <= 1));
  assert.ok(there.filter((x) => Math.abs(x - 0.33) <= 0.0201).length >= 7);
  assert.deepEqual(back, [...there].reverse());
  assert.throws(() => poses([], 20), /at least 21/);
});

test('a run is written down in one line, and ends as its command did', () => {
  const folder = mkdtempSync(join(tmpdir(), 'organic-record-')), file = join(folder, 'runs.jsonl'), run = (code: string): number => {
    try { execFileSync(process.execPath, [join(import.meta.dirname, 'record.ts'), '--to', file, '--revision', 'abc', '--', process.execPath, '-e', code], { stdio: 'pipe' }); return 0; } catch (error) { return (error as { status: number }).status; }
  };
  try {
    assert.equal(run("console.log('# tests 5\\n# pass 3\\n# fail 1\\n# cancelled 0\\n# skipped 1\\n# todo 0\\nfailed ability: seal'); setTimeout(() => process.exit(3), 600)"), 3);
    const lines = readFileSync(file, 'utf8').trim().split('\n'), got = JSON.parse(lines[0]);
    assert.equal(lines.length, 1);
    assert.deepEqual([got.exit, got.tests, got.revision, got.failedAbilities, got.checker], [3, { run: 5, failed: 1, skipped: 1 }, 'abc', ['seal'], checkerVersion()]);
    assert.match(got.commit, /^[0-9a-f]{40}$/);
    assert.ok(got.ms.whole >= 600 && got.hardware.cores > 0 && got.hardware.node === process.version);
    if (process.platform === 'linux') assert.ok(got.peakMb > 10, String(got.peakMb));
  } finally { rmSync(folder, { recursive: true, force: true }); }
  assert.deepEqual(countsIn('ℹ tests 7\nℹ fail 0\nℹ cancelled 1\nℹ skipped 0\n'), { run: 7, failed: 1, skipped: 0 });
  assert.equal(countsIn('no tests here'), null);
  assert.deepEqual(countsIn('\x1b[34mℹ tests 2\x1b[39m\n\x1b[34mℹ fail 1\x1b[39m\n'), { run: 2, failed: 1, skipped: 0 });
});

test('the version of the checker changes with its code, the vendored code and the marks, and not with the ends of lines', () => {
  const read = (file: URL): string => readFileSync(file, 'utf8'), files = versionFiles(), now = checkerVersion(), touched = (name: string): string => checkerVersion((f) => read(f) + (f.href.endsWith(name) ? '\n// changed' : ''));
  assert.match(now, /^[0-9a-f]{12}$/);
  assert.equal(checkerVersion(), now);
  for (const name of ['src/check/fold.ts', 'src/check/version.ts', 'vendor/study/gasket/inspect/predicates.js', 'vendor/study/gasket/inspect/ccd-pair.js']) { assert.ok(files.includes(name), name); assert.notEqual(touched(name), now, name); }
  assert.equal(files.filter((f) => !/^(src\/check|vendor\/study\/gasket)\//.test(f)).length, 0);
  const numbers = { ...MARKS, MAX_COORDINATE_MM, NO_CHART };
  assert.equal(checkerVersion(undefined, numbers), now);
  for (const [k, x] of Object.entries(numbers)) assert.notEqual(checkerVersion(undefined, { ...numbers, [k]: x / 2 }), now, k);
  assert.equal(checkerVersion((f) => read(f).replaceAll('\r\n', '\n').replaceAll('\n', '\r\n')), now);
});
