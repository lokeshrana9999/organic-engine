// Custom scripts (D18): a separate process that may write only in the project's `files` folder. What a script gives back is a
// list of edits, nothing more; they go through the same building, checking and undo as edits made by hand.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Op } from '../engine/edits.ts';
import type { Recipe } from '../recipe/index.ts';

export interface ScriptResult { ops?: Op[]; error?: string; output: string; stopped?: true }
const RUNNER = fileURLToPath(new URL('./runner.mjs', import.meta.url)), OUTPUT = 4000, ANSWER = 8_000_000;

export function runScript(folder: string, code: string, recipe: Recipe, limit = 300_000): Promise<ScriptResult> {
  const files = join(realpathSync(folder), 'files');
  mkdirSync(files, { recursive: true });
  // Only there while it runs; the log keeps the text.
  const script = join(files, `script-${randomUUID()}.mjs`);
  writeFileSync(script, code);
  return new Promise((finished) => {
    const done = (result: ScriptResult): void => { rmSync(script, { force: true }); finished(result); };
    const child = spawn(process.execPath, [
      '--permission', `--allow-fs-read=${RUNNER}`, `--allow-fs-read=${join(realpathSync(folder), '*')}`, `--allow-fs-write=${join(files, '*')}`, '--max-old-space-size=1024', '--no-warnings', RUNNER,
    ], { cwd: files, env: { ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}) }, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    // Through a pipe: a big recipe is more than a system lets an environment variable hold.
    child.stdin!.on('error', () => { /* ended before it read this; `close` says so */ }).end(JSON.stringify({ recipe, script: pathToFileURL(script).href }));
    let output = '', answer = '', stopped = false;
    const stop = (): void => { stopped = true; child.kill('SIGKILL'); }, timer = setTimeout(stop, limit);
    for (const stream of [child.stdout!, child.stderr!]) stream.on('data', (d: Buffer) => { if (output.length < OUTPUT) output = (output + d.toString()).slice(0, OUTPUT); });
    (child.stdio[3] as NodeJS.ReadableStream).on('data', (d: Buffer) => { answer += d.toString(); if (answer.length > ANSWER) child.kill('SIGKILL'); });
    child.on('error', (error) => { clearTimeout(timer); done({ error: error.message, output }); });
    child.on('close', () => {
      clearTimeout(timer);
      if (stopped) { done({ error: `The script was stopped after ${limit / 1000} s.`, output, stopped: true }); return; }
      try {
        const { ops, error } = JSON.parse(answer) as { ops?: Op[]; error?: string };
        done(Array.isArray(ops) ? { ops, output } : { error: String(error).slice(0, OUTPUT), output });
      } catch { done({ error: 'The script ended without an answer.', output }); }
    });
  });
}
