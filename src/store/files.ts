// Files that are either the old one or the new one, whenever the process or the machine stops.
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';

/** Writes beside the target, forces it to disk, then swaps it in with one rename. */
export function writeWhole(path: string, data: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`, file = openSync(temporary, 'w');
  try {
    writeFileSync(file, data);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  // Windows refuses to rename onto a file another process has open for a moment.
  for (let tries = 0; ; tries++) {
    try { renameSync(temporary, path); return; } catch (error) {
      if (tries >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) { rmSync(temporary, { force: true }); throw error; }
      pause(10);
    }
  }
}

/** One more line at the end. A line cut short by a crash is skipped by `readLines`. */
export function appendLine(path: string, value: unknown): void {
  const torn = existsSync(path) && statSync(path).size > 0 && readFileSync(path).at(-1) !== 10, file = openSync(path, 'a');
  try {
    writeSync(file, `${torn ? '\n' : ''}${JSON.stringify(value)}\n`);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
}

export function readLines<T>(path: string): T[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').flatMap((line) => { try { return line ? [JSON.parse(line) as T] : []; } catch { return []; } });
}

const pause = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; } };

/** Runs `work` while no other process holds the folder. A lock left behind by a process that is gone is taken over. */
export function locked<T>(folder: string, work: () => T): T {
  const lock = `${folder}/lock`;
  for (let tries = 0; ; tries++) {
    try { mkdirSync(lock); break; } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      let owner = 0;
      try { owner = Number(readFileSync(`${lock}/pid`, 'utf8')); } catch { /* not written yet, or never */ }
      let age = 0;
      try { age = Date.now() - statSync(lock).mtimeMs; } catch { continue; }
      if (owner ? !alive(owner) : age > 2000) { rmSync(lock, { recursive: true, force: true }); continue; }
      if (tries > 1000) throw new Error(`The project is locked by process ${owner || 'unknown'}.`);
      pause(10);
    }
  }
  writeFileSync(`${lock}/pid`, String(process.pid));
  try { return work(); } finally { rmSync(lock, { recursive: true, force: true }); }
}
