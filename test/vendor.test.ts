import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { LIST, STUDY, VENDOR, originals } from '../tools/vendor-study.mjs';

type Entry = { target: string; source: string; sha256: string };
const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const list = JSON.parse(readFileSync(LIST, 'utf8')) as Entry[];

test('every vendored file matches the recorded checksum', () => {
  assert.ok(list.length > 100);
  for (const f of list) assert.equal(sha(join(VENDOR, f.target)), f.sha256, f.target);
});

test('vendor/study holds nothing that is not on the list', () => {
  const known = new Set([...list.map((f) => f.target), 'CHECKSUMS.json']);
  const found = readdirSync(VENDOR, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(VENDOR.length + 1).replaceAll('\\', '/'));
  assert.deepEqual(found.filter((f) => !known.has(f)), []);
});

test('vendored files match the originals', { skip: existsSync(STUDY) ? false : 'Engine-Study is absent' }, () => {
  assert.deepEqual(originals(), list);
});
