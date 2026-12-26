// Makes src/compiled/shapes.wasm from the Rust source in native/. Needs Rust with its WebAssembly target:
// rustup target add wasm32-unknown-unknown
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), target = 'wasm32-unknown-unknown';
// The file must not depend on whose computer made it.
const flags = [[root, '/'], [homedir(), '/home']].map(([from, to]) => `--remap-path-prefix=${from}=${to}`).join('\x1f');
execFileSync('cargo', ['build', '--release', '--locked', '--target', target], { cwd: `${root}native`, stdio: 'inherit', env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags } });
copyFileSync(`${root}native/target/${target}/release/shapes.wasm`, `${root}src/compiled/shapes.wasm`);
// What it was made from, so that test/compiled notices a source that was changed without this step.
const hash = createHash('sha256');
for (const name of readdirSync(`${root}native/src`).sort()) hash.update(readFileSync(`${root}native/src/${name}`));
writeFileSync(`${root}src/compiled/source.sha256`, `${hash.digest('hex')}\n`);
