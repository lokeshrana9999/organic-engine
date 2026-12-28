// Writes down a run as one line of JSON, always the same way: node test/kit/record.ts [--to FILE] [--revision ID] -- COMMAND ...
// It runs the command, shows what it says, and ends with the command's own exit code.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { stripVTControlCharacters } from 'node:util';
import { checkerVersion } from '../../src/check/version.ts';

export interface Run {
  at: string; command: string; exit: number;
  tests: { run: number; failed: number; skipped: number } | null;
  /** The revision of an asset, where the run was about one. */ revision: string | null;
  commit: string; /** Files differ from the commit. */ changed: boolean; checker: string;
  /** Fixtures known to be possible that the engine did not manage. */ failedAbilities: string[];
  /** Sums over a sweep, ms. Null where they were not measured apart. */ ms: { whole: number; solve: number | null; build: number | null; check: number | null };
  /** Highest use of memory by one process of the run, MB. Null where the system does not say. */ peakMb: number | null;
  hardware: { processor: string; cores: number; memoryGb: number; system: string; node: string };
}

const git = (...args: string[]): string => execFileSync('git', args, { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }).trim();

/** What is the same for every run made here and now. */
export const record = (given: Pick<Run, 'command' | 'exit' | 'ms'> & Partial<Run>): Run => ({
  at: new Date().toISOString(), tests: null, revision: null, commit: git('rev-parse', 'HEAD'), changed: git('status', '--porcelain') !== '', checker: checkerVersion(), failedAbilities: [], peakMb: null,
  hardware: { processor: cpus()[0]?.model.trim() ?? 'unknown', cores: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30), system: `${process.platform} ${process.arch}`, node: process.version }, ...given,
});

/** Counts in what Node's test runner prints, in either of its two forms. */
export function countsIn(text: string): Run['tests'] {
  text = stripVTControlCharacters(text);
  const last = (what: string): number | undefined => { const all = [...text.matchAll(new RegExp(`^(?:#|ℹ) ${what} (\\d+)\\r?$`, 'gm'))]; return all.length ? Number(all.at(-1)![1]) : undefined; };
  const run = last('tests');
  return run === undefined ? null : { run, failed: (last('fail') ?? 0) + (last('cancelled') ?? 0), skipped: (last('skipped') ?? 0) + (last('todo') ?? 0) };
}
/** Tests print these lines (`runFixture` does it by itself). */
const abilitiesIn = (text: string): string[] => [...new Set([...text.matchAll(/failed ability: (.+?)\r?$/gm)].map((m) => m[1]))];

/** The highest memory of a process and all it started, MB. Linux only. */
function peakOf(root: number): number {
  let most = 0;
  const visit = (pid: number): void => {
    try {
      most = Math.max(most, Number(/VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0) / 1024);
      for (const child of readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').split(' ').filter(Boolean)) visit(Number(child));
    } catch { /* it has ended */ }
  };
  visit(root);
  return most;
}

if (import.meta.main) {
  const args = process.argv.slice(2), split = args.indexOf('--'), option = (name: string): string | undefined => { const i = args.indexOf(name); return i >= 0 && i < split ? args[i + 1] : undefined; }, command = args.slice(split + 1);
  if (split < 0 || !command.length) throw new Error('Use: node test/kit/record.ts [--to FILE] [--revision ID] -- COMMAND ...');
  // Taken before the run, which may take long.
  const before = record({ command: command.join(' '), exit: 0, ms: { whole: 0, solve: null, build: null, check: null } }), start = performance.now();
  // On Windows npm is a script, which only a shell can start; the shell splits at spaces that are not in quotes.
  const script = process.platform === 'win32' && /^(npm|npx)(\.cmd)?$/.test(command[0]), rest = command.slice(1), child = spawn(command[0], script ? rest.map((a) => `"${a.replaceAll('"', '""')}"`) : rest, { stdio: ['inherit', 'pipe', 'pipe'], shell: script });
  let missing = false, text = '', peak = 0;
  for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]] as const) from.on('data', (d: Buffer) => { text += d.toString(); to.write(d); });
  const timer = setInterval(() => { peak = Math.max(peak, peakOf(child.pid!)); }, 200);
  child.on('error', (error) => { console.error(error.message); missing = true; });
  child.on('close', (ended) => {
    const code = missing ? 127 : ended ?? 1;
    clearInterval(timer);
    const line = JSON.stringify({ ...before, exit: code, tests: countsIn(text), revision: option('--revision') ?? null, failedAbilities: abilitiesIn(text), peakMb: peak ? Math.round(peak) : null, ms: { ...before.ms, whole: Math.round(performance.now() - start) } });
    const file = option('--to');
    if (file) appendFileSync(file, `${line}\n`);
    console.log(line);
    process.exitCode = code;
  });
}
