import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { CheckReport } from '../../src/contract/types.ts';
import { compareRecipes, outputFolder, Project, recipeHash, StoreError, UNDO_STEPS } from '../../src/store/index.ts';

const root = mkdtempSync(join(tmpdir(), 'organic-store-'));
after(() => rmSync(root, { recursive: true, force: true }));
let count = 0;
const fresh = (): Project => Project.create(join(root, `p${count++}`), 'test');
const edit = (p: Project, length: number): string => {
  const { recipe, id } = p.resolve();
  return p.commit(id, { ...recipe, parts: { stem: { type: 'stem', length } } }, [{ op: 'update', length }]).id;
};
const lengthOf = (p: Project, ref?: string): unknown => p.resolve(ref).recipe.parts.stem?.length;
const code = (work: () => unknown): string => { try { work(); } catch (e) { if (e instanceof StoreError) return e.code; throw e; } return 'nothing thrown'; };
const report = (outcome: 'pass' | 'fail' | 'unresolved', valid = outcome === 'pass'): CheckReport => ({ valid, items: [{ name: 'topology', outcome, measured: {}, issues: [] }], contacts: [], subjectHash: 'x', ms: 1 });

test('undo, redo, restore, branch and save move references and lose nothing', () => {
  const p = fresh(), a = edit(p, 10), b = edit(p, 20);
  assert.equal(p.undo().id, a);
  assert.equal(p.redo().id, b);
  p.undo();
  const c = edit(p, 30);
  assert.equal(code(() => p.redo()), 'nothing-to-redo');
  assert.equal(p.revision(b).recipe.parts.stem.length, 20);
  p.save('first try', b);
  assert.equal(p.restore('first try').parent, c);
  p.branch('side', a);
  edit(p, 40);
  p.switchTo('main');
  assert.equal(lengthOf(p), 20);
  assert.equal(lengthOf(p, 'side'), 40);
  assert.equal(code(() => p.save('first try')), 'exists');
  assert.equal(code(() => p.resolve('nowhere')), 'unknown-revision');
});

test('an edit on a base that has moved on is refused', () => {
  const p = fresh(), base = p.resolve().id;
  edit(p, 10);
  assert.equal(code(() => p.commit(base, p.resolve().recipe, [])), 'stale-base');
  assert.equal(lengthOf(p), 10);
});

test('only a report with nothing but passes makes a revision valid', () => {
  const p = fresh(), a = edit(p, 10);
  assert.equal(code(() => p.resolve('lastValid')), 'none-valid');
  p.attest(a, report('pass'));
  const b = edit(p, 20);
  assert.equal(p.state().verdict, 'unchecked');
  assert.equal(p.attest(b, report('unresolved', true)).verdict, 'unresolved');
  assert.equal(p.attest(b, { ...report('pass'), items: [] }).verdict, 'unresolved');
  assert.equal(p.attest(b, report('fail')).verdict, 'invalid');
  assert.equal(p.state().lastValid, a);
  p.reject(b, [{ op: 'x' }], [{ code: 'no', message: 'no', parts: ['stem'] }]);
  assert.equal(p.state().head, b);
  assert.equal(p.history().at(-1)!.what, 'rejected');
});

test('save-only keeps every save and exactly the last 20 undo steps', () => {
  const p = fresh();
  p.setMode('save-only');
  for (let i = 1; i <= 60; i++) { edit(p, i); if (i % 10 === 3) p.save(`at ${i}`); }
  assert.deepEqual(Object.keys(p.state().saves), ['at 3', 'at 13', 'at 23', 'at 33', 'at 43', 'at 53']);
  for (const [name, i] of [['at 3', 3], ['at 13', 13], ['at 23', 23]] as const) assert.equal(lengthOf(p, name), i);
  let steps = 0;
  while (p.state().canUndo) { p.undo(); steps++; assert.equal(lengthOf(p), 60 - steps); }
  assert.equal(steps, UNDO_STEPS);
  assert.equal(code(() => p.undo()), 'nothing-to-undo');
  while (p.state().canRedo) p.redo();
  assert.equal(lengthOf(p), 60);
  assert.equal(readdirSync(join(p.folder, 'objects')).length, 21 + 4);
});

test('a line of the log cut short by a crash is skipped', () => {
  const p = fresh();
  appendFileSync(join(p.folder, 'log.jsonl'), '{"at":"2026-');
  edit(p, 10);
  assert.deepEqual(p.history().map((e) => e.what), ['create', 'edit']);
});

test('killed at any moment of a save, the last valid revision and the head stay readable', { timeout: 60_000 }, async () => {
  const p = fresh(), good = edit(p, 1), script = join(root, 'writer.ts'), store = new URL('../../src/store/index.ts', import.meta.url).href;
  p.attest(good, report('pass'));
  writeFileSync(script, `import { Project } from ${JSON.stringify(store)};
    const p = Project.open(process.argv[2]); process.stdout.write('go');
    for (let i = 0; ; i++) { const { id, recipe } = p.resolve(); p.commit(id, { ...recipe, parts: { stem: { type: 'stem', length: i, filler: 'x'.repeat(200000) } } }, []); }`);
  let steps = 0;
  for (let round = 0; round < 12; round++) {
    const child = spawn(process.execPath, [script, p.folder], { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((go) => { child.stdout.once('data', go); });
    await new Promise((go) => { setTimeout(go, 15 + 7 * round); });
    const gone = new Promise((go) => { child.once('exit', go); });
    child.kill('SIGKILL');
    await gone;
    const again = Project.open(p.folder), now = again.state();
    assert.equal(again.resolve('lastValid').id, good);
    assert.equal(again.resolve('lastValid').recipe.parts.stem.length, 1);
    assert.ok(now.step >= steps);
    steps = now.step;
    edit(again, 5000 + round);
  }
  assert.ok(steps > 12, `${steps} revisions`);
});

test('recipes are compared by part and field, and hashed by meaning', () => {
  const p = fresh();
  edit(p, 10);
  const a = p.resolve().recipe, b = { ...a, look: 1, parts: { stem: { type: 'stem', length: 12 }, leaf: { type: 'leaf' } } } as typeof a;
  assert.deepEqual(compareRecipes(a, b), { added: ['leaf'], removed: [], changed: { stem: { length: { from: 10, to: 12 } } }, settings: { look: { from: 0.5, to: 1 } } });
  assert.equal(recipeHash(a), recipeHash({ ...a, parts: { stem: { length: 10, type: 'stem' } as never } }));
  assert.notEqual(recipeHash(a), recipeHash(b));
});

test('work is kept only where the agent says, and never inside the engine', () => {
  const app = join(import.meta.dirname, '../..');
  for (const [folder, why] of [[undefined, 'no-folder'], ['', 'no-folder'], ['plants', 'relative-folder'], [app, 'inside-the-engine'], [join(app, 'projects/new/rose'), 'inside-the-engine'], [join(root, '..', '..', app, 'src'), 'inside-the-engine']] as const) {
    assert.equal(code(() => outputFolder(folder)), why);
    if (folder) assert.equal(code(() => Project.create(folder, 'x')), why);
  }
  const link = join(root, 'link');
  symlinkSync(app, link, 'junction');
  assert.equal(code(() => Project.create(join(link, 'rose'), 'x')), 'inside-the-engine');
  mkdirSync(join(root, 'organic-engine-plants'));
  assert.ok(Project.exists(Project.create(join(root, 'organic-engine-plants', 'rose'), 'rose').folder));
});
