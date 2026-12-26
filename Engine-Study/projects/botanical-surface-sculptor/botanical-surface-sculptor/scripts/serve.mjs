#!/usr/bin/env node
// Zero-dependency static server for the editor. Serves this folder on localhost only.
//   npm start                 -> http://localhost:5173/
//   npm start -- --port 8080
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.obj': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

/** Create (but do not start) the server. */
export function createStaticServer(root = ROOT) {
  return createServer(async (req, res) => {
    const fail = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'Method not allowed');
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { return fail(400, 'Bad request'); }
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    const inside = file.startsWith(root + sep);
    if (!inside || path.split('/').some((p) => p.startsWith('.'))) return fail(404, 'Not found');
    try {
      const info = await stat(file);
      if (!info.isFile()) return fail(404, 'Not found');
      res.writeHead(200, {
        'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        'Content-Length': info.size,
        'Cache-Control': 'no-cache',
      });
      if (req.method === 'HEAD') return res.end();
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch { fail(404, 'Not found'); }
  });
}

/** Start on `port`, moving up if it is taken. Resolves to {server, port, url}. */
export function startServer({ port = 5173, root = ROOT, tries = 20 } = {}) {
  return new Promise((done, reject) => {
    const attempt = (p, left) => {
      const server = createStaticServer(root);
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && left > 0 && port !== 0) attempt(p + 1, left - 1);
        else reject(err);
      });
      server.listen(p, '127.0.0.1', () => {
        const actual = server.address().port;
        done({ server, port: actual, url: `http://localhost:${actual}/` });
      });
    };
    attempt(port, tries);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const i = process.argv.indexOf('--port');
  const port = Number(i > 0 ? process.argv[i + 1] : process.env.PORT ?? 5173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) { console.error('Port must be a whole number from 0 to 65535.'); process.exit(1); }
  const { url } = await startServer({ port });
  console.log(`Botanical Surface Sculptor is running at ${url}\nPress Ctrl+C to stop.`);
}
