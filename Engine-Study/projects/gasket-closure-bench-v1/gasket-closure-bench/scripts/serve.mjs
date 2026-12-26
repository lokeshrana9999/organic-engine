// Zero-dependency static server for the studio. Bound to 127.0.0.1 only.
// Usage: node scripts/serve.mjs [--port 5178]
import { createServer } from 'node:http';
import { createReadStream, realpathSync } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';
const DEFAULT_PORT = 5178;
const PORT_ATTEMPTS = 50;
// Only what the studio needs. Everything else in the folder (.git, docs, ...) answers 404.
const PUBLIC = new Set(['app', 'src', 'vendor', 'examples', 'transfer']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json; charset=utf-8',
};

/** Resolve a request path to a real file inside a public folder, or null. */
async function resolveFile(urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch { return null; }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes(':')) return null; // no Windows separators, drives or streams
  const parts = decoded.split('/').filter((p) => p !== '');
  if (parts.some((p) => p === '.' || p === '..' || p.startsWith('.')) || !PUBLIC.has(parts[0])) return null;
  try {
    let file = path.join(ROOT, ...parts);
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    // Follow links before the containment check, so a link cannot lead outside either.
    const [real, base] = await Promise.all([realpath(file), realpath(path.join(ROOT, parts[0]))]);
    const relative = path.relative(base, real);
    if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
    const info = await stat(real);
    return info.isFile() ? { file: real, size: info.size } : null;
  } catch { return null; }
}

async function handle(request, response) {
  const head = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' };
  const answer = (code, text, extra = {}) => { response.writeHead(code, { ...head, 'Content-Type': 'text/plain; charset=utf-8', ...extra }); response.end(request.method === 'HEAD' ? undefined : text); };
  if (request.method !== 'GET' && request.method !== 'HEAD') return answer(405, 'Method not allowed', { Allow: 'GET, HEAD' });
  const urlPath = request.url.split(/[?#]/, 1)[0];
  if (urlPath === '/' || urlPath === '/app') return answer(302, 'See /app/', { Location: '/app/' });
  if (urlPath === '/favicon.ico') { response.writeHead(204, head); return response.end(); }
  const found = await resolveFile(urlPath);
  if (!found) return answer(404, 'Not found');
  response.writeHead(200, { ...head, 'Content-Type': MIME[path.extname(found.file).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': found.size });
  if (request.method === 'HEAD') return response.end();
  createReadStream(found.file).on('error', () => response.destroy()).pipe(response);
}

/** Start on `port`, or the next free port after it. Resolves to { server, port, url }. */
export async function startServer({ port = DEFAULT_PORT } = {}) {
  for (let candidate = port; candidate < port + PORT_ATTEMPTS && candidate < 65536; candidate++) {
    const server = createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }); });
    const outcome = await new Promise((resolve) => {
      server.once('error', resolve);
      server.listen(candidate, HOST, () => { server.off('error', resolve); resolve(null); });
    });
    if (!outcome) { const actual = server.address().port; return { server, port: actual, url: `http://${HOST}:${actual}/app/` }; }
    if (outcome.code !== 'EADDRINUSE' && outcome.code !== 'EACCES') throw outcome;
  }
  throw new Error(`No free port in ${port}..${port + PORT_ATTEMPTS - 1}`);
}

function readPort(argv) {
  const at = argv.findIndex((a) => a === '--port' || a.startsWith('--port='));
  if (at < 0) return DEFAULT_PORT;
  const text = argv[at].includes('=') ? argv[at].split('=')[1] : argv[at + 1];
  const port = Number(text);
  if (!/^\d+$/.test(text ?? '') || port > 65535) throw new Error(`--port needs a number from 0 to 65535, got ${text}`);
  return port;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const wanted = readPort(process.argv.slice(2));
    const { server, port, url } = await startServer({ port: wanted });
    if (wanted && port !== wanted) console.log(`Port ${wanted} is in use.`);
    console.log(`Gasket Closure Bench: ${url}`);
    console.log('Press Ctrl+C to stop.');
    const stop = () => { server.close(); server.closeAllConnections(); };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
