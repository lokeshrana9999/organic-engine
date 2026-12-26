// Zero-dependency static server for the studio. Usage: node serve.mjs [port]
import { createServer } from 'node:http';
import { open } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync(fileURLToPath(new URL('.', import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml',
};

/** Absolute path of a request inside the project folder, or null. Links that lead out are refused too. */
function resolve(url) {
  let path;
  try { path = decodeURIComponent(new URL(url, 'http://localhost').pathname); } catch { return null; }
  if (path.includes('\0') || path.split(/[\\/]/).some((part) => part.startsWith('.'))) return null;
  try {
    const real = realpathSync(join(root, path === '/' ? 'index.html' : path));
    return real.startsWith(root + sep) ? real : null;
  } catch { return null; }
}

const server = createServer(async (req, res) => {
  const end = (code, text) => res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }).end(text);
  if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, 'Method not allowed');
  const path = resolve(req.url);
  if (!path) return end(404, 'Not found');
  let file;
  try {
    file = await open(path);
    const info = await file.stat();
    if (!info.isFile()) return end(404, 'Not found');
    const body = await file.readFile();
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { if (!res.headersSent) end(500, 'Could not read the file'); } finally { await file?.close(); }
});

const first = Number(process.argv[2] ?? 5173);
if (!Number.isInteger(first) || first < 0 || first > 65535) {
  console.error(`Not a port: ${process.argv[2]}`);
  process.exit(1);
}
let port = first;
server.on('error', (e) => {
  if (e.code !== 'EADDRINUSE' || port >= Math.min(first + 50, 65535)) { console.error(e.message); process.exit(1); }
  server.listen(++port, '127.0.0.1');
});
server.on('listening', () => console.log(`Duct routing studio: http://127.0.0.1:${server.address().port}/`));
server.listen(port, '127.0.0.1');
