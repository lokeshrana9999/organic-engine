// Runs one custom script. Node's permission flags, set by `run.ts`, keep it to the project's files and away from other
// processes, threads and native code. They have no switch for the network, so that is taken away here before the script loads:
// every way out of Node ends in one of the modules below, and no script can get at a copy from before.
import { readFileSync, writeSync } from 'node:fs';
import module, { registerHooks, syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import dgram from 'node:dgram';
import dns from 'node:dns';

const refuse = () => { throw new Error('Custom scripts have no network access.'); };
const BLOCKED = /^(node:)?(net|tls|http|https|http2|dgram|dns|quic|inspector|cluster|repl|wasi|vm|module|process)(\/.*)?$/;
for (const [from, names] of [[net.Socket.prototype, ['connect']], [net.Server.prototype, ['listen']], [net, ['connect', 'createConnection', 'createServer']], [dgram, ['createSocket']], [dgram.Socket.prototype, ['bind', 'send', 'connect']]]) for (const name of names) Object.defineProperty(from, name, { value: refuse, writable: false, configurable: false });
for (const where of [dns, dns.promises]) for (const name of Object.keys(where)) if (/^(lookup|resolve|reverse)/.test(name)) where[name] = refuse;
for (const name of ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest']) delete globalThis[name];
module.createRequire = refuse;
syncBuiltinESMExports();
const stop = process.exit.bind(process), input = JSON.parse(readFileSync(0, 'utf8'));
for (const name of ['binding', '_linkedBinding', 'dlopen', 'getBuiltinModule', '_debugProcess', 'kill']) Object.defineProperty(process, name, { value: refuse, writable: false, configurable: false });
registerHooks({ resolve(name, context, next) { if (BLOCKED.test(name)) throw new Error(`Custom scripts cannot use '${name}'.`); return next(name, context); } });

const ops = [];
let state = input.recipe.seed >>> 0;
Object.assign(globalThis, {
  recipe: structuredClone(input.recipe),
  add: (part, spec) => { ops.push({ op: 'add', part, spec }); },
  set: (path, value) => { ops.push({ op: 'set', path, value }); },
  remove: (part, withGrowth = false) => { ops.push({ op: 'remove', part, ...(typeof withGrowth === 'object' ? withGrowth : { withGrowth }) }); },
  rename: (part, to, piece) => { ops.push({ op: 'rename', part, to, ...piece }); },
  split: (part, patch, how) => { ops.push({ op: 'split', part, patch, ...how }); },
  copy: (part, to, set) => { ops.push({ op: 'copy', part, to, ...(set ? { set } : {}) }); },
  contact: (a, b, allow = true) => { ops.push({ op: 'contact', a, b, allow }); },
});
// The recipe's seed drives a script's chance too, so running it again gives the same plant.
Math.random = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const answer = (value) => { const bytes = Buffer.from(JSON.stringify(value)); for (let at = 0; at < bytes.length;) try { at += writeSync(3, bytes, at); } catch (error) { if (error.code !== 'EAGAIN') throw error; } };
try {
  await import(input.script);
  answer({ ops });
  stop(0);
} catch (error) {
  answer({ error: String(error?.stack ?? error).replaceAll(input.script, 'script') });
  stop(1);
}
