// Sends the recorded operations of a trial again, through MCP alone: node tools/replay.ts demos/first-trial/duct.json FOLDER
// The folder has to lie outside the engine. Each answer is held against the recorded one: status, verdict and codes. New
// revisions get new ids, so ids are followed from the old ones to the new.
import { readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

interface Answer { status?: string; error?: string; revision?: string; head?: string; validity?: string; codes?: string[] }
interface Call { tool: string; args: Record<string, unknown>; answer: Answer }
const [file, folder] = process.argv.slice(2);
if (!file || !folder) throw new Error('Use: node tools/replay.ts FILE FOLDER');
const calls = JSON.parse(readFileSync(file, 'utf8')) as Call[], name = basename(file, '.json'), client = new Client({ name: 'replay', version: '1' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(import.meta.dirname, '../src/mcp/main.ts')], stderr: 'inherit' }));

type Said = Answer & { asset?: string; job?: string; issues?: { code: string }[]; failing?: { issues: { code: string }[] }[] };
async function send(tool: string, args: Record<string, unknown>): Promise<Said> {
  for (;;) {
    const { content } = await client.callTool({ name: tool, arguments: args }, { timeout: 120_000 }), text = (content as { text: string }[])[0].text;
    let said: Said;
    // A long answer is cut short; what is compared stands near its start.
    try { said = JSON.parse(text) as Said; } catch { said = Object.fromEntries([...text.matchAll(/"(status|error|revision|head|validity)":"([^"]*)"/g)].reverse().map(([, k, v]) => [k, v])); }
    if (said.status !== 'working') return said;
    [tool, args] = ['history', { job: said.job }];
  }
}
const ids = new Map<string, string>(), now = (x: unknown): unknown => (typeof x === 'string' ? ids.get(x) ?? x : x);
let asset = '', differ = 0;
for (const [i, { tool, args, answer }] of calls.entries()) {
  const said = tool === 'open_project' ? await send(tool, { outputFolder: resolve(folder), name }) : await send(tool, { ...args, asset, ...('baseRevision' in args ? { baseRevision: now(args.baseRevision) } : {}), ...('revision' in args ? { revision: now(args.revision) } : {}) });
  asset ||= said.asset ?? '';
  for (const k of ['revision', 'head'] as const) if (answer[k] && said[k]) ids.set(answer[k], said[k]);
  const codes = [...new Set([...(said.issues ?? []).map((x) => x.code), ...(said.failing ?? []).flatMap((f) => f.issues.map((x) => x.code))])], line = (a: Answer, c: readonly string[]): string => [a.status, a.error, a.validity, ...[...c].sort()].filter(Boolean).join(' '), was = line(answer, answer.codes ?? []), is = line(said, codes);
  if (was !== is) differ++;
  console.log(`${i + 1}/${calls.length} ${tool}: ${is || 'done'}${was === is ? '' : `   WAS ${was}`}`);
}
await client.close();
console.log(`${name}: ${calls.length} calls, ${differ} answered differently`);
process.exitCode = differ ? 1 : 0;
